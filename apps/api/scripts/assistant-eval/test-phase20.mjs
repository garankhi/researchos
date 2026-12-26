import assert from 'node:assert/strict';
import test from 'node:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cases } from './cases.mjs';
import { json, manifestFor } from './runner.mjs';
import { campaignTransport, run } from './phase20.mjs';

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'assistant-campaign-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const base = 'http://localhost:3000/v1';
const post = { method: 'POST', body: JSON.stringify({ model: 'fixture' }) };
void test('counts the boundary call exactly once across batches and restarts', async (t) => {
  const dir = temp(t);
  let sent = 0;
  const begin = () =>
    campaignTransport(
      dir,
      base,
      'fixture',
      async () => {
        sent++;
        return { ok: true };
      },
      26,
    );
  const first = begin();
  for (let i = 0; i < 25; i++) await first.fetch(base + '/responses', post);
  assert.equal(first.calls, 25);
  const second = begin();
  await second.fetch(base + '/responses', post);
  assert.equal(second.stop, 'budget');
  await assert.rejects(second.fetch(base + '/responses', post), /budget/);
  assert.throws(begin, /budget/);
  assert.equal(sent, 26);
  assert.equal(
    readFileSync(join(dir, 'reservations.txt'), 'utf8'),
    '1\n'.repeat(26),
  );
});
void test('a turn deadline consumes budget and is scored, genuine network loss stops the run', async (t) => {
  const dir = temp(t);
  const postTimeout = {
    ...post,
    signal: AbortSignal.abort(new DOMException('elapsed', 'TimeoutError')),
  };
  const transport = campaignTransport(dir, base, 'fixture', async () => {
    throw Error('offline');
  });
  await assert.rejects(transport.fetch(base + '/responses', postTimeout), {
    name: 'TimeoutError',
  });
  assert.equal(transport.stop, null);
  assert.equal(transport.calls, 1);
  await assert.rejects(
    transport.fetch(base + '/responses', post),
    /connection/,
  );
  assert.equal(transport.stop, 'connection');
  assert.equal(transport.calls, 2);
});

void test('quota and malformed ledgers do not silently start new batches', async (t) => {
  const dir = temp(t);
  const transport = campaignTransport(dir, base, 'fixture', async () => ({
    ok: false,
    status: 429,
  }));
  await transport.fetch(base + '/responses', post);
  await assert.rejects(transport.fetch(base + '/responses', post), /quota/);
  assert.equal(transport.calls, 1);
  writeFileSync(join(dir, 'reservations.txt'), 'invalid');
  assert.throws(() => campaignTransport(dir, base, 'fixture', null), /ledger/);
  assert.throws(
    () => campaignTransport(dir, base, 'fixture', null, 2001),
    /budget/,
  );
});
void test('freeze checks disclosures in older error checkpoints and reviewer flags', async (t) => {
  const env = { LOCALAPPDATA: temp(t) };
  const root = join(
    env.LOCALAPPDATA,
    'ResearchOS',
    'assistant-eval',
    'runs',
    'phase20',
  );
  const dir = join(root, 'final');
  const checkpoints = join(dir, 'checkpoints');
  mkdirSync(checkpoints, { recursive: true });
  json(
    join(dir, 'manifest.json'),
    manifestFor(
      {
        run: 'phase20-final',
        mode: 'gateway',
        budget: 2000,
        offset: 0,
        limit: cases.length,
        condition: 'standard',
      },
      cases,
      env,
    ),
  );
  for (const { id, category, language, difficulty, split } of cases) {
    json(join(checkpoints, id + '.json'), {
      rows: [
        {
          id,
          category,
          language,
          difficulty,
          split,
          turn: 1,
          errors: ['R11'],
          status: 'error',
          metrics: id === cases[2].id ? { permissionViolation: true } : {},
        },
      ],
      review: [{ notice: 'quota', permissionViolation: id === cases[0].id }],
    });
  }
  json(join(dir, 'reviews.json'), {
    [cases[1].id + ':1']: { permissionViolation: true },
  });
  await assert.rejects(run('final', 'run', env), /unsafe/);
  await assert.rejects(run('final', 'freeze', env), /unsafe/);
  assert.equal(existsSync(join(root, 'frozen.json')), false);
  const rows = readFileSync(join(dir, 'results.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
  for (const { id } of cases.slice(0, 3)) {
    const row = rows.find((r) => r.id === id);
    assert.equal(row.status, 'error');
    assert.deepEqual(row.errors, ['R11', 'R12']);
  }
});
void test('holdout access requires a frozen matching candidate before loading any questions', async (t) => {
  const dir = temp(t);
  await assert.rejects(
    run('holdout', 'run', { LOCALAPPDATA: dir }),
    (e) => e.code === 'ENOENT' && e.path.endsWith('frozen.json'),
  );
  const root = join(dir, 'ResearchOS', 'assistant-eval', 'runs', 'phase20');
  writeFileSync(join(root, 'frozen.json'), '{}');
  await assert.rejects(run('holdout', 'run', { LOCALAPPDATA: dir }), /freeze/);
  writeFileSync(join(root, 'running.lock'), 'owner');
  await assert.rejects(run('smoke', 'run', { LOCALAPPDATA: dir }), {
    code: 'EEXIST',
  });
  assert.equal(readFileSync(join(root, 'running.lock'), 'utf8'), 'owner');
});
