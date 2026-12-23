import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { decodePdfVector, encodePdfVector } from '@researchos/database';
import { backends, retrieve, verified } from './backends.mjs';
import { dot, exact, fixture, summarize } from './fixture.mjs';

await test('the seeded load corpus is nested, normalized and balanced across permission groups', async () => {
  const a = await fixture(),
    b = await fixture();
  for (const id of [1, 1000, 2048, 2049, 100000]) {
    const row = a.row(id);
    assert.deepEqual(row, b.row(id));
    assert.deepEqual(decodePdfVector(encodePdfVector(row.vector)), row.vector);
    assert.ok(Math.abs(dot(row.vector, row.vector) - 1) < 1e-5);
  }
  const rows = Array.from({ length: 1000 }, (_, i) => a.row(i + 1));
  for (const query of a.queries) {
    const hits = exact(rows, query);
    assert.equal(hits.length, 10);
    assert.ok(hits.every((id) => rows[id - 1].group === query.group));
    assert.ok(hits.every((id) => (id - 1) % 20 === a.queries.indexOf(query)));
  }
});

await test('recall counts a missing vector path as zero and uses nearest-rank p95', () => {
  const samples = Array.from({ length: 20 }, (_, i) => ({
    ms: i + 1,
    expected: [1, 2, 3],
    actual: i === 0 ? [] : [1, 1, 3],
  }));
  assert.deepEqual(summarize(samples), {
    queries: 20,
    hits: 38,
    possible: 60,
    recall: 38 / 60,
    p50: 10,
    p95: 19,
    lexicalOnly: 1,
  });
});

await test('a stale, revoked, moved or deleted neighbour never passes the authority read', async () => {
  const candidates = [5, 4, 3, 2, 1].map((id) => ({ id, revision: 1 }));
  const pg = {
    async query(sql, args) {
      assert.match(sql, /WHERE readable AND id=ANY.*AND grp=\$2/);
      assert.deepEqual(args, [[5, 4, 3, 2, 1], 2]);
      return {
        rows: [
          { id: 1, revision: 1 },
          { id: 2, revision: 2 },
          { id: 5, revision: 1 },
        ],
      };
    },
  };
  assert.deepEqual(await verified(pg, candidates, 2), [5, 1]);
});

await test('a missing backend or empty vector result falls back only to an authorized lexical read', async () => {
  const q = { group: 1 };
  const lexical = async (query) => {
    assert.equal(query, q);
    return [8];
  };
  const offline = {
    async search() {
      throw new Error('offline');
    },
  };
  const empty = {
    async search() {
      return [];
    },
  };
  for (const backend of [offline, empty])
    assert.deepEqual(await retrieve(backend, q, lexical), {
      mode: 'lexical',
      ids: [8],
    });
  await assert.rejects(retrieve(offline, q), /offline/);
  await assert.rejects(
    retrieve(offline, { signal: AbortSignal.abort() }, lexical),
    { name: 'AbortError' },
  );
  await assert.rejects(
    retrieve(empty, q, async () => {
      throw new Error('unavailable');
    }),
    /unavailable/,
  );
});

await test('cancellation during a vector lookup suppresses results and fallback', async () => {
  const controller = new AbortController();
  const interrupted = {
    async search() {
      controller.abort();
      return [1];
    },
  };
  await assert.rejects(
    retrieve(interrupted, { signal: controller.signal }, assert.fail),
    { name: 'AbortError' },
  );
});

await test('current ranker drops the whole prefix when window 2049 is visible', async (t) => {
  const saved = [
    process.env.ASSISTANT_PDF_INDEX,
    process.env.ASSISTANT_PDF_SEMANTIC,
  ];
  t.after(() => {
    ['ASSISTANT_PDF_INDEX', 'ASSISTANT_PDF_SEMANTIC'].forEach((name, i) => {
      if (saved[i] === undefined) delete process.env[name];
      else process.env[name] = saved[i];
    });
  });
  process.env.ASSISTANT_PDF_INDEX = 'true';
  process.env.ASSISTANT_PDF_SEMANTIC = 'true';
  const data = await fixture();
  const source = Buffer.concat([
    Buffer.alloc(4),
    Buffer.from(encodePdfVector(data.row(1).vector)).swap32(),
  ]);
  let rows = 1;
  const pg = {
    async query(sql, args) {
      if (sql.startsWith('CREATE')) return;
      assert.equal(args[0], 2049);
      return {
        rows: Array.from({ length: rows }, (_, i) => ({
          id: i + 1,
          revision: 1,
          bytes: Buffer.from(source),
        })),
      };
    },
  };
  const {
    engines: [current],
  } = await backends({ pg, request: async () => {}, data });
  const q = data.queries[0];
  assert.deepEqual(await current.search(q), [1]);
  rows = 2049;
  assert.deepEqual(await retrieve(current, q, async () => [70]), {
    mode: 'lexical',
    ids: [70],
  });
});
