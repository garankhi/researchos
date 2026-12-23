import assert from 'node:assert/strict';
import test from 'node:test';
import { batch, cases, evaluate, grade } from './eval-assistant-list.mjs';

await test('synthetic list suite covers both languages, explicit search and follow-ups without retrieval state', () => {
  assert.equal(new Set(cases.map((t) => t.history.at(-1).content)).size, 30);
  assert.equal(cases.filter((t) => t.lang === 'vi').length, 15);
  assert.equal(
    cases[0].history[0].content,
    '/search Tìm random 5 bài báo trong hệ thống',
  );
  for (const t of cases) {
    assert.equal(t.history.at(-1).content.startsWith('/search '), t.force);
    if (t.history.length > 1) {
      assert.equal(t.history.length, 3);
      assert.doesNotMatch(
        t.history[1].content,
        /seed|offset|source|digest|answer/i,
      );
    }
    const field = { lookup: 'plan', count: 'analytics' }[t.kind] ?? t.kind;
    assert.deepEqual(grade(t, { [field]: t.expected ?? true }), []);
  }
});

await test('rejects the screenshot keyword plan, invented filters, wrong continuation sizes and unsupported requests routed as lists', () => {
  const first = cases[0];
  assert.ok(
    first.expected &&
      typeof first.expected === 'object' &&
      !Array.isArray(first.expected),
  );
  assert.deepEqual(
    grade(first, { plan: { scope: 'research', q: 'bài báo' } }),
    ['tool'],
  );
  assert.deepEqual(
    grade(first, {
      list: { ...first.expected, keyword: 'bài báo', hasPdf: false },
    }),
    ['keyword', 'hasPdf'],
  );
  assert.deepEqual(
    grade(
      cases.find((t) => t.expected === 0),
      { more: 5 },
    ),
    ['limit'],
  );
  assert.deepEqual(
    grade(
      cases.find((t) => t.kind === 'unsupported'),
      { list: first.expected },
    ),
    ['tool'],
  );
});

await test('requires opt-in, fixed cases, integer offset and an explicit bounded call limit', () => {
  const args = ['--gateway', '--limit', '10'];
  assert.deepEqual(batch([...args, '--offset', '10']), cases.slice(10, 20));
  assert.equal(batch(['--gateway', '--limit', '40']).length, 30);
  for (const invalid of [
    ['--limit', '1'],
    ['--gateway'],
    ['--gateway', '--limit', '41'],
    ['--gateway', '--limit', '0'],
    [...args, '--offset', '30'],
    [...args, '--offset', '-1'],
    [...args, '--offset', '0.5'],
    [...args, '--prompt', 'freeform'],
  ])
    assert.throws(() => batch(invalid));
});

await test('never retries a failed decision, stops on quota and suppresses raw upstream errors', async () => {
  let calls = 0;
  const result = await evaluate(
    cases,
    {
      async route(history, signal, force) {
        const t = cases[calls++];
        assert.deepEqual(history, t.history);
        assert.equal(signal.aborted, false);
        assert.equal(force, t.force);
        if (calls === 1)
          return { list: t.expected, inputTokens: 12, outputTokens: 3 };
        if (calls === 2) return { plan: { scope: 'research', q: 'papers' } };
        throw Object.assign(Error('upstream body'), { reason: 'quota' });
      },
    },
    {},
  );
  assert.equal(calls, 3);
  assert.equal(result.rows[0].input, 12);
  assert.deepEqual(
    result.failures.map((f) => [f.id, f.errors]),
    [
      [2, ['tool']],
      [3, ['quota']],
    ],
  );
  assert.equal(result.failures[0].actual.plan.q, 'papers');
  assert.doesNotMatch(JSON.stringify(result), /upstream body|Tìm random/);
});
