import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { cases } from './eval-assistant-hybrid-fixture.mjs';
import { ranking, report, run, select } from './eval-assistant-pilot.mjs';

const args = ['--gateway', '--budget', '24'];
const env = {
  ASSISTANT_MODE: 'gateway',
  ASSISTANT_BASE_URL: 'http://localhost/v1',
  ASSISTANT_MODEL: 'cx/gpt-6-luna',
  ASSISTANT_API_KEY: randomUUID(),
};
const { tests } = select(args);

await test('fresh paired queries are distinct from the regression and cannot be substituted via arguments', async () => {
  const fresh = tests.filter((t) => !t.attempt);
  assert.equal(fresh.length, 6);
  assert.equal(new Set(fresh.map((t) => t.question)).size, 6);
  for (const test of fresh)
    assert.ok(!cases.some((c) => c.question === test.question));
  assert.equal(tests.at(-1).question, tests.at(-2).question);
  for (const invalid of [
    [],
    ['--budget', '1'],
    ['--gateway'],
    ['--gateway', '--budget', '25'],
    [...args, '--offset', '8'],
    [...args, '--limit', '-1'],
    [...args, '--prompt', 'custom'],
  ])
    assert.throws(() => select(invalid));
  for (const bad of [
    { DATABASE_URL: 'blocked' },
    { ASSISTANT_MODEL: 'other' },
    { ASSISTANT_BASE_URL: 'https://example.invalid' },
  ])
    await assert.rejects(run(args, { ...env, ...bad }, assert.fail));
});

await test('binary gains penalize noisy and repeated hits, abstentions stay separate', () => {
  const expected = ['a', 'b'];
  assert.deepEqual(ranking(expected, ['b', 'a']), { recall3: 1, ndcg3: 1 });
  assert.deepEqual(ranking([], []), {});
  assert.deepEqual(ranking(expected, []), { recall3: 0, ndcg3: 0 });
  const noisy = ranking(expected, ['a', 'a', 'x', 'b']);
  assert.equal(noisy.recall3, 0.5);
  assert.equal(noisy.ndcg3, 1 / (1 + 1 / Math.log2(3)));
  assert.ok(ranking(expected, ['x', 'a', 'b']).ndcg3 < 1);
});

await test('reports bilingual scores by complete pairs and separates repeat runs and skipped tests', () => {
  const rows = tests.slice(0, 7).map((q, i) => ({
    passed: i !== 3,
    ms: i + 1,
    metrics: ranking(q.expected, i === 3 ? [] : q.expected),
  }));
  const { holdout, coral, skipped } = report(rows, tests);
  assert.deepEqual(holdout.pairs, { complete: 3, bothPassed: 2 });
  assert.deepEqual(holdout.vi, { attempted: 3, passed: 3 });
  assert.deepEqual(holdout.en, { attempted: 3, passed: 2 });
  assert.equal(holdout.meanRecall3, 0.75);
  assert.equal(holdout.meanNdcg3, 0.75);
  assert.deepEqual(coral, { initial: true, repeat: null });
  assert.equal(skipped, 1);
  assert.deepEqual(report(rows.slice(0, 3), tests).holdout.pairs, {
    complete: 1,
    bothPassed: 1,
  });
});

function reply(name, args) {
  return Response.json({
    id: 'resp_fixture',
    model: 'fixture',
    created_at: 1,
    status: 'completed',
    output: [
      {
        type: 'function_call',
        id: 'fc_fixture',
        call_id: 'call_fixture',
        name,
        arguments: JSON.stringify(args),
      },
    ],
    usage: { input_tokens: 13, output_tokens: 5, total_tokens: 18 },
  });
}
const coralPlan = {
  language: 'en',
  queries: ['Phục hồi rạn san hô'],
  order: 'relevance',
  limit: 0,
  filters: [{ key: 'hasPdf', value: 'true' }],
};
const startCoral = [...args, '--offset', '6'];

