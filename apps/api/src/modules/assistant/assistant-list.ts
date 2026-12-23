import { Injectable } from '@nestjs/common';
import { Prisma, PrismaService } from '@researchos/database';
import { normalizeArticleDoi } from '@researchos/publication-metadata';
import { limits } from './assistant-limits.js';
import {
  hasKeyword,
  taggedTopic,
  visibleRecords,
} from './assistant-analytics.js';
import { publishedOpportunities } from './assistant-opportunities.js';
import type { SearchSource } from './assistant-search.js';
import type { ListPlan } from './list-plan.js';

const sql = Prisma.sql;

// Match AssistantPdf.available, including the non-empty passage requirement.
// A restricted file must be indistinguishable from a missing file in both
// the positive and negative filters.
function pdfFilter(actor: string, hasPdf: boolean | null) {
  if (hasPdf === null) return Prisma.empty;
  return sql`AND EXISTS (
    SELECT FROM output_revision_files rf
    JOIN output_files f ON f.id = rf.file_id AND f.output_id = o.id
    JOIN article_full_text_extractions e ON e.file_id = f.id
    WHERE rf.output_id = o.id AND rf.revision_id = r.id
      AND f.is_available AND f.mime_type = 'application/pdf'
      AND can_view_output_file(${actor}::uuid, f.id)
      AND e.status IN ('INDEXED', 'PARTIAL')
      AND EXISTS (SELECT FROM article_full_text_chunks c
                  WHERE c.extraction_id = e.id AND btrim(c.content) <> '')
  ) = ${hasPdf}`;
}

// The group page also shows active directions that have no taxonomy topic.
export const activeGroupDirections = sql`
  SELECT gd.group_id, gd.id, concat_ws(' · ', gd.title, nullif(t.name, gd.title)) AS name
  FROM group_directions gd
  LEFT JOIN research_topics t ON t.id = gd.topic_id
  WHERE gd.archived_at IS NULL
`;

function candidates(actor: string, p: ListPlan) {
  // The search index is unique by (entity_type, entity_id). Use EXISTS for
  // many-to-many checks so a second file or membership never consumes a slot.
  if (p.entity === 'groups')
    return sql`
      SELECT g.id, g.name AS title,
             concat_ws(' · ', g.description,
               (SELECT string_agg(d.name, ', ' ORDER BY d.name, d.id)
                FROM (${activeGroupDirections}) d WHERE d.group_id = g.id)) AS body,
             extract(year FROM g.created_at AT TIME ZONE 'UTC')::int AS year,
             g.created_at AS stamp
      FROM visible_search_index(${actor}::uuid) v
      JOIN research_groups g ON g.id = v.entity_id
      WHERE v.entity_type = 'GROUP' AND g.is_active AND g.archived_at IS NULL
    `;
  if (p.entity === 'records')
    return sql`
      SELECT r.id, r.title, r.body,
             extract(year FROM r.stamp AT TIME ZONE 'UTC')::int AS year, r.stamp
      FROM (${visibleRecords(actor)}) r
    `;
  if (p.entity === 'opportunities')
    return sql`
      SELECT op.id, op.title, op.body, op.summary, op."outputGroup", op.creator_name,
             extract(year FROM op.published_at AT TIME ZONE 'UTC')::int AS year,
             op.published_at AS stamp
      FROM (${publishedOpportunities(actor)}) op
      ${p.status === null ? Prisma.empty : sql`WHERE op.status = ${p.status}::opportunity_status`}
    `;
  if (p.entity === 'projects')
    return sql`
      SELECT p.id, p.title, p.description AS body,
             extract(year FROM p.created_at AT TIME ZONE 'UTC')::int AS year,
             p.created_at AS stamp
      FROM visible_search_index(${actor}::uuid) v
      JOIN research_projects p ON p.id = v.entity_id
      WHERE v.entity_type = 'PROJECT' AND p.archived_at IS NULL AND p.status <> 'CANCELLED'
        AND (is_group_member(${actor}::uuid, p.group_id)
             OR EXISTS (SELECT FROM project_members pm
                        WHERE pm.project_id = p.id AND pm.user_id = ${actor}::uuid))
        ${p.status === null ? Prisma.empty : sql`AND p.status = ${p.status}::project_status`}
    `;
  return sql`
    SELECT o.id, r.title, r.abstract AS body, r.id AS revision,
           r.publication_year AS year, r.released_at AS stamp,
           v.authors_text AS authors, g.name AS "outputGroup",
           r.venue, r.publisher, o.doi
    FROM visible_search_index(${actor}::uuid) v
    JOIN research_outputs o ON o.id = v.entity_id
    JOIN output_revisions r ON r.id = o.current_release_id AND r.output_id = o.id
    LEFT JOIN research_groups g ON g.id = coalesce(o.access_group_id, o.scope_group_id)
      AND ((g.is_active AND g.archived_at IS NULL)
           OR EXISTS (SELECT FROM group_members gm WHERE gm.group_id = g.id
                      AND gm.user_id = ${actor}::uuid AND gm.archived_at IS NULL))
    WHERE v.entity_type = 'OUTPUT' AND v.revision_id = r.id
      AND o.sharing_status = 'SHARED' AND r.released_at IS NOT NULL
      AND r.output_type = 'ARTICLE' AND r.publication_status = 'PUBLISHED'
      AND can_view_output(${actor}::uuid, o.id)
      ${pdfFilter(actor, p.hasPdf)}
  `;
}

