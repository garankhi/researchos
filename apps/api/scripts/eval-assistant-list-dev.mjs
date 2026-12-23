// Local only. No model calls, file contents, identifiers or titles in reports.
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { PrismaService } from '@researchos/database';
import { AssistantList } from '../dist/modules/assistant/assistant-list.js';
import { AssistantPdf } from '../dist/modules/assistant/assistant-pdf.js';
import { readOnlyTarget } from './eval-assistant-dev.mjs';

// Include project members as well as readers with fewer privileges.
async function readers(db) {
  return db.$queryRaw`
    (SELECT u.id FROM users u LEFT JOIN project_members pm ON pm.user_id = u.id
     WHERE u.is_active GROUP BY u.id ORDER BY count(pm.project_id) DESC, u.id LIMIT 2)
    UNION
    (SELECT u.id FROM users u WHERE u.is_active
     AND NOT EXISTS (SELECT FROM project_members pm WHERE pm.user_id = u.id)
     ORDER BY u.id LIMIT 1)
    UNION
    (SELECT u.id FROM users u JOIN group_members gm ON gm.user_id=u.id
     JOIN research_projects p ON p.group_id=gm.group_id
     WHERE u.is_active AND gm.archived_at IS NULL AND p.archived_at IS NULL
       AND p.status <> 'CANCELLED' AND is_group_member(u.id,p.group_id)
     ORDER BY u.id LIMIT 1)
    UNION
    (SELECT u.id FROM users u JOIN research_outputs o ON o.owner_id=u.id
     WHERE u.is_active AND o.sharing_status='SHARED' AND o.audience <> 'FPTU_COMMUNITY'
     ORDER BY u.id LIMIT 1)`;
}

// Use the underlying releases and membership tables, independently of search_index.
async function reference(db, actor, entity) {
  if (entity === 'projects')
    return db.$queryRaw`
      SELECT p.id, p.status::text AS status, date_part('year', timezone('UTC',p.created_at))::int AS year
      FROM research_projects p
      WHERE p.status <> 'CANCELLED' AND p.archived_at IS NULL
        AND (p.id IN (SELECT project_id FROM project_members WHERE user_id=${actor}::uuid)
             OR is_group_member(${actor}::uuid,p.group_id))
      ORDER BY p.created_at DESC, p.id`;
  return db.$queryRaw`
    SELECT o.id, r.id AS revision, 'OUTPUT'::text AS kind, r.publication_year AS year
    FROM output_revisions r JOIN research_outputs o ON o.current_release_id=r.id AND o.id=r.output_id
    WHERE o.sharing_status='SHARED' AND r.released_at IS NOT NULL
      AND r.output_type='ARTICLE' AND r.publication_status='PUBLISHED'
      AND can_view_output(${actor}::uuid,o.id)
    ORDER BY r.publication_year DESC NULLS LAST, r.released_at DESC, o.id`;
}

async function evaluate(db) {
  const list = new AssistantList(db);
  const pdf = new AssistantPdf(db);
  const times = [];
  const actors = await readers(db);
  const [inventory] = await db.$queryRaw`
    SELECT count(*)::int AS total, count(*) FILTER (WHERE archived_at IS NULL AND status <> 'CANCELLED')::int AS active FROM research_projects`;
  const checks = {};
  const coverage = { papers: 0, projects: 0, readablePdfs: 0, secondPages: 0 };
  function check(name, passed) {
    const item = (checks[name] ??= { total: 0, passed: 0 });
    item.total++;
    if (passed) item.passed++;
  }
  for (const entity of ['papers', 'projects']) {
    const plan = {
      entity,
      order: 'random',
      seed: randomUUID(),
      offset: 0,
      limit: 5,
      keyword: null,
      fromYear: null,
      toYear: null,
      status: null,
      hasPdf: null,
    };
    check('unknownReader', !(await list.sources(randomUUID(), plan)).length);
    for (const { id: actor } of actors) {
      const expected = await reference(db, actor, entity);
      coverage[entity] += expected.length;
      async function run(name, changes, matches = expected) {
        const query = { ...plan, ...changes };
        const start = performance.now();
        const rows = await list.sources(actor, query);
        times.push(performance.now() - start);
        const allowed = new Map(matches.map((s) => [s.id, s]));
        check(
          'authorized',
          rows.every((s) => {
            const ref = allowed.get(s.id);
            return (
              ref &&
              s.revision === ref.revision &&
              (s.year ?? null) === ref.year
            );
          }),
        );
        const page = matches.slice(query.offset, query.offset + query.limit);
        check(
          name,
          rows.length === page.length &&
            new Set(rows.map((s) => s.id)).size === rows.length &&
            (query.order === 'random' ||
              rows.every((s, i) => s.id === page[i].id)),
        );
        return rows.map((s) => s.id);
      }
      const first = await run('randomFive', {});
      const replay = await run('randomFive', {});
      check('stable', first.join() === replay.join());
      const next = await run('next', { offset: plan.limit });
      if (next.length) coverage.secondPages++;
      check('disjoint', !next.some((id) => first.includes(id)));
      await run('newest', { order: 'newest' });
      const year = expected.find((s) => s.year !== null)?.year;
      if (year !== undefined)
        await run(
          'year',
          { order: 'newest', fromYear: year, toYear: year },
          expected.filter((s) => s.year === year),
        );
      if (entity === 'projects') {
        for (const status of new Set(expected.map((s) => s.status)))
          await run(
            'status',
            { order: 'newest', status },
            expected.filter((s) => s.status === status),
          );
      } else {
        const available = await pdf.available(actor, expected);
        coverage.readablePdfs += available.size;
        for (const hasPdf of [true, false])
          await run(
            'pdf',
            { order: 'newest', hasPdf },
            expected.filter((s) => available.has(s.id) === hasPdf),
          );
      }
    }
  }
  times.sort((a, b) => a - b);
  const percentile = (p) =>
    times.length
      ? Number(times[Math.ceil(times.length * p) - 1].toFixed(2))
      : null;
  const status = Object.values(checks).some((c) => c.total !== c.passed)
    ? 'failed'
    : Object.values(coverage).every(Boolean)
      ? 'passed'
      : 'incomplete';
  return {
    status,
    readers: actors.length,
    projectsInventory: inventory,
    coverage,
    checks,
    latency: {
      calls: times.length,
      p50Ms: percentile(0.5),
      p95Ms: percentile(0.95),
    },
  };
}

async function main() {
  if (process.argv.length !== 3 || process.argv[2] !== '--dev-local')
    throw Error('opt-in');
  process.env.DATABASE_URL = readOnlyTarget(process.env.DATABASE_URL);
  Logger.overrideLogger(false);
  const db = new PrismaService();
  try {
    const [session] = await db.$queryRaw`
      SELECT current_database() AS db, current_setting('transaction_read_only') AS ro`;
    if (session?.db !== 'researchos' || session.ro !== 'on')
      throw Error('session');
    const report = await evaluate(db);
    console.log(JSON.stringify(report, null, 2));
    if (report.status !== 'passed') process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}

main().catch(() => {
  console.error(
    'Local list evaluation unavailable. Check --dev-local, API build and read-only database.',
  );
  process.exitCode = 1;
});
