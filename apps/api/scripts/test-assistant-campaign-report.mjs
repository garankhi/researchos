import test from 'node:test';
import assert from 'node:assert/strict';
import { compareReviewed, mergeReviews } from './assistant-campaign-report.mjs';
const review = {
  correct: true,
  routing: true,
  claims: 0,
  citations: 0,
  coveredClaims: 0,
  supportedCitations: 0,
  unsupportedClaims: 0,
};
const rows = [
  {
    id: 'one',
    turn: 1,
    category: 'C10',
    split: 'validation',
    status: 'pass',
    scores: { correctness: 1 },
  },
  {
    id: 'one',
    turn: 2,
    category: 'C10',
    split: 'validation',
    status: 'fail',
    scores: { correctness: 0 },
  },
  { id: 'two', turn: 1, category: 'C10', split: 'validation', status: 'error' },
];
void test('merge requires exactly one valid label per completed answer', () => {
  const a = { 'one:1': review },
    b = { 'one:2': review };
  assert.deepEqual({ ...mergeReviews(rows, [a, b]) }, { ...a, ...b });
  assert.throws(() => mergeReviews(rows, [a]), /missing/);
  assert.throws(() => mergeReviews(rows, [a, a, b]), /duplicate/);
  assert.throws(
    () => mergeReviews(rows, [a, b, { 'two:1': review }]),
    /unknown/,
  );
  assert.throws(
    () => mergeReviews(rows, [a, { 'one:2': {} }]),
    /invalid review/,
  );
});
void test('pair whole scenarios with equal turn identities and split, including errors', () => {
  const after = rows.map((r, i) =>
    i === 1 ? { ...r, status: 'pass', scores: { correctness: 1 } } : r,
  );
  const result = compareReviewed(rows, after);
  assert.deepEqual(result.overall, {
    both: 0,
    gained: 1,
    lost: 0,
    neither: 1,
    n: 2,
    delta: 0.5,
  });
  assert.deepEqual(result.overall, result.bySplit.validation);
  assert.throws(() => compareReviewed(rows, after.slice(1)));
  assert.throws(() => compareReviewed(rows, [...after, after[0]]), /duplicate/);
  assert.throws(
    () =>
      compareReviewed(
        rows,
        after.map((r) => ({ ...r, status: 'review' })),
      ),
    /incomplete/,
  );
});
