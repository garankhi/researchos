import { setTimeout as sleep } from 'node:timers/promises';
import { decodePdfVector, pdfIndexVersion } from '@researchos/database';
import { rankPaperVectors } from '../../dist/modules/assistant/paper-vector.js';
import { dot, k } from './fixture.mjs';

const collection = '/collections/papers';
const scope = (group) => (group === null ? '' : ' AND grp=$2');

// Neighbours are hints. The local authoritative row must still exist, be
// readable to this caller and refer to exactly the same indexed revision.
export async function verified(pg, candidates, group) {
  const { rows } = await pg.query(
    'SELECT id,revision FROM access_rows WHERE readable AND id=ANY($1::int[])' +
      scope(group),
    group === null
      ? [candidates.map((r) => r.id)]
      : [candidates.map((r) => r.id), group],
  );
  const allowed = new Map(rows.map((r) => [r.id, r.revision]));
  return candidates
    .filter((r) => allowed.has(r.id) && allowed.get(r.id) === r.revision)
    .map((r) => r.id)
    .slice(0, k);
}

export async function retrieve(backend, query, lexical) {
  query.signal?.throwIfAborted();
  try {
    const ids = await backend.search(query);
    query.signal?.throwIfAborted();
    if (ids.length) return { ids, mode: 'vector' };
  } catch (error) {
    query.signal?.throwIfAborted();
    if (!lexical) throw error;
  }
  if (!lexical) return { ids: [], mode: 'empty' };
  const ids = await lexical(query);
  query.signal?.throwIfAborted();
  return { ids, mode: 'lexical' };
}

