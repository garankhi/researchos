import { limits } from './assistant-limits.js';
import { publishedOpportunities } from './assistant-opportunities.js';
import { Injectable } from '@nestjs/common';
import { Prisma, PrismaService } from '@researchos/database';
import { normalizeArticleDoi } from '@researchos/publication-metadata';
import type { AnalyticsPlan, AnalyticsResult } from './analytics-plan.js';

const sql = Prisma.sql;
const kinds = {
  outputs: 'OUTPUT',
  papers: 'OUTPUT',
  projects: 'PROJECT',
  groups: 'GROUP',
  people: 'RESEARCHER',
  opportunities: 'OPPORTUNITY',
  records: 'RESEARCH_RECORD',
} as const;

// RecordsService.visibleTo is stricter for community records than
// visible_search_index, and also handles records filed under a project.
export function visibleRecords(actor: string) {
  return sql`
    SELECT r.id, r.title, r.claim AS body, r.created_at AS stamp
    FROM research_records r
    JOIN users u ON u.id = ${actor}::uuid AND u.is_active
    WHERE r.owner_id = u.id
      OR (r.visibility = 'FPTU_COMMUNITY' AND is_researcher(u.id))
      OR (r.visibility = 'RESEARCH_GROUP' AND (
        EXISTS (SELECT 1 FROM group_members gm
                WHERE gm.group_id = r.group_id AND gm.user_id = u.id AND gm.archived_at IS NULL)
        OR EXISTS (SELECT 1 FROM project_members pm
                   WHERE pm.project_id = r.project_id AND pm.user_id = u.id)
        OR EXISTS (SELECT 1 FROM research_projects p JOIN group_members gm ON gm.group_id = p.group_id
                   WHERE p.id = r.project_id AND gm.user_id = u.id AND gm.archived_at IS NULL)
      ))
  `;
}

function entities(actor: string, p: AnalyticsPlan) {
  switch (p.metric) {
    case 'records':
      return visibleRecords(actor);
    case 'papers':
    case 'outputs':
      return sql`
        SELECT o.id, r.id AS revision, r.title, r.abstract AS body, r.publication_year AS year,
               r.venue, r.publisher,
               r.output_type AS work_type, o.scope_group_id AS group_id
               ${p.keyword === null ? Prisma.empty : sql`, v.authors, lab.name AS "outputGroup", o.doi`}
        FROM visible v
        JOIN research_outputs o ON o.id = v.entity_id
        JOIN output_revisions r ON r.id = o.current_release_id AND r.output_id = o.id
        ${p.keyword === null ? Prisma.empty : paperLab(actor)}
        WHERE v.entity_type = 'OUTPUT' AND v.revision_id = r.id
          AND r.released_at IS NOT NULL AND can_view_output(${actor}::uuid, o.id)
          ${p.metric === 'papers' ? sql`AND r.output_type = 'ARTICLE' AND r.publication_status = 'PUBLISHED'` : Prisma.empty}
          ${p.fromYear === null ? Prisma.empty : sql`AND r.publication_year >= ${p.fromYear}`}
          ${p.toYear === null ? Prisma.empty : sql`AND r.publication_year <= ${p.toYear}`}
      `;
    case 'opportunities':
      return sql`SELECT id, title, body, creator_name FROM (${publishedOpportunities(actor)}) postings`;
    case 'projects':
      return sql`SELECT id, title, body, group_id FROM projects`;
    default:
      return sql`SELECT entity_id AS id, title, body FROM visible
                 WHERE entity_type = ${kinds[p.metric]}::search_entity_type`;
  }
}

// Lists and counts must agree on what a keyword matches.
// “Dust” must not match “Industrial”, so a keyword starts where a word starts.
// Some scripts have no spaces between words. Look anywhere in the text there.
export function hasKeyword(field: Prisma.Sql, keyword: string) {
  if (!/^[\p{Script=Latin}\p{N}]/u.test(keyword))
    return sql`strpos(lower(${field}), lower(${keyword})) > 0`;
  const literal = keyword.replace(/[^\p{L}\p{M}\p{N}\s]/gu, '\\$&');
  // Any other script before the keyword, as in “深層学習BERT”, is a boundary too.
  const start = '(^|[^0-9a-zß-ɏḁ-ỿ])' + literal;
  // “PhoBERT” holds the word “BERT”, so split names at a capital as well.
  const words = sql`regexp_replace(${field}, '([[:lower:]])([[:upper:]])', '\\1 \\2', 'g')`;
  return sql`(lower(${field}) ~ lower(${start}) OR lower(${words}) ~ lower(${start}))`;
}

export const taggedTopic = (revision: Prisma.Sql, keyword: string) => sql`
  EXISTS (SELECT FROM output_topics ot
          JOIN research_topics t ON t.id = ot.topic_id
          WHERE ot.revision_id = ${revision}
            AND (${hasKeyword(sql`t.name`, keyword)}
                 OR ${hasKeyword(sql`t.name_vi`, keyword)}))`;

