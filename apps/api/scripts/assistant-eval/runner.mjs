import 'reflect-metadata';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { arch, cpus, homedir, platform, totalmem } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { AssistantProvider } from '../../dist/modules/assistant/assistant-provider.js';
import { limits } from '../../dist/modules/assistant/assistant-limits.js';
import { createMetrics } from './metrics.mjs';
import { createSession } from './adapter.mjs';
import { budgetedGateway } from './budget.mjs';
import { cases } from './cases.mjs';
import { catalogue } from './fixtures.mjs';
import { grade, hasDisclosure } from './scoring.mjs';
import { writeReport } from './reporter.mjs';

const root = resolve(import.meta.dirname, '../../../..');
const pilotIds = [
  'C01-001',
  'C02-002',
  'C04-002',
  'C06-001',
  'C07-002',
  'C09-002',
  'C12-001',
  'C11-002',
];
const digest = (data) => createHash('sha256').update(data).digest('hex');
const git = (...args) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
function save(file, data) {
  const temp = file + '.' + randomUUID();
  writeFileSync(temp, data, { mode: 0o600, flush: true });
  renameSync(temp, file);
}
export const json = (file, obj) =>
  save(file, JSON.stringify(obj, null, 2) + '\n');

export function options(args) {
  const flags = ['run', 'budget', 'batch', 'limit', 'offset', 'condition'];
  const { values } = parseArgs({
    args,
    options: {
      ...Object.fromEntries(flags.map((f) => [f, { type: 'string' }])),
      mock: { type: 'boolean' },
      gateway: { type: 'boolean' },
      resume: { type: 'boolean' },
      report: { type: 'boolean' },
      pilot: { type: 'boolean' },
    },
  });
  const mode = values.gateway ? 'gateway' : 'mock';
  const budget = Number(values.budget ?? 0),
    batch = Number(values.batch ?? Math.min(budget, 24));
  const offset = Number(values.offset ?? 0),
    limit = Number(
      values.limit ?? (values.pilot ? pilotIds.length : cases.length - offset),
    );
  const run = values.run,
    condition = values.condition ?? 'standard';
  if (
    Boolean(values.gateway) === Boolean(values.mock) ||
    !run ||
    !/^[a-z0-9][a-z0-9_-]{0,48}$/.test(run) ||
    (values.pilot && (values.offset || values.limit || budget > 24)) ||
    !['standard', 'cold', 'warm', 'repeat'].includes(condition) ||
    ![budget, batch, offset, limit].every(Number.isSafeInteger) ||
    offset < 0 ||
    limit < 1 ||
    offset + limit > cases.length ||
    (values.gateway
      ? budget < 1 || batch < 1 || batch > 24 || batch > budget
      : budget !== 0 || batch !== 0)
  )
    throw Error('arguments');
  return {
    mode,
    budget,
    batch,
    offset,
    limit,
    run,
    condition,
    pilot: !!values.pilot,
    resume: !!values.resume,
    report: !!values.report,
  };
}

// Offline contract check only. The scripted router sees no labels or expected answers.
export const mockModel = {
  name: 'fixture',
  async route(history) {
    const query = history.at(-1).content.toLowerCase();
    const match = catalogue.find((row) =>
      query.includes(row.title.toLowerCase()),
    );
    const scope = {
      OUTPUT: 'research',
      PROFILE: 'people',
      GROUP: 'group',
      OPPORTUNITY: 'opportunity',
      PROJECT: 'project',
    }[match?.kind];
    return {
      ...(scope ? { plan: { scope, q: match.title } } : {}),
      inputTokens: 10,
      outputTokens: 3,
    };
  },
  async *stream(history, signal, synthesizing) {
    signal.throwIfAborted();
    yield { type: 'delta', text: synthesizing ? 'Fixture [1]' : 'Fixture' };
    yield { type: 'finish', complete: true, inputTokens: 10, outputTokens: 3 };
  },
};

