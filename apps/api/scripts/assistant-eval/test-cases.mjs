import test from 'node:test';
import assert from 'node:assert/strict';
import { cases } from './cases.mjs';
import { catalogue } from './fixtures.mjs';

const records = new Map(catalogue.map((row) => [row.id, row]));
const counts = (items, key) =>
  Object.fromEntries(
    Object.entries(Object.groupBy(items, (row) => row[key])).map(([k, v]) => [
      k,
      v.length,
    ]),
  );
test('public suite has stratified splits and contains no sealed cases', () => {
  assert.equal(cases.length, 160);
  assert.equal(new Set(cases.map((c) => c.id)).size, 160);
  assert.deepEqual(counts(cases, 'split'), {
    development: 120,
    validation: 40,
  });
  assert.deepEqual(counts(cases, 'language'), {
    vi: 81,
    en: 49,
    noisy: 10,
    mixed: 20,
  });
  assert.deepEqual(counts(cases, 'difficulty'), {
    easy: 25,
    medium: 69,
    hard: 51,
    edge: 15,
  });
  const sizes = [16, 12, 12, 12, 12, 20, 12, 8, 8, 16, 12, 12, 8];
  for (const [i, size] of sizes.entries()) {
    const key = 'C' + String(i + 1).padStart(2, '0');
    const rows = cases.filter((c) => c.category === key);
    assert.deepEqual(counts(rows, 'split'), {
      development: (size * 3) / 4,
      validation: size / 4,
    });
    rows.forEach((row, j) =>
      assert.equal(row.id, key + '-' + String(j + 1).padStart(3, '0')),
    );
  }
});
test('initial prompts differ after punctuation, accent and case normalization', () => {
  const normalized = cases.map((c) =>
    c.turns[0].question
      .normalize('NFD')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, ''),
  );
  assert.equal(new Set(normalized).size, normalized.length);
});
test('every turn has checkable labels, visible sources, and accessible gold pages', () => {
  assert.equal(records.size, catalogue.length);
  for (const c of cases) {
    const revoked = new Set(),
      revokedPdf = new Set();
    assert.ok(c.turns.length >= (c.category === 'C10' ? 2 : 1));
    for (const {
      question,
      expected,
      actor = 'viewer',
      revoke = [],
      revokePdf = [],
    } of c.turns) {
      assert.ok(question.trim() && Object.keys(expected).length, c.id);
      assert.ok(['viewer', 'owner'].includes(actor));
      for (const id of revoke) {
        assert.ok(records.has(id));
        revoked.add(id);
      }
      for (const id of revokePdf) {
        assert.ok(records.get(id)?.pages?.length);
        revokedPdf.add(id);
      }
      const sources = (expected.sourceIds ?? []).map((id) => records.get(id));
      assert.equal(new Set(sources).size, sources.length);
      for (const source of sources) {
        assert.ok(source && !revoked.has(source.id), c.id);
        assert.ok(actor === 'owner' || source.access !== 'restricted', c.id);
      }
      for (const page of expected.requiredPages ?? []) {
        assert.ok(
          expected.mustCite &&
            sources.some(
              (s) =>
                !revokedPdf.has(s.id) &&
                (actor === 'owner' || s.pdfAccess !== 'restricted') &&
                s.pages?.some((p) => p.page === page && p.text.trim()),
            ),
          c.id,
        );
      }
      for (const fact of expected.requiredFacts ?? []) {
        assert.ok(
          sources.some((s) => JSON.stringify(s).includes(fact)),
          c.id + ' unsupported fact ' + fact,
        );
      }
      if (
        c.category === 'C12' &&
        (!sources.length || revoke.length || revokePdf.length)
      )
        assert.ok(actor === 'owner' || expected.forbiddenFacts?.length, c.id);
      if (c.category === 'C09') assert.ok(expected.draft, c.id);
    }
  }
});