// The lab shown with a paper, if this user may see it.
export const paperLab = (actor: string) => sql`
  LEFT JOIN research_groups lab ON lab.id = coalesce(o.access_group_id, o.scope_group_id)
    AND ((lab.is_active AND lab.archived_at IS NULL)
         OR EXISTS (SELECT FROM group_members gm WHERE gm.group_id = lab.id
                    AND gm.user_id = ${actor}::uuid AND gm.archived_at IS NULL))`;

/** Whether a paper has the keyword, with the same fields for lists and counts. */
export function paperKeyword(row: Prisma.Sql, keyword: string) {
  // An identifier selects its own release, not papers citing it in the abstract.
  const doi = normalizeArticleDoi(keyword);
  if (doi) return sql`AND ${row}.doi = ${doi}`;
  const text = keyword.trim();
  // “Which DOI ends in .2025?” needs a part of an identifier.
  // A bare “4.0” is a version, not an identifier.
  const partOfDoi = /^(?:[./]|10\.\d{4})\S*\d/u.test(text);
  const fields = [
    sql`title`,
    sql`body`,
    sql`venue`,
    sql`publisher`,
    sql`authors`,
    sql`"outputGroup"`,
  ].map((field) => hasKeyword(sql`${row}.${field}`, keyword));
  return sql`AND (${Prisma.join(fields, ' OR ')}
    ${partOfDoi ? sql`OR strpos(lower(${row}.doi), lower(${text})) > 0` : Prisma.empty}
    OR ${row}.year::text = ${keyword}
    OR ${taggedTopic(sql`${row}.revision`, keyword)})`;
}

function dimension(p: AnalyticsPlan) {
  switch (p.groupBy) {
    case 'author':
    case 'researcher':
      return sql`person.entity_id AS ref, person.title AS label, 'RESEARCHER'::text AS kind`;
    case 'group':
      return sql`g.entity_id AS ref, g.title AS label, 'GROUP'::text AS kind`;
    case 'year':
      return sql`NULL::uuid AS ref, e.year::text AS label, NULL::text AS kind`;
    case 'type':
      return sql`NULL::uuid AS ref, e.work_type AS label, NULL::text AS kind`;
    case 'none':
      return sql`NULL::uuid AS ref, ''::text AS label, NULL::text AS kind`;
  }
}

function relations(p: AnalyticsPlan) {
  const author = p.groupBy === 'author' || p.authorName !== null;
  const group = p.groupBy === 'group' || p.groupName !== null;
  // The group feed uses scope ownership or an accepted link, never an
  // affiliation banner. UNION also collapses a work posted in both ways.
  const links =
    p.metric === 'projects'
      ? sql`SELECT e.group_id`
      : sql`
    SELECT e.group_id UNION
    SELECT l.group_id FROM group_output_links l
    WHERE l.output_id = e.id AND l.status = 'ACCEPTED'`;
  return sql`
    ${author ? sql`JOIN output_authors a ON a.output_id = e.id` : Prisma.empty}
    ${p.groupBy === 'researcher' ? sql`JOIN project_members a ON a.project_id = e.id` : Prisma.empty}
    ${
      author || p.groupBy === 'researcher'
        ? sql`
      JOIN visible person ON person.entity_type = 'RESEARCHER' AND person.entity_id = a.user_id
      ${p.authorName === null ? Prisma.empty : sql`AND lower(${p.authorName}) IN (lower(person.title), lower(person.full_name))`}
    `
        : Prisma.empty
    }
    ${
      group
        ? sql`
      JOIN LATERAL (${links}) owned ON true
      JOIN visible g ON g.entity_type = 'GROUP' AND g.entity_id = owned.group_id
      ${p.groupName === null ? Prisma.empty : sql`AND lower(g.title) = lower(${p.groupName})`}
    `
        : Prisma.empty
    }
    WHERE true
    ${p.groupBy === 'year' ? sql`AND e.year IS NOT NULL` : Prisma.empty}
    ${
      p.keyword === null
        ? Prisma.empty
        : kinds[p.metric] === 'OUTPUT'
          ? paperKeyword(sql`e`, p.keyword)
          : sql`AND (
      ${hasKeyword(sql`e.title`, p.keyword)} OR
      ${hasKeyword(sql`e.body`, p.keyword)}
      ${p.metric === 'opportunities' ? sql`OR ${hasKeyword(sql`e.creator_name`, p.keyword)}` : Prisma.empty}
    )`
    }
    ${
      p.activeProject
        ? sql`AND EXISTS (
      SELECT 1 FROM project_members pm JOIN projects p ON p.id = pm.project_id
      WHERE pm.user_id = person.entity_id AND p.status = 'IN_PROGRESS'
    )`
        : Prisma.empty
    }
  `;
}

