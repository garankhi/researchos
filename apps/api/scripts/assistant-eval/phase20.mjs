// One campaign, one lock and one append-only call ledger for all stages.
// The development sample and public suite are disjoint from the sealed set.
import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { AssistantProvider } from '../../dist/modules/assistant/assistant-provider.js';
import { cases } from './cases.mjs';
import { budgetedGateway } from './budget.mjs';
import {
  assertSafeResume,
  execute,
  json,
  manifestFor,
  publish,
} from './runner.mjs';

const maximum = 2000;
const sealedHash =
  'f8aaa76df61cfeb640e1abada31e4f356ba2a9904b8172abebc7708377000e1a';
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const smoke = new Set([
  'C01-010',
  'C02-003',
  'C03-005',
  'C04-002',
  'C05-002',
  'C05-004',
  'C06-001',
  'C06-006',
  'C07-002',
  'C08-001',
  'C09-002',
  'C10-009',
  'C11-002',
  'C12-001',
  'C13-001',
]);

export function campaignTransport(root, base, name, send, budget = maximum) {
  if (budget > maximum) throw Error('budget');
  const begin = () =>
    budgetedGateway(root, base, name, send, {
      budget,
      batch: 24,
      countTimeouts: true,
    });
  let current = begin();
  return {
    fetch(...args) {
      // Re-open only an exhausted batch. Never retry a rejected dispatch.
      if (
        current.stop === 'budget' &&
        !current.rejected &&
        current.calls < budget
      ) {
        const next = begin();
        if (next.calls !== current.calls) throw Error('ledger');
        current = next;
      }
      return current.fetch(...args);
    },
    get calls() {
      return current.calls;
    },
    get rejected() {
      return current.rejected;
    },
    get stop() {
      return current.rejected ?? (current.calls >= budget ? 'budget' : null);
    },
  };
}

function inputs(stage, base, root, candidate) {
  if (stage === 'candidate' || stage === 'final') return cases;
  if (stage === 'smoke') {
    const sample = cases.filter(
      (c) => c.split === 'development' && smoke.has(c.id),
    );
    if (sample.length !== smoke.size) throw Error('cases');
    return sample;
  }
  if (stage !== 'holdout') throw Error('stage');
  const frozen = read(join(root, 'frozen.json'));
  if (
    frozen.version !== hash(JSON.stringify(candidate)) ||
    frozen.sealedHash !== sealedHash
  )
    throw Error('freeze');
  const bytes = readFileSync(join(base, 'phase19-holdout.json'));
  if (hash(bytes) !== sealedHash) throw Error('sealed');
  const payload = JSON.parse(bytes.toString('utf8'));
  const tests = Array.isArray(payload) ? payload : payload.cases;
  if (
    tests?.length !== 40 ||
    new Set(tests.map((t) => t.id)).size !== 40 ||
    tests.some(
      (t) =>
        !/^[a-zA-Z0-9_-]+$/.test(t.id) ||
        t.split !== 'holdout' ||
        !t.turns?.length,
    )
  )
    throw Error('cases');
  return tests;
}

function manifest(stage, tests, env) {
  return manifestFor(
    {
      run: 'phase20-' + stage,
      mode: 'gateway',
      budget: maximum,
      offset: 0,
      limit: tests.length,
      condition: 'standard',
    },
    tests,
    env,
  );
}

// Re-grade the saved Phase 19 answers, without recomputing missing page
// evidence or treating a new fixture as evidence available in the old run.
function rescore(base, root, current) {
  const prior = join(base, 'runs', 'phase19-baseline');
  const dir = join(root, 'rescore-v2');
  const original = read(join(prior, 'manifest.json'));
  if (original.corpus !== current.corpus) throw Error('corpus');
  const oldReviews = read(join(prior, 'reviews.json'));
  const target = join(dir, 'checkpoints');
  mkdirSync(target, { recursive: true, mode: 0o700 });
  for (const test of cases) {
    const name = test.id + '.json';
    json(join(target, name), read(join(prior, 'checkpoints', name)));
  }
  json(join(dir, 'reviews.json'), oldReviews);
  const info = {
    ...original,
    runId: 'phase20-rescore-v2',
    scorer: current.instrumentation,
  };
  json(join(dir, 'manifest.json'), info);
  return publish(dir, info, cases);
}