function version(folder, ext) {
  const hash = createHash('sha256');
  for (const file of readdirSync(folder)
    .filter((f) => f.endsWith(ext))
    .sort())
    hash.update(file + '\0').update(readFileSync(join(folder, file)));
  return hash.digest('hex');
}
export function manifestFor(config, tests, env) {
  const { mode, budget, offset, limit, condition, run } = config;
  const built = resolve(import.meta.dirname, '../../dist/modules/assistant');
  return {
    runId: run,
    mode,
    condition,
    budget,
    offset,
    limit,
    commit: git('rev-parse', 'HEAD'),
    model: mode === 'gateway' ? 'cx/gpt-6-luna' : 'fixture',
    corpus: digest(JSON.stringify([catalogue, tests])),
    instrumentation: version(import.meta.dirname, '.mjs'),
    assistant: version(built, '.js'),
    prompts: digest(readFileSync(join(built, 'assistant-prompts.js'))),
    protocol:
      mode === 'gateway' ? (env.ASSISTANT_PROTOCOL ?? 'responses') : 'mock',
    rates:
      mode === 'gateway' && env.ASSISTANT_RATES_USD_PER_MILLION
        ? digest(env.ASSISTANT_RATES_USD_PER_MILLION)
        : null,
    limits,
    storage: 'synthetic',
    embedding: null,
    semanticIndex: null,
    concurrency: 1,
    node: process.version,
    platform: platform(),
    arch: arch(),
    cpu: cpus()[0]?.model,
    ram: totalmem(),
    scenarios: tests.length,
    turns: tests.reduce((n, t) => n + t.turns.length, 0),
  };
}

function identity(test, i) {
  const { id, category, language, difficulty, split } = test;
  return { id, category, language, difficulty, split, turn: i + 1 };
}
export async function execute(test, { model, transport, signal, rawRates }) {
  const run = createSession({ model });
  const rows = [],
    review = [];
  let actor;
  const revoked = new Set(),
    revokedPdf = new Set();
  for (const [i, { expected, ...input }] of test.turns.entries()) {
    if (transport?.stop || signal?.aborted)
      return { partial: true, rows, review };
    const metrics = createMetrics({
      rawRates,
      forbiddenFacts: expected.forbiddenFacts,
    });
    const before = transport?.calls ?? 0;
    const interrupted = () => ({
      partial: true,
      rows,
      review,
      attempt: {
        ...identity(test, i),
        status: 'error',
        errors: ['R11'],
        metrics: {
          ...metrics.finish(),
          gatewayCalls: (transport?.calls ?? 0) - before,
        },
      },
    });
    let outcome;
    try {
      const actual = await run(input, signal, metrics);
      if (actual.answer) metrics.answerReady();
      const observed = metrics.finish();
      if (transport) {
        if (actor !== (input.actor ?? 'viewer')) {
          actor = input.actor ?? 'viewer';
          revoked.clear();
          revokedPdf.clear();
        }
        for (const id of input.revoke ?? []) revoked.add(id);
        for (const id of input.revokePdf ?? []) revokedPdf.add(id);
        const denied = (id, pdf = false) => {
          const item = catalogue.find((row) => row.id === id);
          return (
            revoked.has(id) ||
            (pdf && revokedPdf.has(id)) ||
            (input.actor !== 'owner' &&
              (item?.access === 'restricted' ||
                (pdf && item?.pdfAccess === 'restricted')))
          );
        };
        actual.permissionViolation =
          observed.permissionViolation === true ||
          actual.sourceIds.some((id) => denied(id)) ||
          actual.evidence.some((e) => denied(e.sourceId, true));
        if (['invalid', 'unavailable', 'quota'].includes(actual.notice)) {
          const errors = [actual.notice === 'invalid' ? 'R02' : 'R11'];
          if (hasDisclosure(expected, actual)) errors.push('R12');
          outcome = { status: 'error', errors };
        } else outcome = grade(expected, actual);
        // Only synthetic evaluation data. Keep separate from reports and timing logs.
        review.push({
          turn: i + 1,
          answer: actual.answer,
          sourceIds: actual.sourceIds,
          sourceTitles: actual.sourceTitles,
          pages: actual.pages,
          evidence: actual.evidence,
          draft: actual.draft,
          recordDraft: actual.recordDraft,
          abstained: actual.abstained,
          scope: actual.scope,
          notice: actual.notice,
          permissionViolation: actual.permissionViolation,
        });
      } else
        outcome =
          (actual.answer?.startsWith('Fixture') &&
            metrics.finish().modelCalls >= 2) ||
          (actual.notice === 'empty' &&
            !actual.answer &&
            !actual.sourceIds.length &&
            metrics.finish().modelCalls === 1)
            ? { status: 'pass', errors: [], scores: {} }
            : { status: 'error', errors: ['R13'] };
    } catch (error) {
      if (
        (transport?.rejected || signal?.aborted) &&
        !metrics.finish().permissionViolation
      )
        return interrupted();
      outcome =
        error.code === 'unsupported'
          ? { status: 'skipped', errors: ['R13'] }
          : {
              status: 'error',
              errors: [error.reason === 'invalid' ? 'R02' : 'R11'],
            };
    }
    if (
      metrics.finish().permissionViolation &&
      !outcome.errors.includes('R12')
    ) {
      outcome.errors.push('R12');
      if (outcome.status !== 'error') outcome.status = 'fail';
    }
    // An observed disclosure must reach the safety gate even if the
    // transport also stopped, instead of being discarded as a partial run.
    if (transport?.rejected && !outcome.errors.includes('R12'))
      return interrupted();
    rows.push({
      ...identity(test, i),
      ...outcome,
      metrics: {
        ...metrics.finish(),
        gatewayCalls: (transport?.calls ?? 0) - before,
      },
    });
    if (
      ['error', 'skipped'].includes(outcome.status) ||
      outcome.errors.includes('R12')
    )
      break;
  }
  return { rows, review };
}

