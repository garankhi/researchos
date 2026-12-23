import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluate,
  expectedCounts,
  readOnlyTarget,
} from './eval-assistant-dev.mjs';

const first = {
  id: 'work-a',
  title: 'Private alpha',
  readers: ['reader'],
  others: ['second', 'third'],
};
const second = {
  id: 'work-b',
  title: 'Private beta',
  readers: ['reader'],
  others: [],
};
const counts = [
  { year: 2025, outputs: 3, papers: 1 },
  { year: 2024, outputs: 1, papers: 0 },
  { year: null, outputs: 2, papers: 1 },
];
const reference = async (actor) => (actor === 'reader' ? counts : []);
const analytics = {
  async run(actor, plan) {
    return expectedCounts(await reference(actor), plan.metric, plan.groupBy);
  },
};
const search = {
  async sources(actor, plan) {
    assert.equal(plan.scope, 'research');
    if (actor !== 'reader') return [];
    return [
      { id: 'unrelated', kind: 'OUTPUT' },
      { id: first.id, kind: 'OUTPUT' },
    ];
  },
};

await test('accepts only local dev and strips connection overrides', () => {
  for (const url of [
    'postgres://remote.invalid/researchos',
    'postgres://localhost/production',
    'http://localhost/researchos',
  ])
    assert.throws(() => readOnlyTarget(url));
  const url = new URL(
    readOnlyTarget(
      'postgresql://localhost/researchos?host=remote.invalid&options=unsafe',
    ),
  );
  assert.deepEqual([...url.searchParams.keys()], ['options']);
  assert.match(
    url.searchParams.get('options'),
    /default_transaction_read_only=on/,
  );
});

await test('counts undated works in totals only and checks all years before truncation', () => {
  assert.deepEqual(expectedCounts(counts, 'papers', 'none'), {
    total: 2,
    groupCount: 0,
    rows: [],
  });
  assert.deepEqual(expectedCounts(counts, 'papers', 'year'), {
    total: 1,
    groupCount: 1,
    rows: [{ label: '2025', count: 1 }],
  });
  const years = Array.from({ length: 27 }, (_, i) => ({
    year: 2026 - i,
    outputs: 2,
  }));
  const sample = expectedCounts(years, 'outputs', 'year');
  assert.equal(sample.groupCount, 27);
  assert.equal(sample.total, 54);
  assert.equal(sample.rows.length, 25);
});

await test('includes misses in MRR and never exports titles, users or target IDs', async () => {
  const report = await evaluate([first, second], search, analytics, reference);
  assert.equal(report.status, 'failed');
  assert.deepEqual(report.titles, {
    queries: 2,
    k: 6,
    hitAt1: 0,
    hitAtK: 1,
    mrrAtK: 0.25,
  });
  assert.equal(report.permissions.passed, 2);
  assert.equal(report.permissions.works, 1);
  assert.equal(report.analytics.passed, 12);
  assert.doesNotMatch(
    JSON.stringify(report),
    /Private|work-a|"reader"|second|third/,
  );
});

await test('middle fragment misses do not fail permission checks', async () => {
  const work = {
    ...first,
    title: 'A study of coastal salinity patterns today',
  };
  const mock = {
    async sources(actor, plan) {
      if (plan.q === work.title) return search.sources(actor, plan);
      assert.equal(plan.q, 'of coastal salinity');
      return [];
    },
  };
  const report = await evaluate([work], mock, analytics, reference);
  assert.equal(report.status, 'passed');
  assert.equal(report.permissions.passed, 2);
  assert.equal(report.titles.hitAtK, 1);
  assert.equal(report.fragments.queries, 1);
  assert.equal(report.fragments.mrrAtK, 0);
});

await test('compares the same readers and words with punctuation preserved', async () => {
  const work = {
    ...first,
    title: 'A study of coastal-salinity patterns today',
  };
  const mock = {
    async sources(actor, plan) {
      if (plan.q === work.title) return search.sources(actor, plan);
      assert.equal(actor, 'reader');
      return plan.q === 'of coastal-salinity'
        ? [{ kind: 'OUTPUT', id: work.id }]
        : [];
    },
  };
  const report = await evaluate([work], mock, analytics, reference);
  assert.deepEqual(report.punctuation, { changed: 1, recovered: 1, lost: 0 });
  assert.equal(report.fragments.hitAtK, 0);
});

await test('leaks, missing positive controls and mismatched totals fail closed', async () => {
  const leaking = {
    sources: () => search.sources('reader', { scope: 'research' }),
  };
  const unsafe = await evaluate([first], leaking, analytics, reference);
  assert.equal(unsafe.status, 'failed');
  assert.equal(unsafe.permissions.leaks, 2);
  const denied = await evaluate(
    [first],
    { sources: async () => [] },
    analytics,
    reference,
  );
  assert.equal(denied.permissions.missingPositive, 2);
  assert.equal(denied.status, 'failed');
  const inconsistent = await evaluate(
    [first],
    search,
    { run: async () => ({ total: -1 }) },
    reference,
  );
  assert.equal(inconsistent.status, 'failed');
  assert.equal(inconsistent.analytics.passed, 0);
});

await test('empty datasets or absent permission differences cannot produce a passing audit', async () => {
  const empty = await evaluate([], search, analytics, reference);
  assert.equal(empty.status, 'no-visible-releases');
  assert.equal(empty.titles.mrrAtK, null);
  const all = await evaluate(
    [{ ...first, others: [] }],
    search,
    analytics,
    reference,
  );
  assert.equal(all.status, 'incomplete-no-differential-pair');
  assert.equal(all.permissions.pairs, 0);
});
