import 'reflect-metadata';
import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { backends, retrieve } from './backends.mjs';
import { exact, sizes, summarize } from './fixture.mjs';
import { sandbox } from './sandbox.mjs';

const { values: flags } = parseArgs({
  options: {
    'temporary-docker': { type: 'boolean' },
    qwen: { type: 'boolean' },
    smoke: { type: 'boolean' },
  },
});
if (!flags['temporary-docker'])
  throw new Error('Opt in with --temporary-docker');
process.env.ASSISTANT_PDF_INDEX = 'true';
process.env.ASSISTANT_PDF_SEMANTIC = 'true';

async function testChanges(pg, engines, query) {
  const passes = [];
  for (const engine of engines) {
    const baseline = await engine.search(query);
    assert.equal(baseline.length, 10);
    const [revoked, updated, moved, deleted, unchanged] = baseline;
    await pg.query('BEGIN');
    try {
      await pg.query('UPDATE access_rows SET readable=false WHERE id=$1', [
        revoked,
      ]);
      await pg.query('UPDATE access_rows SET revision=revision+1 WHERE id=$1', [
        updated,
      ]);
      await pg.query('UPDATE access_rows SET grp=grp+1 WHERE id=$1', [moved]);
      await pg.query('DELETE FROM access_rows WHERE id=$1', [deleted]);
      const hits = await engine.search(query);
      assert.ok(hits.includes(unchanged));
      assert.ok(
        [revoked, updated, moved, deleted].every((id) => !hits.includes(id)),
      );
    } finally {
      await pg.query('ROLLBACK');
    }
    assert.deepEqual(await engine.search(query), baseline);
    passes.push(engine.name);
  }
  return passes;
}

async function measure(engines, rows, queries, filtered) {
  const samples = engines.map(() => []);
  const shared = queries.map((q) => (filtered ? q : { ...q, group: null }));
  const expected = shared.map((query) => exact(rows, query));
  for (const engine of engines) await engine.search(shared[0]);
  for (const [i, query] of shared.entries()) {
    // Rotate first engine so it does not bear all cold-cache effects.
    for (let n = 0; n < engines.length; n++) {
      const j = (n + i) % engines.length;
      const engine = engines[j];
      const start = performance.now();
      const { ids: actual } = await retrieve(engine, query);
      const ms = performance.now() - start;
      assert.equal(new Set(actual).size, actual.length);
      assert.ok(
        actual.every(
          (id) =>
            rows[id - 1] && (!filtered || rows[id - 1].group === query.group),
        ),
      );
      if (engine.name === 'current') {
        const visible = filtered
          ? rows.filter((r) => r.group === query.group).length
          : rows.length;
        assert.equal(actual.length, visible > 2048 ? 0 : 10);
      } else {
        assert.equal(actual.length, 10);
      }
      samples[j].push({ ms, expected: expected[i], actual });
    }
  }
  return Object.fromEntries(
    engines.map((engine, i) => [engine.name, summarize(samples[i])]),
  );
}

await sandbox(flags, async (ctx) => {
  const { data, pg, versions } = ctx;
  const { engines, load, index, pause } = await backends(ctx);
  console.log(
    JSON.stringify({
      versions,
      qwen: !!flags.qwen,
      digest: data.digest,
      smoke: !!flags.smoke,
    }),
  );
  const rows = [];
  let pgMs = 0,
    qMs = 0;
  for (const n of flags.smoke ? [1000] : sizes) {
    console.error('Loading', n);
    await pause();
    while (rows.length < n) {
      const batch = Array.from(
        { length: Math.min(n - rows.length, 128) },
        (_, i) => data.row(rows.length + i + 1),
      );
      const loadTime = await load(batch);
      pgMs += loadTime.pgMs;
      qMs += loadTime.qMs;
      rows.push(...batch);
      if (rows.length % 4096 < batch.length)
        console.error('Loaded', rows.length, 'of', n);
    }
    console.error('Indexing', n);
    const build = await index(n);
    console.error('Measuring', n);
    if (n === 1000) {
      const changes = await testChanges(pg, engines, data.queries[0]);
      console.log(JSON.stringify({ changeChecksPassed: changes }));
    }
    const queries = flags.smoke ? data.queries.slice(0, 2) : data.queries;
    const unfiltered = await measure(engines, rows, queries, false);
    const filtered = await measure(engines, rows, queries, true);
    console.log(
      JSON.stringify({
        n,
        pgLoadMs: Math.round(pgMs),
        qLoadMs: Math.round(qMs),
        build,
        unfiltered,
        filtered,
      }),
    );
  }
});