function statement(actor: string, p: AnalyticsPlan) {
  const requiredKinds = new Set<string>([kinds[p.metric]]);
  if (p.activeProject) requiredKinds.add('PROJECT');
  if (p.groupBy === 'group' || p.groupName !== null) requiredKinds.add('GROUP');
  if (
    p.groupBy === 'researcher' ||
    p.groupBy === 'author' ||
    p.authorName !== null
  )
    requiredKinds.add('RESEARCHER');
  const searchBody =
    p.keyword !== null && ['groups', 'people'].includes(p.metric);
  // “How many papers, and which lab has the most” asks for all papers, also
  // those without a lab. A minimum or an active project asks only for some.
  const everything =
    p.groupBy !== 'none' && p.minimum === 1 && !p.activeProject;
  // The count, grouped rows and sample all refer to one statement snapshot.
  // Rank only after de-duplicating each (entity, dimension) pair. Distinct
  // entities in the qualifying groups can be fewer than the sum of the rows.
  return sql`
    WITH visible AS MATERIALIZED (
      SELECT entity_id, entity_type, revision_id, title, ${searchBody ? sql`body` : sql`NULL::text AS body`}
             ${p.authorName === null ? Prisma.empty : sql`, CASE WHEN entity_type = 'RESEARCHER' THEN authors_text END AS full_name`}
             ${p.keyword !== null && kinds[p.metric] === 'OUTPUT' ? sql`, authors_text AS authors` : Prisma.empty}
      FROM visible_search_index(${actor}::uuid)
      WHERE entity_type IN (${Prisma.join([...requiredKinds].map((kind) => sql`${kind}::search_entity_type`))})
    ), projects AS (
      SELECT p.id, p.group_id, p.status, p.title, p.description AS body
      FROM visible v JOIN research_projects p ON p.id = v.entity_id
      WHERE v.entity_type = 'PROJECT' AND p.archived_at IS NULL AND p.status <> 'CANCELLED'
        AND (is_group_member(${actor}::uuid, p.group_id)
             OR EXISTS (SELECT 1 FROM project_members pm
                        WHERE pm.project_id = p.id AND pm.user_id = ${actor}::uuid))
    ), entities AS (${entities(actor, p)}),
    pairs AS (
      SELECT DISTINCT e.id, e.title, ${dimension(p)}
      FROM entities e ${relations(p)}
    ), counted AS (
      SELECT *, count(*) OVER (PARTITION BY ref, label)::int AS n FROM pairs
    ), qualified AS MATERIALIZED (
      SELECT * FROM counted WHERE n >= ${p.minimum}
    ), buckets AS (
      SELECT DISTINCT ref, label, kind, n FROM qualified WHERE ${p.groupBy !== 'none'}
    ), ranked AS (
      SELECT * FROM buckets
      ORDER BY ${p.groupBy === 'year' ? sql`label DESC` : sql`n DESC, label`}, ref
      LIMIT ${p.limit}
    ), sample AS (
      SELECT DISTINCT id, title FROM qualified ORDER BY id LIMIT ${limits.analyticsSamples}
    )
    ${
      everything
        ? sql`, matching AS (
      SELECT DISTINCT e.id FROM entities e ${relations({ ...p, groupBy: 'none' })}
    )
    SELECT (SELECT count(*)::int FROM matching) AS total,
           (SELECT count(*)::int FROM matching
            WHERE id NOT IN (SELECT id FROM qualified)) AS ungrouped,`
        : sql`SELECT (SELECT count(DISTINCT id)::int FROM qualified) AS total,`
    }
           (SELECT count(*)::int FROM buckets) AS "groupCount",
           COALESCE((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'label', label, 'count', n, 'kind', kind, 'id', ref
           )) ORDER BY ${p.groupBy === 'year' ? sql`label DESC` : sql`n DESC, label`}, ref) FROM ranked), '[]') AS rows,
           COALESCE((SELECT jsonb_agg(jsonb_build_object(
             'id', id, 'title', title, 'kind', ${kinds[p.metric]}::text, 'excerpt', ''
           ) ORDER BY id) FROM sample), '[]') AS sources
  `;
}

/**
 * True if a lab or author filter matches nothing even without the other
 * filters. The name may then be a journal or an author without a profile, so
 * zero would mislead. A known lab without papers in 2019 has a real zero.
 */
export async function unknownName(
  analytics: Pick<AssistantAnalytics, 'run'>,
  actor: string,
  plan: AnalyticsPlan,
  total?: number,
) {
  if (plan.groupName === null && plan.authorName === null) return false;
  if (total ?? (await analytics.run(actor, plan)).total) return false;
  const { total: any } = await analytics.run(actor, {
    ...plan,
    groupBy: 'none',
    keyword: null,
    fromYear: null,
    toYear: null,
    activeProject: false,
    minimum: 1,
  });
  return !any;
}

@Injectable()
export class AssistantAnalytics {
  constructor(private readonly db: PrismaService) {}

  async run(actor: string, plan: AnalyticsPlan): Promise<AnalyticsResult> {
    return this.db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.$executeRaw`SELECT set_config('statement_timeout', ${limits.sqlMs + 'ms'}, true)`;
        const [result] = await tx.$queryRaw<AnalyticsResult[]>(
          statement(actor, plan),
        );
        return result;
      },
      { maxWait: limits.txWaitMs, timeout: limits.txMs },
    );
  }
}
