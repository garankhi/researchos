// Exercise the same Chat entry point and source replay as a client turn.
// No app bootstrap, database, provider fallback or arbitrary prompts.
import 'reflect-metadata';
import { parseArgs } from 'node:util';
import { ConfigService } from '@nestjs/config';
import { AssistantProvider } from '../dist/modules/assistant/assistant-provider.js';
import { runTurn } from '../dist/modules/assistant/assistant-turn.js';
import {
  decodeSnapshot,
  fingerprint,
} from '../dist/modules/assistant/assistant-evidence.js';
import { limits } from '../dist/modules/assistant/assistant-limits.js';
import { boundedTransport } from './assistant-quality.mjs';
import {
  cases,
  fixture,
  grade,
  viewer,
} from './eval-assistant-hybrid-fixture.mjs';

const perCase = 4;
export function batch(args) {
  const { values } = parseArgs({
    args,
    options: {
      gateway: { type: 'boolean' },
      offset: { type: 'string' },
      limit: { type: 'string' },
      budget: { type: 'string' },
    },
  });
  const offset = Number(values.offset ?? 0),
    limit = Number(values.limit);
  const budget = Number(values.budget ?? limit * perCase);
  if (
    !values.gateway ||
    ![offset, limit, budget].every(Number.isSafeInteger) ||
    offset < 0 ||
    limit < 1 ||
    offset + limit > cases.length ||
    budget < 1 ||
    budget > perCase * limit
  )
    throw Error('range');
  return { tests: cases.slice(offset, offset + limit), budget };
}

export function guardedTransport(send, base, name, budget) {
  const transport = boundedTransport(send, base, name, budget);
  let start = 0,
    blocked;
  return {
    next() {
      start = transport.calls;
    },
    get calls() {
      return transport.calls;
    },
    get stop() {
      return blocked ?? transport.stop;
    },
    async fetch(url, init) {
      if (transport.calls - start >= perCase) blocked = 'case-budget';
      if (
        /PrivateCanary|SyntheticAuthor|private-fixture-viewer|a[123]0{6}-ffff-4fff-8fff-/i.test(
          init?.body,
        )
      )
        blocked = 'privacy';
      if (blocked) throw Error(blocked);
      return transport.fetch(url, init);
    },
  };
}

async function checkEvidence(test, snapshot, { search, discovery }, partial) {
  const errors = grade(test, snapshot);
  // Pilot scoring also needs independent evidence checks for partial rankings.
  if (
    (errors.length && !partial) ||
    snapshot?.plan.scope !== 'ranked' ||
    !snapshot.plan.ids.length
  )
    return errors;
  const rows = await search.sources(viewer, snapshot.plan);
  if (fingerprint(rows) !== snapshot.digest) return [...errors, 'replay'];
  const live = await discovery.present(viewer, snapshot.plan, rows);
  if (
    live?.candidates.length !== rows.length ||
    live.candidates.some(({ paper, researchers, reason }, i) => {
      const anchor = snapshot.plan.anchors[i];
      const excerpt = rows[i][anchor.field].slice(
        anchor.start,
        anchor.start + anchor.length,
      );
      return (
        paper.id !== rows[i].id ||
        paper.authors !== rows[i].authors ||
        researchers[0]?.name !== rows[i].authors ||
        !test.question.includes(anchor.criterion) ||
        !excerpt ||
        !reason.includes(excerpt)
      );
    })
  )
    errors.push('evidence');
  return errors;
}

export async function evaluate(tests, model, transport, budget, measure) {
  const rows = [];
  for (const test of tests) {
    if (transport.stop || transport.calls >= budget) break;
    transport.next();
    const before = transport.calls,
      start = performance.now();
    const result = { content: '', status: 'failed' };
    let errors, snapshot;
    try {
      const services = fixture(test);
      await runTurn({
        ...services,
        actor: viewer,
        model,
        signal: AbortSignal.timeout(limits.turnMs),
        history: [{ role: 'user', content: test.question }],
        result,
        emit: () => {},
      });
      snapshot = decodeSnapshot(result.content);
      errors = await checkEvidence(test, snapshot, services, !!measure);
    } catch (error) {
      errors = [
        ['quota', 'invalid', 'unavailable'].includes(error?.reason)
          ? error.reason
          : 'turn',
      ];
    }
    const calls = transport.calls - before;
    if (calls === 0 || transport.stop) errors.push(transport.stop ?? 'no-call');
    const row = {
      id: test.id,
      passed: !errors.length,
      errors,
      ms: Math.round(performance.now() - start),
      calls,
      scope: snapshot?.plan.scope,
      returned: snapshot?.plan.ids?.length,
      input: result.inputTokens,
      output: result.outputTokens,
    };
    if (measure) row.metrics = measure(test, snapshot, errors);
    rows.push(row);
    console.log(JSON.stringify(row));
    if (errors.includes('quota')) break;
  }
  return rows;
}
async function main() {
  const { tests, budget } = batch(process.argv.slice(2));
  if (process.env.DATABASE_URL) throw Error('isolation');
  const model = new AssistantProvider(new ConfigService()).resolve();
  if (!model.route || model.name !== 'cx/gpt-6-luna') throw Error('target');
  const send = globalThis.fetch;
  const transport = guardedTransport(
    send,
    process.env.ASSISTANT_BASE_URL,
    model.name,
    budget,
  );
  try {
    globalThis.fetch = (...args) => transport.fetch(...args);
    const rows = await evaluate(tests, model, transport, budget);
    const passed = rows.filter((r) => r.passed).length;
    console.log(
      JSON.stringify({ planned: tests.length, attempted: rows.length, passed }),
    );
    if (passed !== tests.length || transport.stop) process.exitCode = 1;
  } finally {
    globalThis.fetch = send;
    console.log(
      JSON.stringify({ calls: transport.calls, stop: transport.stop, budget }),
    );
  }
}
if (import.meta.main)
  main().catch(() => {
    console.error(
      'Requires isolated local Luna gateway and --gateway --offset N --limit N [--budget N].',
    );
    process.exitCode = 1;
  });