function ordering(p: ListPlan) {
  // Replay a page for citation checks without storing the original results.
  if (p.order === 'random') return sql`md5(${p.seed}::text || id::text), id`;
  const direction = p.order === 'oldest' ? sql`ASC` : sql`DESC`;
  const year =
    p.entity === 'papers' ? sql`year ${direction} NULLS LAST,` : Prisma.empty;
  return sql`${year} stamp ${direction}, id`;
}

function keywordFilter({ entity, keyword }: ListPlan) {
  if (keyword === null) return Prisma.empty;
  const doi = entity === 'papers' && normalizeArticleDoi(keyword);
  // An identifier selects its own release, not papers citing it in the abstract.
  if (doi) return sql`AND doi = ${doi}`;
  // “Which DOI ends in .2025?” needs a part of an identifier.
  // A bare “4.0” is a version, not an identifier.
  const partOfDoi = /^(?:[./]|10\.\d{4})\S*\d/u.test(keyword.trim());
  const has = (field: Prisma.Sql) => hasKeyword(field, keyword);
  const metadata =
    entity === 'papers'
      ? sql`${partOfDoi ? sql`OR strpos(lower(doi), lower(${keyword.trim()})) > 0` : Prisma.empty}
          OR ${has(sql`venue`)}
          OR ${has(sql`publisher`)}
          OR ${has(sql`authors`)}
          OR ${has(sql`"outputGroup"`)}
          OR year::text = ${keyword}
          OR ${taggedTopic(sql`eligible.revision`, keyword)}`
      : entity === 'opportunities'
        ? sql`OR ${has(sql`creator_name`)}`
        : Prisma.empty;
  return sql`AND (${has(sql`title`)}
           OR ${has(sql`body`)}
           ${metadata})`;
}

type OpportunitySearch = {
  entity: 'opportunities';
  order: 'relevance';
  keyword: string;
  limit: number;
  offset: 0;
};

function opportunitySearch(
  actor: string,
  { keyword, limit }: OpportunitySearch,
) {
  return sql`
    WITH eligible AS (${publishedOpportunities(actor)}),
    matches AS (
      SELECT *, to_tsvector('simple', concat_ws(' ', title, body, creator_name)) AS doc,
             websearch_to_tsquery('simple', ${keyword}) AS q
      FROM eligible
    )
    SELECT id, title, extract(year FROM published_at AT TIME ZONE 'UTC')::int AS year,
           left(summary, ${limits.excerptChars}::int) AS excerpt,
           left("outputGroup", ${limits.groupChars}::int) AS "outputGroup"
    FROM matches
    WHERE doc @@ q OR strpos(lower(title), lower(${keyword})) > 0
       OR strpos(lower(creator_name), lower(${keyword})) > 0
    ORDER BY ts_rank(doc, q) DESC, published_at DESC, id
    LIMIT ${limit}
  `;
}

function statement(actor: string, p: ListPlan, ids?: string[]) {
  return sql`
    WITH eligible AS (${candidates(actor, p)})
    SELECT id, title, year,
           left(coalesce(${p.entity === 'opportunities' ? sql`summary` : sql`body`}, ''), ${limits.excerptChars}::int) AS excerpt
           ${
             p.entity === 'papers'
               ? sql`, revision, left(authors, ${limits.authorChars}::int) AS authors,
             left("outputGroup", ${limits.groupChars}::int) AS "outputGroup"`
               : p.entity === 'opportunities'
                 ? sql`, left("outputGroup", ${limits.groupChars}::int) AS "outputGroup"`
                 : Prisma.empty
           }
    FROM eligible
    WHERE true
      ${ids ? sql`AND id IN (${Prisma.join(ids.map((id) => sql`${id}::uuid`))})` : Prisma.empty}
      ${p.fromYear === null ? Prisma.empty : sql`AND year >= ${p.fromYear}`}
      ${p.toYear === null ? Prisma.empty : sql`AND year <= ${p.toYear}`}
      ${keywordFilter(p)}
    ORDER BY ${ordering(p)}
    LIMIT ${p.limit} OFFSET ${p.offset}
  `;
}

type ListRow = Pick<SearchSource, 'id' | 'title' | 'excerpt' | 'revision'> & {
  year: number | null;
  authors?: string | null;
  outputGroup?: string | null;
};

@Injectable()
export class AssistantList {
  constructor(private readonly db: PrismaService) {}

  async sources(
    actor: string,
    plan: ListPlan | OpportunitySearch,
    ids?: string[],
  ): Promise<SearchSource[]> {
    if (ids && !ids.length) return [];
    const rows = await this.db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.$executeRaw`SELECT set_config('statement_timeout', ${limits.sqlMs + 'ms'}, true)`;
        return tx.$queryRaw<ListRow[]>(
          plan.order === 'relevance'
            ? opportunitySearch(actor, plan)
            : statement(actor, plan, ids),
        );
      },
      { maxWait: limits.txWaitMs, timeout: limits.txMs },
    );
    const kind =
      plan.entity === 'papers'
        ? 'OUTPUT'
        : plan.entity === 'projects'
          ? 'PROJECT'
          : plan.entity === 'groups'
            ? 'GROUP'
            : plan.entity === 'records'
              ? 'RESEARCH_RECORD'
              : 'OPPORTUNITY';
    return rows.map(({ year, authors, outputGroup, ...row }) => ({
      ...row,
      kind,
      ...(year !== null && { year }),
      ...(authors && { authors }),
      ...(outputGroup && { outputGroup }),
    }));
  }
}