export async function backends({ pg, request, data }) {
  await pg.query(
    'CREATE UNLOGGED TABLE access_rows (id int PRIMARY KEY,grp int,readable boolean DEFAULT TRUE,revision int DEFAULT 1);' +
      'CREATE UNLOGGED TABLE vectors (id int PRIMARY KEY,grp int,v vector(1024),revision int DEFAULT 1);' +
      'ALTER TABLE vectors SET (parallel_workers=3); SET max_parallel_maintenance_workers=3;' +
      "SET maintenance_work_mem='768MB'; SET hnsw.ef_search=128; SET hnsw.iterative_scan=strict_order",
  );
  await request(collection, 'PUT', {
    vectors: { size: 1024, distance: 'Dot' },
    hnsw_config: {
      m: 16,
      ef_construct: 64,
      full_scan_threshold: 10000,
      max_indexing_threads: 4,
    },
    optimizers_config: { default_segment_number: 1, indexing_threshold: 0 },
  });
  await request(collection + '/index?wait=true', 'PUT', {
    field_name: 'grp',
    field_schema: 'integer',
  });

  const current = {
    name: 'current',
    async search({
      question,
      vector,
      group,
      signal = new AbortController().signal,
    }) {
      const ids = await rankPaperVectors(
        question,
        signal,
        {
          digest: async () => data.digest,
          storedScores: async (_, vectors) =>
            vectors.map((bytes) => dot(decodePdfVector(bytes), vector)),
        },
        async (include, take) => {
          const { rows } = await pg.query(
            'SELECT a.id,a.revision' +
              (include ? ',vector_send(v) AS bytes' : '') +
              ' FROM access_rows a JOIN vectors b ON b.id=a.id AND b.revision=a.revision' +
              ' WHERE readable' +
              (group === null ? '' : ' AND a.grp=$2') +
              ' LIMIT $1',
            group === null ? [take] : [take, group],
          );
          return rows.map(({ id, revision, bytes }) => ({
            id: String(id),
            key: id + '/' + revision,
            indexVersion: pdfIndexVersion(data.digest),
            // pgvector binary format has two int16 fields and network-order floats.
            vector: bytes?.subarray(4).swap32(),
          }));
        },
      );
      return ids.slice(0, k).map(Number);
    },
  };
  const pgvector = {
    name: 'pgvector',
    async search({ vector, group }) {
      const literal = JSON.stringify([...vector]);
      const { rows } = await pg.query(
        'SELECT id,revision FROM vectors WHERE TRUE' +
          scope(group) +
          ' ORDER BY v <#> $1::vector LIMIT 25',
        group === null ? [literal] : [literal, group],
      );
      return verified(pg, rows, group);
    },
  };
  const qdrant = {
    name: 'qdrant',
    async search({ vector, group }) {
      const { result } = await request(collection + '/points/query', 'POST', {
        query: [...vector],
        limit: 25,
        params: { hnsw_ef: 128 },
        with_payload: ['revision'],
        ...(group !== null && {
          filter: { must: [{ key: 'grp', match: { value: group } }] },
        }),
      });
      return verified(
        pg,
        result.points.map((p) => ({ id: p.id, revision: p.payload.revision })),
        group,
      );
    },
  };
  return {
    engines: [current, pgvector, qdrant],
    async load(rows) {
      const ids = rows.map((r) => r.id),
        groups = rows.map((r) => r.group),
        vectors = rows.map((r) => [...r.vector]);
      const pgStart = performance.now();
      await pg.query(
        'WITH added AS (INSERT INTO vectors (id,grp,v) SELECT id,grp,x::vector FROM unnest($1::int[],$2::int[],$3::text[]) AS t(id,grp,x) RETURNING id,grp) INSERT INTO access_rows(id,grp) SELECT id,grp FROM added',
        [ids, groups, vectors.map((v) => JSON.stringify(v))],
      );
      const qStart = performance.now();
      await request(collection + '/points?wait=true', 'PUT', {
        batch: {
          ids,
          vectors,
          payloads: groups.map((grp) => ({ grp, revision: 1 })),
        },
      });
      return { pgMs: qStart - pgStart, qMs: performance.now() - qStart };
    },
    async pause() {
      await pg.query('DROP INDEX IF EXISTS ann');
      await request(collection, 'PATCH', {
        optimizers_config: { indexing_threshold: 0 },
      });
    },
    async index(n) {
      await pg.query('ANALYZE vectors; ANALYZE access_rows');
      const state = async () => (await request(collection)).result;
      let pgBuildMs = 0,
        qBuildMs = 0;
      if (n >= 10000) {
        const qStart = performance.now();
        await request(collection, 'PATCH', {
          optimizers_config: { indexing_threshold: 10000 },
        });
        let lastProgress = qStart,
          previous = -1;
        for (;;) {
          const info = await state();
          if (info.status === 'green' && info.indexed_vectors_count >= n * 0.9)
            break;
          if (info.status === 'red') throw new Error('Qdrant optimizer failed');
          if (info.indexed_vectors_count > previous) {
            previous = info.indexed_vectors_count;
            lastProgress = performance.now();
            console.error('Qdrant indexed', previous, 'of', n);
          }
          if (performance.now() - lastProgress > 100000)
            throw new Error('Qdrant indexing stalled');
          await sleep(1500);
        }
        qBuildMs = performance.now() - qStart;
        const pgStart = performance.now();
        await pg.query(
          'CREATE INDEX ann ON vectors USING hnsw (v vector_ip_ops) WITH (m=16,ef_construction=64)',
        );
        pgBuildMs = performance.now() - pgStart;
      }
      const info = await state();
      const {
        rows: [counts],
      } = await pg.query(
        "SELECT count(*)::int AS n,pg_total_relation_size('vectors')::int AS bytes FROM vectors",
      );
      if (n !== counts.n || n !== info.points_count)
        throw new Error('Unexpected indexed corpus size');
      const plans = [];
      for (const group of [null, 0]) {
        const vec = JSON.stringify([...data.queries[0].vector]);
        const plan = await pg.query(
          'EXPLAIN (FORMAT JSON) SELECT id,revision FROM vectors WHERE TRUE' +
            scope(group) +
            ' ORDER BY v <#> $1::vector LIMIT 25',
          group === null ? [vec] : [vec, group],
        );
        plans.push(
          JSON.stringify(plan.rows).includes('"Index Name":"ann"')
            ? 'hnsw'
            : 'scan',
        );
      }
      return {
        pgBuildMs: Math.round(pgBuildMs),
        qBuildMs: Math.round(qBuildMs),
        pgBytes: counts.bytes,
        pgPlans: plans,
        qIndexed: info.indexed_vectors_count,
      };
    },
  };
}
