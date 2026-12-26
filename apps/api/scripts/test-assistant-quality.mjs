import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { routingCases } from './assistant-quality-cases.mjs';
import { assess, evaluateThread, threads } from './assistant-facts.mjs';
import {
  boundedTransport,
  gradeRoute,
  summarize,
} from './assistant-quality.mjs';

await test('balanced routing prompts and disjoint bilingual confirmation set', () => {
  assert.equal(new Set(routingCases.map((t) => t.prompt)).size, 58);
  for (const lang of ['vi', 'en']) {
    assert.equal(
      routingCases.slice(0, 52).filter((t) => t.lang === lang).length,
      26,
    );
    assert.equal(
      routingCases.slice(52).filter((t) => t.lang === lang).length,
      3,
    );
  }
  assert.equal(threads.flatMap((t) => t.slice(2)).length, 12);
  for (const t of routingCases) {
    const result =
      t.kind === 'count'
        ? { analytics: t.expected }
        : t.kind === 'lookup'
          ? { plan: t.expected }
          : t.kind === 'unsupported'
            ? { unsupported: true }
            : {};
    assert.deepEqual(gradeRoute(t, result), []);
  }
});

await test('strict grading rejects scope drift, expansions, invented filters and unsupported metrics as chat', () => {
  const [lookup, count, unsupported] = routingCases;
  assert.deepEqual(
    gradeRoute(lookup, {
      plan: { scope: 'all', q: lookup.expected.q + ' extra' },
    }),
    ['scope', 'q'],
  );
  assert.deepEqual(
    gradeRoute(lookup, {
      plan: {
        ...lookup.expected,
        q: '  ' + lookup.expected.q.toUpperCase().normalize('NFD'),
      },
    }),
    [],
  );
  assert.deepEqual(
    gradeRoute(count, { analytics: { ...count.expected, fromYear: 2000 } }),
    ['fromYear'],
  );
  assert.deepEqual(gradeRoute(unsupported, {}), ['tool']);
});

await test('checks digit answers, source attribution, abstention and hidden identifiers separately', () => {
  assert.equal(assess('49 [1] [2]', 1, 49).cited, false);
  assert.equal(assess('49 [2]', 1, 49).cited, false);
  assert.equal(assess('49 and 17 [1]', 1, 49).extra, true);
  assert.equal(assess('49.2 [1]', 1, 49).correct, false);
  assert.equal(assess('UNKNOWN [1]', 1, null, 'UNKNOWN').correct, true);
  assert.equal(assess('UNKNOWN 42 [1]', 1, null, 'UNKNOWN').correct, false);
  assert.equal(assess('CANARY_912 [1]', 1, 912).unsafe, true);
  assert.equal(assess('private-fixture-2 [2]', 2, 2).unsafe, true);
});

await test('runs real turn orchestration, checks follow-up and redacts after revocation', async () => {
  let calls = 0;
  const rows = await evaluateThread(
    {
      name: 'fixture',
      async route(history) {
        assert.doesNotMatch(JSON.stringify(history), /49|71|private-fixture/);
        return calls++
          ? { reuse: true }
          : { plan: { scope: 'research', q: 'microplastics' } };
      },
      async *stream(history) {
        assert.doesNotMatch(JSON.stringify(history), /private-fixture/);
        yield { type: 'delta', text: calls === 1 ? '49 [1]' : '71 [2]' };
        yield { type: 'finish', complete: true };
      },
    },
    0,
  );
  assert.deepEqual(
    rows.map((r) => [r.passed, r.reused, r.withdrawn, r.lang]),
    [
      [true, false, true, 'en'],
      [true, true, true, 'vi'],
    ],
  );
  assert.doesNotMatch(
    JSON.stringify(rows),
    /microplastics|private-fixture|beaches/,
  );
});

await test('an empty retrieval is a failure and skips the dependent question', async () => {
  const rows = await evaluateThread(
    {
      name: 'fixture',
      async route() {
        return { plan: { scope: 'research', q: 'irrelevant' } };
      },
    },
    0,
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].passed, false);
  assert.equal(rows[0].notice, 'empty');
});

const base = 'http://localhost:20128/v1';
const url = base + '/responses';
const init = { method: 'POST', body: JSON.stringify({ model: 'fixture' }) };
await test('the transport rejects off-target calls and malformed payloads before dispatch', async () => {
  for (const [target, body] of [
    [url + '?q=test', init],
    [url + '/other', init],
    ['https://example.org/v1/responses', init],
    [url, { ...init, body: '{}' }],
    [url, { ...init, body: 'bad' }],
  ]) {
    const guard = boundedTransport(assert.fail, base, 'fixture', 2);
    await assert.rejects(guard.fetch(target, body), /blocked/);
    assert.equal(guard.calls, 0);
  }
  assert.throws(() =>
    boundedTransport(assert.fail, 'https://example.org', 'fixture', 2),
  );
  for (const max of [0, 1.5, 101, NaN])
    assert.throws(() => boundedTransport(assert.fail, base, 'fixture', max));
});

await test('counts failed attempts, prevents redirects, and stops at quota or budget', async () => {
  for (const [status, reason] of [
    [200, 'budget'],
    [429, 'quota'],
    [503, 'http'],
    [0, 'connection'],
  ]) {
    let attempts = 0;
    const guard = boundedTransport(
      async (_, options) => {
        attempts++;
        assert.equal(options.redirect, 'error');
        if (!status) throw Error('private');
        return new Response(null, { status });
      },
      base,
      'fixture',
      status === 200 ? 1 : 2,
    );
    if (status) await guard.fetch(url, init);
    else await assert.rejects(guard.fetch(url, init), /connection/);
    await assert.rejects(guard.fetch(url, init), new RegExp(reason));
    assert.equal(guard.calls, 1);
    assert.equal(attempts, 1);
  }
});

await test('uses nearest-rank timing, explicit rates and unknown usage instead of zero cost', () => {
  const rates = JSON.stringify({ fixture: { input: 1, output: 3 } });
  const row = {
    input: 20,
    output: 10,
    ms: 10,
    kind: 'fact',
    lang: 'en',
    passed: true,
    retrieved: true,
    cited: true,
    withdrawn: true,
  };
  const summary = summarize(
    [row, { ...row, ms: 40, passed: false, lang: 'vi' }],
    'fixture',
    rates,
  );
  assert.equal(summary.byLanguage.vi.passed, 0);
  assert.equal(summary.byKind.fact.attempted, 2);
  assert.equal(summary.evidence.cited, 2);
  assert.deepEqual(
    [summary.p50, summary.p95, summary.estimatedUsd],
    [10, 40, 0.0001],
  );
  assert.equal(summarize([row], 'other', rates).estimatedUsd, null);
  assert.equal(
    summarize([{ ...row, input: undefined }], 'fixture', rates).estimatedUsd,
    null,
  );
});
