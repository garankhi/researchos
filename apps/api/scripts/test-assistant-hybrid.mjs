import assert from 'node:assert/strict';
import test from 'node:test';
import { batch, guardedTransport } from './eval-assistant-hybrid.mjs';
import {
  cases,
  fixture,
  grade,
  viewer,
} from './eval-assistant-hybrid-fixture.mjs';

await test('requires fixed synthetic cases, a bounded batch and explicit gateway opt-in', () => {
  const args = ['--gateway', '--offset', '1', '--limit', '3'];
  assert.deepEqual(batch(args), { tests: cases.slice(1, 4), budget: 12 });
  assert.equal(batch([...args, '--budget', '9']).budget, 9);
  assert.equal(new Set(cases.map((c) => c.question)).size, 8);
  for (const invalid of [
    ['--limit', '1'],
    ['--gateway'],
    ['--gateway', '--limit', '0'],
    [...args, '--budget', '13'],
    [...args, '--prompt', 'arbitrary'],
    ['--gateway', '--offset', '7', '--limit', '2'],
  ])
    assert.throws(() => batch(invalid));
});

await test('blocks synthetic private fields before dispatch and caps attempts per case and per batch', async () => {
  const url = 'http://localhost/v1',
    model = 'fixture';
  let sent = 0;
  const make = (budget = 8) =>
    guardedTransport(
      async () => {
        sent++;
        return { ok: true };
      },
      url,
      model,
      budget,
    );
  const send = (transport, prompt = 'synthetic') =>
    transport.fetch(url + '/responses', {
      method: 'POST',
      body: JSON.stringify({ model, prompt }),
    });
  for (const field of [
    'SyntheticAuthor',
    'PrivateCanary',
    'a1000000-ffff-4fff-8fff-000000000001',
    viewer,
  ]) {
    const t = make();
    await assert.rejects(send(t, field), /privacy/);
    assert.equal(t.calls, 0);
  }
  assert.equal(sent, 0);
  const t = make();
  for (let i = 0; i < 4; i++) await send(t);
  await assert.rejects(send(t), /case-budget/);
  assert.equal(sent, 4);
  const small = make(1);
  await send(small);
  small.next();
  await assert.rejects(send(small), /budget/);
  assert.equal(sent, 5);
});

await test('rejects the screenshot routing error, missing filters, wrong order, noisy hits and missing results', async () => {
  const sample = cases[0],
    { search, pdf } = fixture(sample);
  const ids = await pdf.rankPapers(viewer, 'topic', undefined, {
    hasPdf: true,
  });
  const eligible = await search.rankedSources(viewer, ids, { hasPdf: true });
  assert.ok(eligible.length > 2);
  assert.ok(eligible.every((p) => !p.title.includes('PrivateCanary')));
  const plan = {
    scope: 'ranked',
    ids: ids.slice(0, 2),
    fromYear: null,
    toYear: null,
    hasPdf: true,
    order: 'relevance',
  };
  assert.deepEqual(grade(sample, { plan }), []);
  assert.deepEqual(
    grade(sample, { plan: { scope: 'research', q: 'trí tuệ nhân tạo' } }),
    ['scope'],
  );
  assert.deepEqual(grade(sample, { plan: { ...plan, hasPdf: null } }), [
    'hasPdf',
  ]);
  for (const actual of [ids, [], [ids[0], ids[0]]])
    assert.deepEqual(grade(sample, { plan: { ...plan, ids: actual } }), [
      'results',
    ]);
  const authorTest = cases.find((t) => t.order === 'authorWorks');
  assert.deepEqual(
    grade(authorTest, { plan: { ...plan, order: 'authorWorks' } }),
    ['results'],
  );
  const empty = cases.find((t) => !t.expected.length);
  assert.deepEqual(
    grade(empty, { plan: { ...plan, ids: [] }, notice: 'empty' }),
    [],
  );
  assert.deepEqual(
    grade(empty, { plan: { ...plan, ids: [] }, notice: 'unavailable' }),
    ['notice'],
  );
});