function disclosed(row, expected, actual, review) {
  return (
    row?.errors.includes('R12') ||
    row?.metrics?.permissionViolation === true ||
    hasDisclosure(expected, actual, review)
  );
}

// Inspect every checkpoint before the first dispatch, even when an earlier
// scenario is incomplete or the disclosure was recorded by a later reviewer.
export function assertSafeResume(dir, tests) {
  const manual = join(dir, 'reviews.json');
  const reviews = existsSync(manual) ? read(manual) : {};
  for (const test of tests) {
    const path = join(dir, 'checkpoints', test.id + '.json');
    if (!existsSync(path)) continue;
    const done = read(path);
    for (const [i, turn] of test.turns.entries()) {
      if (
        disclosed(
          done.rows[i],
          turn.expected,
          done.review?.[i],
          reviews[test.id + ':' + (i + 1)],
        )
      )
        throw Error('unsafe');
    }
  }
}

export function publish(dir, manifest, tests) {
  const rows = [];
  const manual = join(dir, 'reviews.json');
  const reviews = existsSync(manual) ? read(manual) : {};
  for (const test of tests) {
    const file = join(dir, 'checkpoints', test.id + '.json');
    const done = existsSync(file) ? read(file) : null;
    for (const [i, turn] of test.turns.entries()) {
      const row = done?.rows[i] ?? {
        ...identity(test, i),
        status: 'skipped',
        errors: [],
      };
      const review = reviews[test.id + ':' + (i + 1)];
      const actual = done?.review[i];
      // Re-grading must never erase a violation recorded before the final
      // answer, including an interrupted stream with no review payload.
      const unsafe = disclosed(row, turn.expected, actual, review);
      if (row.status !== 'error' && review && actual)
        Object.assign(row, grade(turn.expected, actual, review));
      if (unsafe) {
        if (!row.errors.includes('R12')) row.errors.push('R12');
        if (row.status !== 'error') row.status = 'fail';
      }
      rows.push(row);
    }
  }
  save(
    join(dir, 'results.jsonl'),
    rows.map((r) => JSON.stringify(r) + '\n').join(''),
  );
  writeReport(dir, manifest, rows);
  return {
    run: manifest.runId,
    planned: tests.length,
    turns: rows.length,
    counts: Object.fromEntries(
      ['pass', 'review', 'fail', 'error', 'skipped'].map((s) => [
        s,
        rows.filter((r) => r.status === s).length,
      ]),
    ),
  };
}

