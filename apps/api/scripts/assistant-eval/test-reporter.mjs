import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { reportModel } from './report-data.mjs';
import { writeReport } from './reporter.mjs';

const model = reportModel();
const manifest = {
  runId: 'test-1',
  mode: 'gateway',
  model: 'cx/test',
  commit: '123ff567',
};
function row(id, turn, status, ms, fields = {}) {
  return {
    id,
    turn,
    status,
    category: 'C10',
    language: 'mixed',
    difficulty: 'hard',
    split: 'validation',
    metrics: { totalLatencyMs: ms },
    ...fields,
  };
}
function output(t) {
  const dir = mkdtempSync(join(tmpdir(), 'researchos-report-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('conversation totals preserve failures, reviews, skipped cases and known denominators', (t) => {
  const dir = output(t);
  const rows = [
    row('a', 1, 'pass', 10, { scores: { precision: 0, correctness: 1 } }),
    row('a', 2, 'review', 20, { scores: { precision: 1 } }),
    row('b', 1, 'fail', 32, { errors: ['R12'] }),
    row('b', 2, 'fail', 33, { errors: ['R12', 'R01'] }),
    row('c', 1, 'skipped', 65),
    row('d', 1, 'error', null),
    row('e', 1, 'pass', 5, {
      metrics: {
        totalLatencyMs: 5,
        inputTokens: 0,
        outputTokens: 7,
        tools: { readPaperPdf: 2 },
      },
    }),
  ];
  const summary = writeReport(dir, manifest, rows);
  const { overall } = summary;
  assert.deepEqual(overall.scenarios, {
    total: 5,
    error: 1,
    fail: 1,
    skipped: 1,
    review: 1,
    pass: 1,
  });
  assert.equal(overall.turns.total, 7);
  assert.equal(overall.errors.R12, 1);
  assert.deepEqual(overall.latency, { n: 5, p50: 20, p95: 33, max: 33 });
  assert.deepEqual(overall.scores.precision, { n: 2, mean: 0.5 });
  assert.deepEqual(overall.scores.correctness, { n: 1, mean: 1 });
  assert.deepEqual(overall.usage.inputTokens, { knownTotal: 0, unknown: 5 });
  assert.deepEqual(overall.usage.estimatedUsd, {
    knownTotal: null,
    unknown: 6,
  });
  assert.equal(overall.tools.readPaperPdf, 2);
  assert.equal(summary.byCategory.C10.turns.total, 7);
  assert.equal(summary.byDifficulty.hard.turns.total, 7);
  assert.equal(summary.bySplit.validation.scenarios.total, 5);
  assert.equal(summary.byLanguage.mixed.scenarios.total, 5);
  assert.deepEqual(
    JSON.parse(readFileSync(join(dir, 'summary.json'))),
    summary,
  );
  assert.equal(
    readFileSync(join(dir, 'failures.csv'), 'utf8').trim().split('\n').length,
    6,
  );
  assert.deepEqual(Object.keys(summary.byCategory), ['C10']);
  const persisted = JSON.parse(readFileSync(join(dir, 'report-data.json')));
  assert.deepEqual(
    model.summary(model.project(persisted.run, persisted.rows)),
    summary,
  );
});

test('no synthetic quality scores, duplicate turns or implied zero for missing figures', () => {
  const rows = Array.from({ length: 20 }, (_, i) =>
    row('a', i, 'pass', i + 1, { scores: { precision: 1 } }),
  );
  const mock = model.summary(
    model.project({ ...manifest, mode: 'mock' }, rows),
  ).overall;
  assert.deepEqual(mock.scores.precision, { mean: null, n: 0 });
  assert.deepEqual(mock.latency, { n: 20, p50: 10, p95: 19, max: 20 });
  assert.deepEqual(model.aggregate([]).latency, {
    n: 0,
    p50: null,
    p95: null,
    max: null,
  });
  assert.throws(() => model.project(manifest, [rows[0], rows[0]]));
});

test('allowlisted export keeps user text, argument fields and injected values out of every artifact', (t) => {
  const dir = output(t);
  const canary = '</script>private-probe';
  writeReport(
    dir,
    { ...manifest, token: canary, model: canary, runId: '=private-probe' },
    [
      row('a', 1, 'fail', 1, {
        question: canary,
        answer: canary,
        errors: ['R03', canary],
        language: canary,
        scores: { precision: canary, notes: canary },
        metrics: { inputTokens: canary, tools: { [canary]: 1 }, args: canary },
      }),
    ],
  );
  for (const name of readdirSync(dir)) {
    const content = readFileSync(join(dir, name), 'utf8');
    assert.ok(!content.includes('private-probe'), name);
  }
  const html = readFileSync(join(dir, 'report.html'), 'utf8');
  assert.ok(html.includes('Content-Security-Policy'));
  assert.equal(html.match(/<script>/g).length, 1);
  assert.throws(() => model.project(manifest, [row('=bad', 1, 'fail', null)]));
});