await test('Vietnamese flood query resolves English source pointers, filters and chronological order', async (t) => {
  t.mock.method(console, 'log', () => {});
  const summary = await run(
    [...args, '--offset', '2', '--limit', '1'],
    env,
    async (_url, init) => {
      const body = JSON.parse(init.body);
      if (body.tools.length > 1)
        return reply('discoverPapers', {
          language: 'vi',
          queries: ['urban flood'],
          order: 'newest',
          limit: 0,
          filters: [
            { key: 'fromYear', value: '2019' },
            { key: 'toYear', value: '2023' },
            { key: 'hasPdf', value: 'true' },
          ],
        });
      const payload = JSON.parse(
        body.input.find((p) => p.role === 'user').content[0].text,
      );
      assert.ok(payload.criteria.some((c) => c.text.includes('ngập đô thị')));
      const matches = payload.papers
        .filter((p) => p.evidence[0].text.toLowerCase().includes('urban flood'))
        .sort((a, b) => a.year - b.year)
        .map((p) => ({ ref: p.ref, criterion: 1, evidence: 1 }));
      assert.equal(matches.length, 2);
      return reply('rankResearch', { matches });
    },
  );
  assert.equal(summary.calls, 2);
  assert.equal(summary.passed, 1);
  assert.equal(summary.holdout.evidence.replayed, 1);
});

await test('real SDK and fixture replay distinguish first miss from a successful repeat without logging content', async (t) => {
  const logs = t.mock.method(console, 'log', () => {});
  const original = globalThis.fetch;
  let round = 0;
  const summary = await run(startCoral, env, async (_url, init) => {
    const body = JSON.parse(init.body);
    if (body.tools.length > 1) {
      round++;
      return reply('discoverPapers', coralPlan);
    }
    const payload = JSON.parse(
      body.input.find((p) => p.role === 'user').content[0].text,
    );
    const paper = payload.papers.find(
      (p) => p.evidence[0].text === coralPlan.queries[0],
    );
    return reply('rankResearch', {
      matches: [
        {
          ref: paper.ref,
          criterion: 1,
          evidence: round === 1 ? paper.evidence.length + 1 : 1,
        },
      ],
    });
  });
  assert.equal(globalThis.fetch, original);
  assert.equal(summary.calls, 4);
  assert.equal(summary.holdout.meanNdcg3, null);
  const rows = logs.mock.calls.map((c) => JSON.parse(c.arguments[0]));
  assert.deepEqual(
    rows.map((r) => r.metrics.proposed),
    [1, 1],
  );
  assert.deepEqual(
    rows.map((r) => r.returned),
    [0, 1],
  );
  assert.deepEqual(summary.coral, { initial: false, repeat: true });
  assert.equal(rows[1].metrics.evidence, true);
  const output = JSON.stringify([rows, summary]);
  assert.doesNotMatch(
    output,
    /SyntheticAuthor|san hô|quote|Fabricated|reef|a1000000-/iu,
  );
  assert.ok(!output.includes(env.ASSISTANT_API_KEY));
});

await test('coverage counts partial rankings and never rewards quota or budget exhaustion as abstention', async (t) => {
  t.mock.method(console, 'log', () => {});
  const partial = await run(
    [...args, '--limit', '1'],
    env,
    async (_url, init) => {
      const body = JSON.parse(init.body);
      if (body.tools.length > 1)
        return reply('discoverPapers', {
          ...coralPlan,
          language: 'vi',
          queries: ['artificial intelligence'],
          filters: [],
        });
      const payload = JSON.parse(
        body.input.find((p) => p.role === 'user').content[0].text,
      );
      const paper = payload.papers.find((p) =>
        p.evidence[0].text.includes('triage'),
      );
      return reply('rankResearch', {
        matches: [{ ref: paper.ref, criterion: 1, evidence: 1 }],
      });
    },
  );
  assert.equal(partial.passed, 0);
  assert.equal(partial.holdout.meanRecall3, 1 / 3);
  assert.deepEqual(partial.holdout.evidence, { nonempty: 1, replayed: 1 });
  let sent = 0;
  const quota = await run([...args, '--offset', '4'], env, async () => {
    sent++;
    return Response.json({}, { status: 429 });
  });
  assert.equal(sent, 1);
  assert.equal(quota.stop, 'quota');
  assert.deepEqual(quota.holdout.abstention, { attempted: 1, passed: 0 });
  assert.equal(quota.skipped, 3);
  const capped = await run(
    ['--gateway', '--budget', '1', '--offset', '6'],
    env,
    async () => {
      sent++;
      return reply('discoverPapers', coralPlan);
    },
  );
  assert.equal(sent, 2);
  assert.equal(capped.stop, 'budget');
  assert.equal(capped.skipped, 1);
});
