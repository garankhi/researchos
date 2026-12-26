// Dev only. No gateway, PDF contents or identity-bearing output.
import 'reflect-metadata';
import { AssistantList } from '../dist/modules/assistant/assistant-list.js';
import { Logger } from '@nestjs/common';
import { PrismaService } from '@researchos/database';
import { AssistantAnalytics } from '../dist/modules/assistant/assistant-analytics.js';
import { limits } from '../dist/modules/assistant/assistant-limits.js';
import { AssistantSearch } from '../dist/modules/assistant/assistant-search.js';
import { DiscoveryService } from '../dist/modules/discovery/discovery.service.js';
import { OutputsService } from '../dist/modules/outputs/outputs.service.js';
import { RecordsService } from '../dist/modules/records/records.service.js';

export function readOnlyTarget(raw) {
  const url = new URL(raw);
  if (
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.pathname !== '/researchos'
  )
    throw Error('target');
  url.search = '';
  url.hash = '';
  url.searchParams.set(
    'options',
    '-c default_transaction_read_only=on -c statement_timeout=5000',
  );
  return url.href;
}

// Sample from releases, not the search index under test. Include owners of
// restricted works even if the first active accounts all see the same items.
async function sample(db) {
  return db.$queryRaw`
    WITH readers AS (
      (SELECT id FROM users WHERE is_active ORDER BY id LIMIT 30)
      UNION
      (SELECT DISTINCT u.id FROM users u JOIN research_outputs o ON o.owner_id=u.id
       WHERE u.is_active AND o.sharing_status='SHARED' AND o.audience <> 'FPTU_COMMUNITY'
       ORDER BY u.id LIMIT 12)
    ), candidates AS (
      SELECT o.id, r.title, row_number() OVER (PARTITION BY o.audience ORDER BY o.id) AS n
      FROM research_outputs o
      JOIN output_revisions r ON r.output_id=o.id AND r.id=o.current_release_id
      WHERE o.sharing_status='SHARED' AND r.released_at IS NOT NULL
        AND char_length(trim(r.title)) BETWEEN 2 AND 200
    ), access AS MATERIALIZED (
      SELECT c.id, c.title, u.id AS actor, can_view_output(u.id,c.id) AS allowed
      FROM candidates c CROSS JOIN readers u WHERE c.n <= 30
    )
    SELECT id, title,
      array_agg(actor ORDER BY actor) FILTER (WHERE allowed) AS readers,
      coalesce(array_agg(actor ORDER BY actor) FILTER (WHERE NOT allowed), ARRAY[]::uuid[]) AS others
    FROM access GROUP BY id,title HAVING bool_or(allowed) ORDER BY id`;
}

async function referenceCounts(db, actor) {
  return db.$queryRaw`
    SELECT r.publication_year AS year, count(*)::int AS outputs,
      (count(*) FILTER (WHERE r.output_type='ARTICLE' AND r.publication_status='PUBLISHED'))::int AS papers
    FROM research_outputs o
    JOIN output_revisions r ON r.output_id=o.id AND r.id=o.current_release_id
    WHERE o.sharing_status='SHARED' AND r.released_at IS NOT NULL AND can_view_output(${actor}::uuid,o.id)
    GROUP BY r.publication_year ORDER BY r.publication_year DESC NULLS LAST`;
}

export function expectedCounts(counts, metric, groupBy) {
  // Totals include undated works. Year buckets exclude them, and only the
  // displayed rows (not the group count or total) are limited.
  const groups = counts.filter(
    (row) => row[metric] > 0 && (groupBy === 'none' || row.year !== null),
  );
  const total = groups.reduce((sum, row) => sum + row[metric], 0);
  const buckets = groupBy === 'year' ? groups : [];
  return {
    total,
    groupCount: buckets.length,
    rows: buckets
      .slice(0, limits.analyticsRows)
      .map((row) => ({ label: String(row.year), count: row[metric] })),
  };
}

function timing(times) {
  if (!times.length) return null;
  times.sort((a, b) => a - b);
  const percentile = (p) =>
    Number(times[Math.ceil(times.length * p) - 1].toFixed(2));
  return {
    calls: times.length,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
  };
}

function retrieval(ranks) {
  const k = limits.searchResults;
  const hits = ranks.filter((r) => r > 0 && r <= k);
  return {
    queries: ranks.length,
    k,
    hitAt1: ranks.filter((r) => r === 1).length,
    hitAtK: hits.length,
    mrrAtK: ranks.length
      ? Number(
          (hits.reduce((sum, r) => sum + 1 / r, 0) / ranks.length).toFixed(4),
        )
      : null,
  };
}

function permissionPairs(works) {
  const selected = new Map();
  // Prefer different works first, then exhaust distinct permission pairs even
  // if a small dev corpus contains only one restricted release.
  for (const distinctWorks of [true, false]) {
    nextWork: for (const work of works) {
      for (const reader of work.readers)
        for (const denied of work.others) {
          const key = reader + '/' + denied;
          if (selected.has(key)) continue;
          selected.set(key, { work, reader, denied });
          if (selected.size === 6) return [...selected.values()];
          if (distinctWorks) continue nextWork;
        }
    }
  }
  return [...selected.values()];
}