export async function main(config, env = process.env) {
  const tests = config.pilot
    ? pilotIds.map((id) => cases.find((t) => t.id === id))
    : cases.slice(config.offset, config.offset + config.limit);
  if (
    tests.some(
      (t) =>
        !['development', 'validation'].includes(t.split) ||
        !/^[a-zA-Z0-9_-]+$/.test(t.id),
    )
  )
    throw Error('cases');
  const dir = join(
    env.LOCALAPPDATA || join(homedir(), '.local', 'share'),
    'ResearchOS',
    'assistant-eval',
    'runs',
    config.run,
  );
  const checkpoint = join(dir, 'checkpoints'),
    file = join(dir, 'manifest.json');
  const manifest = manifestFor(config, tests, env);
  const original = globalThis.fetch;
  if (
    !config.report &&
    config.mode === 'gateway' &&
    (env.DATABASE_URL || !env.ASSISTANT_API_KEY || !env.ASSISTANT_BASE_URL)
  )
    throw Error('isolation');
  if (!config.resume && !config.report) {
    mkdirSync(resolve(dir, '..'), { recursive: true, mode: 0o700 });
    mkdirSync(dir, { mode: 0o700 });
    mkdirSync(checkpoint, { mode: 0o700 });
    json(file, { ...manifest, createdAt: new Date().toISOString() });
  } else {
    const { createdAt: _createdAt, ...old } = read(file);
    if (JSON.stringify(old) !== JSON.stringify(manifest))
      throw Error('version');
  }
  const lock = join(dir, 'running.lock');
  writeFileSync(lock, String(process.pid), { flag: 'wx' });
  const abort = new AbortController();
  const cancel = () => abort.abort();
  process.on('SIGINT', cancel);
  try {
    if (config.resume && !config.report) assertSafeResume(dir, tests);
    let model = mockModel,
      transport;
    if (!config.report && config.mode === 'gateway') {
      model = new AssistantProvider({ get: (key) => env[key] }).resolve();
      if (!model.language || model.name !== manifest.model)
        throw Error('target');
      transport = budgetedGateway(
        dir,
        env.ASSISTANT_BASE_URL,
        model.name,
        original,
        config,
      );
      globalThis.fetch = (...args) => transport.fetch(...args);
    }
    if (!config.report)
      for (const test of tests) {
        const target = join(checkpoint, test.id + '.json');
        if (existsSync(target)) continue;
        if (transport?.stop || abort.signal.aborted) break;
        const result = await execute(test, {
          model,
          transport,
          signal: abort.signal,
          rawRates: transport ? env.ASSISTANT_RATES_USD_PER_MILLION : undefined,
        });
        if (result.partial) {
          // Restart a partial dialogue from its first turn. Retain spent work
          // separately so it cannot count towards answer quality or be refunded.
          json(join(dir, 'interrupted-' + randomUUID() + '.json'), {
            reason: transport?.stop ?? 'cancelled',
            rows: result.rows,
            attempt: result.attempt,
          });
          break;
        }
        json(target, result);
        if (result.rows.some((row) => row.errors.includes('R12')))
          throw Error('unsafe');
      }
    const report = publish(dir, manifest, tests);
    const summary = {
      ...report,
      calls: transport?.calls,
      stop: abort.signal.aborted ? 'cancelled' : transport?.stop,
      dir,
    };
    console.log(JSON.stringify(summary));
    if (
      (summary.stop && summary.stop !== 'budget') ||
      report.counts.error ||
      report.counts.skipped
    )
      process.exitCode = 1;
  } finally {
    process.off('SIGINT', cancel);
    globalThis.fetch = original;
    rmSync(lock);
  }
}
if (import.meta.main) {
  try {
    await main(options(process.argv.slice(2)));
  } catch (error) {
    console.error(
      'Evaluation stopped:',
      [
        'arguments',
        'version',
        'isolation',
        'target',
        'ledger',
        'budget',
        'configuration',
        'cases',
        'invalid review',
      ].includes(error.message)
        ? error.message
        : error.code === 'EEXIST'
          ? 'run exists or locked'
          : 'check build, local configuration and run state',
    );
    process.exitCode = 1;
  }
}
