// Run after building api. Never load credential files or send database rows to a model.
import 'reflect-metadata';
import { AssistantList } from '../dist/modules/assistant/assistant-list.js';
import { parseArgs } from 'node:util';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@researchos/database';
import { AssistantPlanning } from '../dist/modules/assistant/assistant-planning.js';
import { estimateCostUsd } from '../dist/modules/assistant/assistant-cost.js';
import {
  AssistantProvider,
  GatewayFailure,
} from '../dist/modules/assistant/assistant-provider.js';
import {
  AssistantSearch,
  literalSearch,
  parsePlan,
} from '../dist/modules/assistant/assistant-search.js';
import { limits } from '../dist/modules/assistant/assistant-limits.js';
import { DiscoveryService } from '../dist/modules/discovery/discovery.service.js';
import { RecordsService } from '../dist/modules/records/records.service.js';
import { OutputsService } from '../dist/modules/outputs/outputs.service.js';
import { cases, review } from './assistant-eval-cases.mjs';

const { values } = parseArgs({
  options: {
    db: { type: 'boolean' },
    gateway: { type: 'boolean' },
    'continue-invalid': { type: 'boolean' },
    group: { type: 'string' },
    limit: { type: 'string' },
    review: { type: 'boolean' },
  },
});
if ([values.db, values.gateway, values.review].filter(Boolean).length > 1)
  throw Error('Choose one mode');
if (values['continue-invalid'] && (!values.gateway || !values.limit))
  throw Error('Use --continue-invalid with --gateway and an explicit --limit');
if (values.review) {
  console.table(
    review.map(([prompt, expectation]) => ({ prompt, expectation })),
  );
  process.exit(0);
}
const mode = values.gateway ? 'gateway' : values.db ? 'db' : 'offline';
const selected = cases.filter(
  (c) =>
    (values.gateway || c.type === 'direct') &&
    (!values.group || c.type === values.group),
);
const limit = Number(values.limit ?? selected.length);
if (!Number.isInteger(limit) || limit < 1 || limit > selected.length)
  throw Error('Invalid case limit');
const report = {
  mode,
  attempted: 0,
  passed: 0,
  failed: [],
  groups: {},
  manual: review.length,
};
const elapsed = [];
const normalize = (s) =>
  s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

function history(c) {
  return [
    ...(c.type === 'reuse'
      ? [
          { role: 'user', content: 'Find papers about AI' },
          {
            role: 'assistant',
            content: JSON.stringify({ scope: 'research', q: 'AI' }),
          },
        ]
      : []),
    { role: 'user', content: c.prompt },
  ];
}

async function connect() {
  if (!process.env.DATABASE_URL) throw Error('missing-url');
  const url = new URL(process.env.DATABASE_URL);
  if (
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.pathname !== '/researchos' ||
    !['postgresql:', 'postgres:'].includes(url.protocol)
  )
    throw Error('unexpected-target');
  // Apply read-only mode to every pooled connection, not only the first query.
  url.search = '';
  url.searchParams.set(
    'options',
    '-c default_transaction_read_only=on -c statement_timeout=5000',
  );
  process.env.DATABASE_URL = url.href;
  const db = new PrismaService();
  try {
    const [session] =
      await db.$queryRaw`SELECT current_database() AS db, current_setting('transaction_read_only') AS ro`;
    if (session.db !== 'researchos' || session.ro !== 'on')
      throw Error('unexpected-session');
    const [actor] =
      await db.$queryRaw`SELECT s.entity_id AS id FROM search_index s JOIN users u ON u.id=s.entity_id
      WHERE s.entity_type='RESEARCHER' AND u.is_active ORDER BY s.entity_id LIMIT 1`;
    if (!actor) throw Error('missing-reader');
    const discovery = new DiscoveryService(db);
    const records = new RecordsService(db);
    const search = new AssistantSearch(
      discovery,
      records,
      new OutputsService(db, undefined, undefined, records),
      new AssistantList(db),
    );
    return { db, actor, discovery, records, search };
  } catch (error) {
    await db.$disconnect();
    throw error;
  }
}

async function permissions({ db, search }) {
  // Select a real differential pair without exposing identities or titles.
  const [pair] =
    await db.$queryRaw`WITH readers AS (SELECT id FROM users WHERE is_active ORDER BY id LIMIT 30),
    visible AS MATERIALIZED (SELECT r.id AS reader,s.entity_id,s.title FROM readers r
      CROSS JOIN LATERAL visible_search_index(r.id) s WHERE s.entity_type='OUTPUT')
    SELECT v.reader, r.id AS other, v.entity_id, v.title FROM visible v CROSS JOIN readers r
    WHERE char_length(v.title) BETWEEN 2 AND 180 AND NOT EXISTS (
      SELECT 1 FROM visible x WHERE x.reader=r.id AND x.entity_id=v.entity_id)
    ORDER BY v.entity_id,v.reader,r.id LIMIT 1`;
  if (!pair) return 'skipped-no-differential-pair';
  const contains = async (actor) =>
    (await search.sources(actor, { scope: 'research', q: pair.title })).some(
      (r) => r.id === pair.entity_id,
    );
  const allowed = await contains(pair.reader);
  const denied = await contains(pair.other);
  return allowed && !denied ? 'pass' : 'fail';
}