export async function evaluate(works, search, analytics, reference) {
  const searchTimes = [],
    fragmentTimes = [],
    analyticsTimes = [];
  async function lookup(work, actor, fragment) {
    const start = performance.now();
    const rows = await search.sources(actor, {
      scope: 'research',
      q: fragment ?? work.title.trim().replace(/\s+/gu, ' '),
    });
    (fragment ? fragmentTimes : searchTimes).push(performance.now() - start);
    return (
      rows.findIndex((row) => row.kind === 'OUTPUT' && row.id === work.id) + 1
    );
  }
  const ranks = [],
    partialRanks = [];
  const punctuation = { changed: 0, recovered: 0, lost: 0 };
  const actors = new Set();
  const pairs = permissionPairs(works);
  let passed = 0,
    leaks = 0,
    missingPositive = 0;
  for (const { work, reader, denied } of pairs) {
    actors.add(reader);
    actors.add(denied);
    const allowedRank = await lookup(work, reader);
    const deniedRank = await lookup(work, denied);
    if (!allowedRank) missingPositive++;
    if (deniedRank) leaks++;
    else if (allowedRank) passed++;
  }
  // A single known target per exact-title probe. Other related matches are
  // not labelled, so this is not an estimate of corpus-wide precision.
  for (const [index, work] of works.slice(0, 30).entries()) {
    const actor = work.readers[index % work.readers.length];
    actors.add(actor);
    ranks.push(await lookup(work, actor));
    const words = [...work.title.matchAll(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu)];
    if (words.length >= 5) {
      // Choose the middle trigram before any results are inspected. A common
      // phrase can have many valid matches, so this is descriptive only.
      const start = Math.floor((words.length - 3) / 2);
      const fragment = words
        .slice(start, start + 3)
        .map((m) => m[0])
        .join(' ');
      const rank = await lookup(work, actor, fragment);
      partialRanks.push(rank);
      // Pair identical words and permissions while preserving separators.
      const last = words[start + 2];
      const original = work.title
        .slice(words[start].index, last.index + last[0].length)
        .replace(/\s+/gu, ' ');
      if (original !== fragment) {
        punctuation.changed++;
        const paired = await lookup(work, actor, original);
        if (!rank && paired) punctuation.recovered++;
        if (rank && !paired) punctuation.lost++;
      }
    }
  }
  const readers = [
    ...new Set([...actors, ...works.flatMap((w) => w.readers)]),
  ].slice(0, 5);
  const checks = { readers: readers.length, total: 0, passed: 0, nonEmpty: 0 };
  for (const actor of readers) {
    const counts = await reference(actor);
    for (const metric of ['outputs', 'papers'])
      for (const groupBy of ['none', 'year']) {
        const target = expectedCounts(counts, metric, groupBy);
        const start = performance.now();
        const result = await analytics.run(actor, {
          metric,
          groupBy,
          keyword: null,
          groupName: null,
          authorName: null,
          fromYear: null,
          toYear: null,
          minimum: 1,
          limit: limits.analyticsRows,
          activeProject: false,
        });
        analyticsTimes.push(performance.now() - start);
        checks.total++;
        if (target.total) checks.nonEmpty++;
        if (
          result.total === target.total &&
          result.groupCount === target.groupCount &&
          result.rows.length === target.rows.length &&
          result.rows.every(
            ({ label, count }, i) =>
              label === target.rows[i].label && count === target.rows[i].count,
          )
        )
          checks.passed++;
      }
  }
  const titles = retrieval(ranks);
  const failed =
    checks.total !== checks.passed ||
    passed !== pairs.length ||
    titles.hitAtK !== titles.queries;
  return {
    status: !ranks.length
      ? 'no-visible-releases'
      : failed
        ? 'failed'
        : !pairs.length
          ? 'incomplete-no-differential-pair'
          : 'passed',
    titles,
    fragments: retrieval(partialRanks),
    punctuation,
    permissions: {
      pairs: pairs.length,
      works: new Set(pairs.map((p) => p.work.id)).size,
      passed,
      leaks,
      missingPositive,
    },
    analytics: checks,
    latency: {
      search: timing(searchTimes),
      fragments: timing(fragmentTimes),
      analytics: timing(analyticsTimes),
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
    const [session] =
      await db.$queryRaw`SELECT current_database() AS db,current_setting('transaction_read_only') AS ro`;
    if (session?.db !== 'researchos' || session.ro !== 'on')
      throw Error('session');
    const records = new RecordsService(db);
    const search = new AssistantSearch(
      new DiscoveryService(db),
      records,
      new OutputsService(db, undefined, undefined, records),
      new AssistantList(db),
    );
    const report = await evaluate(
      await sample(db),
      search,
      new AssistantAnalytics(db),
      (actor) => referenceCounts(db, actor),
    );
    console.log(JSON.stringify(report, null, 2));
    if (report.status !== 'passed') process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}

if (import.meta.main)
  main().catch(() => {
    console.error(
      'Local evaluation unavailable. Check --dev-local, API build and read-only development database.',
    );
    process.exitCode = 1;
  });