export async function run(stage, action = 'run', env = process.env) {
  if (
    !env.LOCALAPPDATA ||
    !['run', 'report', 'freeze'].includes(action) ||
    (action === 'freeze' && stage !== 'final')
  )
    throw Error('configuration');
  const base = join(env.LOCALAPPDATA, 'ResearchOS', 'assistant-eval');
  const root = join(base, 'runs', 'phase20');
  const lock = join(root, 'running.lock');
  mkdirSync(root, { recursive: true, mode: 0o700 });
  writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 });
  const controller = new AbortController();
  const abort = () => controller.abort();
  const original = globalThis.fetch;
  process.on('SIGINT', abort);
  try {
    const candidate = manifest('final', cases, env);
    if (stage === 'rescore') return rescore(base, root, candidate);
    const tests = inputs(stage, base, root, candidate);
    const active = manifest(stage, tests, env);
    const dir = join(root, stage);
    const checkpoints = join(dir, 'checkpoints');
    const file = join(dir, 'manifest.json');
    const frozen = join(root, 'frozen.json');
    if (action === 'run' && stage !== 'holdout' && existsSync(frozen))
      throw Error('freeze');
    if (action === 'run' && !existsSync(file)) {
      mkdirSync(checkpoints, { recursive: true, mode: 0o700 });
      json(file, active);
    } else if (JSON.stringify(read(file)) !== JSON.stringify(active))
      throw Error('version');
    if (action === 'report') return publish(dir, active, tests);
    if (action === 'freeze') {
      if (existsSync(frozen)) throw Error('freeze');
      for (const test of tests) {
        const result = read(join(checkpoints, test.id + '.json'));
        if (
          result.partial ||
          !result.rows.length ||
          result.rows.some((r) => r.errors.includes('R12'))
        )
          throw Error('unsafe');
      }
      const report = publish(dir, active, tests);
      if (report.counts.review) throw Error('review');
      const rows = readFileSync(join(dir, 'results.jsonl'), 'utf8')
        .trim()
        .split('\n')
        .map(JSON.parse);
      if (
        rows.some(
          (r) =>
            r.errors.includes('R12') ||
            r.metrics?.permissionViolation ||
            (!['skipped', 'error'].includes(r.status) &&
              r.scores?.correctness == null),
        )
      )
        throw Error('unsafe');
      json(frozen, {
        version: hash(JSON.stringify(active)),
        sealedHash,
        at: new Date().toISOString(),
      });
      return report;
    }
    assertSafeResume(dir, tests);
    if (env.DATABASE_URL || !env.ASSISTANT_API_KEY || !env.ASSISTANT_BASE_URL)
      throw Error('isolation');
    const model = new AssistantProvider({ get: (key) => env[key] }).resolve();
    if (
      !model.language ||
      model.name !== active.model ||
      active.protocol !== 'responses'
    )
      throw Error('target');
    const transport = campaignTransport(
      root,
      env.ASSISTANT_BASE_URL,
      model.name,
      original,
    );
    globalThis.fetch = (...args) => transport.fetch(...args);
    let index = 0;
    for (const test of tests) {
      const target = join(checkpoints, test.id + '.json');
      index++;
      if (existsSync(target)) continue;
      if (transport.stop || controller.signal.aborted) break;
      const result = await execute(test, {
        model,
        transport,
        signal: controller.signal,
        rawRates: env.ASSISTANT_RATES_USD_PER_MILLION,
      });
      if (result.partial) {
        json(join(dir, 'interrupted-' + randomUUID() + '.json'), {
          reason: transport.stop ?? 'cancelled',
          rows: result.rows,
          attempt: result.attempt,
        });
        break;
      }
      json(target, result);
      console.log(
        JSON.stringify({
          stage,
          index,
          calls: transport.calls,
          states: result.rows.map((r) => r.status),
        }),
      );
      if (result.rows.some((r) => r.errors.includes('R12')))
        throw Error('unsafe');
    }
    return {
      ...publish(dir, active, tests),
      calls: transport.calls,
      stop: transport.stop,
    };
  } finally {
    process.off('SIGINT', abort);
    globalThis.fetch = original;
    rmSync(lock);
  }
}

if (import.meta.main) {
  try {
    const result = await run(process.argv[2], process.argv[3]);
    console.log(JSON.stringify(result));
    if (result.stop) process.exitCode = 1;
  } catch (e) {
    console.error(
      'Campaign stopped',
      [
        'configuration',
        'target',
        'isolation',
        'ledger',
        'version',
        'budget',
        'stage',
        'freeze',
        'review',
        'unsafe',
        'cases',
        'sealed',
        'corpus',
      ].includes(e.message)
        ? e.message
        : (e.code ?? 'check local run'),
    );
    process.exitCode = 1;
  }
}