async function compare(ctx, plan, empty) {
  const { actor, search, discovery, records } = ctx;
  const rows = await search.sources(actor.id, plan);
  if (rows.length) report.nonEmpty++;
  if (empty && rows.length) return false;
  const tabs =
    plan.scope === 'all'
      ? ['research', 'people', 'group', 'opportunity', 'project', 'record']
      : [plan.scope];
  const limit =
    plan.scope === 'all' ? limits.searchPerScope : limits.searchResults;
  const expected = [];
  for (const tab of tabs) {
    if (tab === 'record') {
      const page = await records.findAll(actor.id, {
        search: plan.q,
        page: 1,
        limit,
      });
      expected.push(...page.items.map((r) => 'RESEARCH_RECORD/' + r.id));
    } else {
      const page = await discovery.search(actor.id, {
        q: plan.q,
        tab,
        page: 1,
        limit,
      });
      expected.push(...page.items.map((r) => r.entityType + '/' + r.entityId));
    }
  }
  return (
    rows.length === expected.length &&
    rows.every((r, i) => expected[i] === r.kind + '/' + r.id)
  );
}

function matchesIntent(c, result) {
  if (c.unsupported) return result.unsupported === true;
  if (c.analytics)
    return (
      !!result.analytics &&
      Object.entries(c.analytics).every(
        ([key, expected]) => result.analytics[key] === expected,
      )
    );
  return (
    result.plan?.scope === c.scope &&
    c.terms.every((term) => normalize(result.plan.q).includes(normalize(term)))
  );
}

async function main() {
  let gateway, ctx;
  if (values.gateway) {
    const provider = new AssistantProvider(new ConfigService());
    if (provider.mode !== 'gateway') throw Error('missing-gateway');
    gateway = provider.resolve();
    report.model = gateway.name;
    if (!gateway.route) throw Error('rebuild-api');
    report.tokens = { input: 0, output: 0, unknown: 0 };
  }
  if (values.db) {
    ctx = await connect();
    report.nonEmpty = 0;
  }
  try {
    if (ctx) report.permissionPair = await permissions(ctx);
    for (const c of selected.slice(0, limit)) {
      const start = performance.now();
      report.attempted++;
      const group = (report.groups[c.type] ??= { passed: 0, total: 0 });
      group.total++;
      let ok = false;
      try {
        const result = gateway
          ? await new AssistantPlanning()
              .wrap('benchmark', String(c.id), gateway)
              .route(history(c), AbortSignal.timeout(limits.routeMs), false)
          : // Exercise literal lookup offline. DB equivalence uses the fixture
            // scope directly, so it can never silently depend on model quality.
            {
              plan: ctx ? { scope: c.scope, q: c.q } : literalSearch(c.prompt),
            };
        if (gateway) {
          report.tokens.input += result.inputTokens ?? 0;
          report.tokens.output += result.outputTokens ?? 0;
          if (result.inputTokens == null || result.outputTokens == null)
            report.tokens.unknown++;
        }
        if (mode === 'offline')
          ok = result.plan?.scope === 'all' && result.plan.q === c.prompt;
        else if (c.type === 'intent' || c.type === 'transfer')
          ok = matchesIntent(c, result);
        else if (c.type === 'chat')
          ok =
            !result.reuse &&
            !result.plan &&
            !result.analytics &&
            !result.unsupported;
        else if (c.type === 'reuse') ok = result.reuse === true;
        else {
          const plan = parsePlan(JSON.stringify(result.plan));
          ok =
            !!plan &&
            plan.scope === c.scope &&
            normalize(plan.q) === normalize(c.q);
          if (ok && ctx) ok = await compare(ctx, plan, c.empty);
        }
      } catch (error) {
        // Never retry a case or continue past a quota or transport error.
        if (gateway) report.tokens.unknown++;
        if (
          !values['continue-invalid'] ||
          !(error instanceof GatewayFailure) ||
          error.reason !== 'invalid'
        )
          report.abortedAt = c.id;
      }
      elapsed.push(performance.now() - start);
      if (ok) {
        report.passed++;
        group.passed++;
      } else report.failed.push(c.id);
      if (report.abortedAt) break;
    }
  } finally {
    await ctx?.db.$disconnect();
  }
  if (gateway && !report.tokens.unknown) {
    report.estimatedUsd = estimateCostUsd(
      gateway.name,
      report.tokens.input,
      report.tokens.output,
      process.env.ASSISTANT_RATES_USD_PER_MILLION,
    );
  }
  elapsed.sort((a, b) => a - b);
  const pct = (p) =>
    Number(elapsed[Math.ceil(p * elapsed.length) - 1].toFixed(3));
  report.ms = { p50: pct(0.5), p95: pct(0.95) };
  console.log(JSON.stringify(report, null, 2));
  if (report.failed.length || report.permissionPair === 'fail')
    process.exitCode = 1;
}

main().catch((error) => {
  const known = [
    'missing-url',
    'unexpected-target',
    'unexpected-session',
    'missing-reader',
    'missing-gateway',
    'rebuild-api',
  ];
  console.error(
    'Evaluation failed',
    known.includes(error.message)
      ? error.message
      : 'check build, connection and permissions',
  );
  process.exitCode = 1;
});
