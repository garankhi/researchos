// All inputs stay on the evaluator's machine. The comparison contains
// aggregate counts only, including skipped and interrupted scenarios.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { humanScores } from './assistant-eval/scoring.mjs';

const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const rows = (dir) =>
  readFileSync(join(dir, 'results.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
function requiredReviews(results) {
  return new Set(
    results
      .filter((r) => !['error', 'skipped'].includes(r.status))
      .map((r) => r.id + ':' + r.turn),
  );
}

export function mergeReviews(results, parts) {
  const remaining = requiredReviews(results);
  const all = Object.create(null);
  for (const part of parts)
    for (const [id, entry] of Object.entries(part)) {
      if (!remaining.delete(id)) throw Error('duplicate or unknown turn');
      humanScores(entry);
      all[id] = entry;
    }
  if (remaining.size) throw Error('missing reviews');
  return all;
}

function scenarios(results) {
  const map = new Map();
  for (const row of results) {
    if (!map.has(row.id)) map.set(row.id, []);
    map.get(row.id).push(row);
  }
  return map;
}

function compare(before, after) {
  const a = scenarios(before),
    b = scenarios(after);
  const pairs = { both: 0, gained: 0, lost: 0, neither: 0 };
  const ok = (turns) => turns.every((t) => t.status === 'pass');
  for (const [key, left] of a) {
    const right = b.get(key);
    assert.deepEqual(
      left.map((t) => [t.turn, t.category, t.split]),
      right?.map((t) => [t.turn, t.category, t.split]),
    );
    pairs[
      ok(left)
        ? ok(right)
          ? 'both'
          : 'lost'
        : ok(right)
          ? 'gained'
          : 'neither'
    ]++;
  }
  assert.equal(a.size, b.size);
  return {
    ...pairs,
    n: a.size,
    delta: a.size ? (pairs.gained - pairs.lost) / a.size : null,
  };
}

export function compareReviewed(before, after) {
  for (const items of [before, after]) {
    const seen = new Set();
    for (const row of items) {
      const key = row.id + ':' + row.turn;
      if (
        seen.has(key) ||
        !['pass', 'fail', 'error', 'skipped'].includes(row.status) ||
        (['pass', 'fail'].includes(row.status) &&
          ![0, 1].includes(row.scores?.correctness))
      )
        throw Error('duplicate or incomplete turn');
      seen.add(key);
    }
  }
  const by = (field) =>
    Object.fromEntries(
      [...new Set(before.map((r) => r[field]))].map((k) => [
        k,
        compare(
          before.filter((r) => r[field] === k),
          after.filter((r) => r[field] === k),
        ),
      ]),
    );
  return {
    overall: compare(before, after),
    bySplit: by('split'),
    byCategory: by('category'),
  };
}

if (import.meta.main) {
  const [command, stage] = process.argv.slice(2);
  const root = join(
    process.env.LOCALAPPDATA,
    'ResearchOS',
    'assistant-eval',
    'runs',
    'phase20',
  );
  if (existsSync(join(root, 'running.lock'))) throw Error('campaign active');
  if (
    command === 'merge' &&
    ['candidate', 'final', 'holdout'].includes(stage)
  ) {
    const dir = join(root, stage);
    const files = readdirSync(dir)
      .filter((f) => /^labels-[a-z0-9-]+\.json$/.test(f))
      .sort();
    const all = mergeReviews(
      rows(dir),
      files.map((f) => read(join(dir, f))),
    );
    writeFileSync(
      join(dir, 'reviews.json'),
      JSON.stringify(all, null, 2) + '\n',
      { flag: 'wx', mode: 0o600, flush: true },
    );
    console.log(
      JSON.stringify({ reviews: Object.keys(all).length, files: files.length }),
    );
  } else if (command === 'compare' && !stage) {
    const prior = join(root, 'rescore-v2'),
      candidate = join(root, 'final');
    const a = read(join(prior, 'manifest.json')),
      b = read(join(candidate, 'manifest.json'));
    for (const key of [
      'model',
      'protocol',
      'storage',
      'corpus',
      'concurrency',
      'condition',
    ])
      assert.equal(a[key], b[key]);
    assert.equal(a.scorer, b.instrumentation);
    console.log(
      JSON.stringify(compareReviewed(rows(prior), rows(candidate)), null, 2),
    );
  } else
    throw Error(
      'expected merge candidate, merge final, merge holdout or compare',
    );
}
