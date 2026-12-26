import { BadRequestException, Injectable } from '@nestjs/common';
import {
  OutputAudience,
  OutputScopeType,
  Prisma,
  PrismaService,
  ProjectType,
  SearchEntityType,
} from '@researchos/database';
import {
  buildPaginationMeta,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  parseSortParam,
} from '../../common/dto/pagination.dto.js';
import {
  escapeLikePattern,
  MAX_SEARCH_QUERY_LENGTH,
  MIN_SEARCH_QUERY_LENGTH,
  SEARCH_STATEMENT_TIMEOUT_MS,
  searchTerm,
  titleMatches,
  visibleSearchFrom,
  visibleSearchWhere,
} from '../../common/search/search-index.js';
import {
  FULL_TEXT_JOIN,
  FULL_TEXT_MATCH,
  fullTextMembersCte,
  fullTextPages,
  fullTextRankedCte,
  prepareFullTextQuery,
} from '../../common/search/full-text-search.js';
import { SearchQueryDto, SearchTab } from './dto/search-query.dto.js';
import { SearchCountsQueryDto } from './dto/search-counts-query.dto.js';
import { SearchCountsResponseDto } from './dto/search-counts-response.dto.js';
import {
  PaginatedSearchResultsResponseDto,
  SearchResultItemDto,
} from './dto/search-result-response.dto.js';
import type {
  PaginatedUserCandidatesResponseDto,
  UserCandidateQueryDto,
} from '../identity/user-candidate.dto.js';
import { avatarUrlFor } from '../profiles/avatar-url.js';

export {
  escapeLikePattern,
  MAX_SEARCH_QUERY_LENGTH,
  MIN_SEARCH_QUERY_LENGTH,
  SEARCH_STATEMENT_TIMEOUT_MS,
};

const SEARCH_SORT_FIELDS = {
  rank: 'rank',
  title: 'title',
  updatedAt: 'updated_at',
  updated_at: 'updated_at',
} as const;

type SearchSortColumn =
  (typeof SEARCH_SORT_FIELDS)[keyof typeof SEARCH_SORT_FIELDS];

interface RawSearchIndexRow {
  entity_type: SearchEntityType;
  entity_id: string;
  revision_id: string | null;
  owner_id: string | null;
  scope_type: OutputScopeType;
  scope_group_id: string | null;
  scope_project_id: string | null;
  audience: OutputAudience;
  access_group_id: string | null;
  title: string;
  body: string | null;
  authors_text: string | null;
  /**
   * The researcher's avatar storage key. `null` for every entity type but
   * `RESEARCHER`, and `null` for a researcher whose profile has no avatar.
   */
  avatar_storage_key: string | null;
  rank: number | string;
  updated_at: Date | string;
  subtitle_entity_type: SearchEntityType | null;
  subtitle_entity_id: string | null;
  /**
   * The kind of project, when the row is a project. `null` otherwise.
   */
  project_type: ProjectType | null;
  /**
   * The primary leader of the project, when the row is a project. `null`
   * otherwise, and for a project with no leader.
   */
  lead_id: string | null;
  /** The name of that leader. */
  lead_name: string | null;
  /** The group the project belongs to, when it has one. */
  group_id: string | null;
  /** The name of that group. */
  group_name: string | null;
  ft_file_id?: string | null;
  ft_extraction_id?: string | null;
}

/**
 * One row of the per-tab count query: a `bigint` total per search tab.
 */
interface RawSearchCountRow {
  research: bigint | number | null;
  people: bigint | number | null;
  group_count: bigint | number | null;
  opportunity: bigint | number | null;
  project: bigint | number | null;
}

/**
 * One row of the candidate query: a researcher of the index.
 */
interface RawCandidateRow {
  entity_id: string;
  title: string;
  authors_text: string | null;
  avatar_storage_key: string | null;
  rank: number | string;
}

/**
 * Converts a PostgreSQL `bigint` count into a plain number for the wire.
 */
function toCount(value: bigint | number | null | undefined): number {
  return Number(value ?? 0);
}

/**
 * Service backing the tabbed search endpoint (`GET /search`).
 *
 * - Each tab executes a separate, dedicated query over its slice of `search_index`
 *   (`OUTPUT`, `RESEARCHER`, `GROUP`, `OPPORTUNITY`, `PROJECT`).
 * - Permission filtering is applied inside the SQL query via `visible_search_index(actor)`
 *   so unauthorized records never enter the result set and `PRIVATE` shared works
 *   remain findable by their owner.
 * - Ranking uses `ts_rank` on text relevance only (`BR-11`, `S-33`).
 * - The research tab also matches Article PDF full text the reader may open
 *   (`full-text-search.ts`) and ranks in tiers (`researchRank`).
 */
@Injectable()
export class DiscoveryService {
  constructor(private readonly prisma: PrismaService) {}

  async search(
    actorId: string,
    query: SearchQueryDto,
    options?: { metadataOnly: true },
  ): Promise<PaginatedSearchResultsResponseDto> {
    switch (query.tab) {
      case SearchTab.RESEARCH:
        return this.searchResearchOutputs(actorId, query, options);
      case SearchTab.PEOPLE:
        return this.searchResearchers(actorId, query);
      case SearchTab.GROUP:
        return this.searchGroups(actorId, query);
      case SearchTab.OPPORTUNITY:
        return this.searchOpportunities(actorId, query);
      case SearchTab.PROJECT:
        return this.searchProjects(actorId, query);
      default:
        throw new BadRequestException('validation_failed');
    }
  }

  /**
   * Counts the permission-filtered matches of one term per search tab.
   *
   * The counts endpoint exists so a tab badge for a tab nobody has visited
   * yet has a source: one request replaces four `limit=1` requests that only
   * exist to read a total.
   *
   * Every count is permission-filtered exactly like the results it counts —
   * the same `visible_search_index(actor)` predicate over the same matching
   * expression — so a caller never sees a total for a slice they cannot read.
   */
  async counts(
    actorId: string,
    query: SearchCountsQueryDto,
  ): Promise<SearchCountsResponseDto> {
    const term = searchTerm(query.q);
    const from = visibleSearchFrom(actorId, term);

    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(
          `SET LOCAL statement_timeout = '${SEARCH_STATEMENT_TIMEOUT_MS}ms'`,
        );

        // Only OUTPUT rows join a PDF match, so the other counts are unchanged.
        const fullText = await prepareFullTextQuery(tx, term);
        const withFt = fullText
          ? fullTextMembersCte(actorId, fullText)
          : Prisma.empty;
        const join = fullText ? FULL_TEXT_JOIN : Prisma.empty;
        const where = visibleSearchWhere(
          actorId,
          term,
          fullText ? FULL_TEXT_MATCH : undefined,
        );

        const rows = await tx.$queryRaw<RawSearchCountRow[]>(Prisma.sql`
        ${withFt}
        SELECT
          COUNT(*) FILTER (WHERE v.entity_type = ${SearchEntityType.OUTPUT}::search_entity_type)::bigint AS research,
          COUNT(*) FILTER (WHERE v.entity_type = ${SearchEntityType.RESEARCHER}::search_entity_type)::bigint AS people,
          COUNT(*) FILTER (WHERE v.entity_type = ${SearchEntityType.GROUP}::search_entity_type)::bigint AS group_count,
          COUNT(*) FILTER (WHERE v.entity_type = ${SearchEntityType.OPPORTUNITY}::search_entity_type)::bigint AS opportunity,
          COUNT(*) FILTER (WHERE v.entity_type = ${SearchEntityType.PROJECT}::search_entity_type)::bigint AS project
        ${from}
        ${join}
        ${where}
      `);

        const row = rows[0];

        return {
          research: toCount(row?.research),
          people: toCount(row?.people),
          group: toCount(row?.group_count),
          opportunity: toCount(row?.opportunity),
          project: toCount(row?.project),
        };
        // One snapshot for the phrase lookup and the count, as in search().
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  /**
   * Queries the `RESEARCHER` slice of `search_index` for the member
   * pickers of the groups and the projects.
   *
   * The candidates are the same people the discovery `people` tab finds
   * by name: the index carries the confirmed researchers, and a picker
   * built on it agrees with the rest of the platform about who a
   * researcher is.
   *
   * The caller and the people already on the roster are left out. The
   * caller is left out because they cannot add themselves, and the
   * members are left out because they are already there.
   *
   * The name of a candidate is the *bare* name: the index stores the
   * honorific-prefixed name in `title` and the plain `users.full_name`
   * in `authors_text`, and a roster shows plain names.
   */
  async findUserCandidates(
    actorId: string,
    query: UserCandidateQueryDto,
    excludeIds: string[] = [],
  ): Promise<PaginatedUserCandidatesResponseDto> {
    const term = searchTerm(query.q);
    const from = visibleSearchFrom(actorId, term);

    /**
     * The people who must not be offered: the caller themself, plus the
     * members the caller passed in. A member who is passed in twice is
     * excluded once.
     */
    const excluded = [...new Set([actorId, ...excludeIds])];
    const where = visibleSearchWhere(actorId, term, undefined, excluded);
    const slice = Prisma.sql`
      AND v.entity_type = ${SearchEntityType.RESEARCHER}::search_entity_type
    `;

    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, query.limit ?? DEFAULT_PAGE_SIZE),
    );
    const offset = (page - 1) * limit;

    // Use one snapshot for both the total and the page while the index changes.
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(
          `SET LOCAL statement_timeout = '${SEARCH_STATEMENT_TIMEOUT_MS}ms'`,
        );

        const countRows = await tx.$queryRaw<{ total: bigint }[]>(Prisma.sql`
          SELECT COUNT(*)::bigint AS total
          ${from}
          ${where}
          ${slice}
        `);

        const total = toCount(countRows[0]?.total);
        const pagination = { page, limit };

        if (offset >= total) {
          return {
            items: [],
            meta: buildPaginationMeta(pagination, 0, total),
          };
        }

        const rows = await tx.$queryRaw<RawCandidateRow[]>(Prisma.sql`
          SELECT
            v.entity_id,
            v.title,
            v.authors_text,
            rp.avatar_storage_key,
            ts_rank(v.doc, q)::float8 AS rank
          ${from}
          LEFT JOIN researcher_profiles rp
            ON v.entity_type = 'RESEARCHER'::search_entity_type
            AND rp.user_id = v.entity_id
          ${where}
          ${slice}
          ORDER BY rank DESC, v.updated_at DESC, v.entity_id ASC
          LIMIT ${limit}
          OFFSET ${offset}
        `);

        const items = rows.map((row) => ({
          id: row.entity_id,
          // The index holds the honorific-prefixed name in `title` and the
          // bare name in `authors_text`; a roster shows the bare name.
          fullName: row.authors_text?.trim() || row.title,
          avatarUrl: avatarUrlFor(row.entity_id, row.avatar_storage_key),
        }));

        return {
          items,
          meta: buildPaginationMeta(pagination, items.length, total),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  /**
   * Queries the `OUTPUT` slice of `search_index` for the `research` tab.
   */
  async searchResearchOutputs(
    actorId: string,
    query: SearchQueryDto,
    options?: { metadataOnly: true },
  ): Promise<PaginatedSearchResultsResponseDto> {
    return this.executeSliceQuery(
      actorId,
      SearchEntityType.OUTPUT,
      query,
      options,
    );
  }

  /**
   * Queries the `RESEARCHER` slice of `search_index` for the `people` tab.
   * Ranking is strictly text relevance (`ts_rank`) with no computed faculty metric (`BR-11`, `S-33`).
   */
  async searchResearchers(
    actorId: string,
    query: SearchQueryDto,
  ): Promise<PaginatedSearchResultsResponseDto> {
    return this.executeSliceQuery(actorId, SearchEntityType.RESEARCHER, query);
  }

  /**
   * Queries the `GROUP` slice of `search_index` for the `group` tab.
   */
  async searchGroups(
    actorId: string,
    query: SearchQueryDto,
  ): Promise<PaginatedSearchResultsResponseDto> {
    return this.executeSliceQuery(actorId, SearchEntityType.GROUP, query);
  }

  /**
   * Queries the `OPPORTUNITY` slice of `search_index` for the `opportunity` tab.
   */
  async searchOpportunities(
    actorId: string,
    query: SearchQueryDto,
  ): Promise<PaginatedSearchResultsResponseDto> {
    return this.executeSliceQuery(actorId, SearchEntityType.OPPORTUNITY, query);
  }

  /**
   * Queries the `PROJECT` slice of `search_index` for the `project` tab.
   */
  async searchProjects(
    actorId: string,
    query: SearchQueryDto,
  ): Promise<PaginatedSearchResultsResponseDto> {
    return this.executeSliceQuery(actorId, SearchEntityType.PROJECT, query);
  }

  private async executeSliceQuery(
    actorId: string,
    entityType: SearchEntityType,
    query: SearchQueryDto,
    options?: { metadataOnly: true },
  ): Promise<PaginatedSearchResultsResponseDto> {
    const term = searchTerm(query.q);
    const from = visibleSearchFrom(actorId, term);
    const isResearch = entityType === SearchEntityType.OUTPUT;
    /**
     * The slice is part of the match, so it sits next to the term. It is
     * a `WHERE` condition, which is why the join that resolves the
     * subtitle has to come before it.
     */
    const slice = Prisma.sql`
      AND v.entity_type = ${entityType}::search_entity_type
    `;

    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, query.limit ?? DEFAULT_PAGE_SIZE),
    );
    const offset = (page - 1) * limit;

    const parsedSort = parseSortParam<SearchSortColumn>(
      query.sort,
      SEARCH_SORT_FIELDS,
      { rank: 'desc' },
    );
    if (!parsedSort) {
      throw new BadRequestException('validation_failed');
    }

    const orderBySql = this.buildOrderByClause(parsedSort);
    // Use one snapshot for both the total and the page while the index changes.
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(
          `SET LOCAL statement_timeout = '${SEARCH_STATEMENT_TIMEOUT_MS}ms'`,
        );

        // The research tab also matches Article PDFs; the other tabs do not.
        const fullText =
          isResearch && !options?.metadataOnly
            ? await prepareFullTextQuery(tx, term)
            : null;
        const join = fullText ? FULL_TEXT_JOIN : Prisma.empty;
        const where = visibleSearchWhere(
          actorId,
          term,
          fullText ? FULL_TEXT_MATCH : undefined,
        );

        const countRows = await tx.$queryRaw<{ total: bigint }[]>(Prisma.sql`
          ${fullText ? fullTextMembersCte(actorId, fullText) : Prisma.empty}
          SELECT COUNT(*)::bigint AS total
          ${from}
          ${join}
          ${where}
          ${slice}
        `);

        const total = toCount(countRows[0]?.total);
        const pagination = { page, limit };

        if (offset >= total) {
          return {
            items: [],
            meta: buildPaginationMeta(pagination, 0, total),
          };
        }

        const rows = await tx.$queryRaw<RawSearchIndexRow[]>(Prisma.sql`
          ${fullText ? fullTextRankedCte(actorId, fullText) : Prisma.empty}
          SELECT
            v.entity_type,
            v.entity_id,
            v.revision_id,
            v.owner_id,
            v.scope_type,
            v.scope_group_id,
            v.scope_project_id,
            v.audience,
            v.access_group_id,
            v.title,
            v.body,
            sub.authors_text,
            rp.avatar_storage_key,
            ${isResearch ? this.researchRank(term) : Prisma.sql`ts_rank(v.doc, q)::float8`} AS rank,
            v.updated_at,
            sub.entity_type AS subtitle_entity_type,
            sub.entity_id AS subtitle_entity_id,
            sub.project_type AS project_type,
            sub.lead_id AS lead_id,
            sub.lead_name AS lead_name,
            sub.group_id AS group_id,
            sub.group_name AS group_name
            ${fullText ? Prisma.sql`, ft.file_id AS ft_file_id, ft.extraction_id AS ft_extraction_id` : Prisma.empty}
          ${from}
          ${join}
          LEFT JOIN LATERAL ${this.subtitleJoin()} sub ON TRUE
          LEFT JOIN researcher_profiles rp
            ON v.entity_type = 'RESEARCHER'::search_entity_type
            AND rp.user_id = v.entity_id
          ${where}
          ${slice}
          ORDER BY ${orderBySql}
          LIMIT ${limit}
          OFFSET ${offset}
        `);

        const pages = fullText
          ? await fullTextPages(
              tx,
              fullText,
              rows.flatMap((row) =>
                row.ft_extraction_id ? [row.ft_extraction_id] : [],
              ),
            )
          : new Map<string, number[]>();

        const items = rows.map((row) => this.mapRowToDto(row, pages));

        return {
          items,
          meta: buildPaginationMeta(pagination, items.length, total),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  /**
   * The entity a result's subtitle names, resolved per entity type.
   *
   * A group's subtitle is its leader, and an opportunity's subtitle is
   * the group that published it — both are entities with a screen of
   * their own, so the client needs their id to turn the subtitle into a
   * link. A project's subtitle is the group that owns it, when it has
   * one, and the name of its lead otherwise. An output's subtitle is a
   * list of author names and names no entity, so it resolves to nothing.
   *
   * The join is lateral and runs once per row, so it costs one lookup
   * per result rather than a second pass over the whole page.
   *
   * The body is wrapped in parentheses because it is a subquery: a
   * `LEFT JOIN LATERAL` needs them, and the fragment is interpolated
   * straight into the statement.
   *
   * The project columns travel with the subtitle, because a project
   * entry names four things: the project, the person who leads it, the
   * group it belongs to and its kind. The index holds the title and the
   * description, and the subtitle can only carry one of the two names —
   * a grouped project shows its group there — so the rest is resolved
   * here, from the same rows the projects endpoint reads.
   *
   * The leader is the primary one: the oldest `PROJECT_LEADER`
   * membership, tie-broken by the user id. That is the same rule the
   * projects endpoint applies, so a project reads the same in search and
   * in a project's own list.
   */
  private subtitleJoin(): Prisma.Sql {
    return Prisma.sql`(
      SELECT
        CASE
          WHEN v.entity_type = 'GROUP' THEN (
            SELECT gm.user_id
            FROM group_members gm
            WHERE gm.group_id = g.id
              AND gm.role = 'GROUP_LEADER'::group_member_role
              AND gm.archived_at IS NULL
            ORDER BY gm.joined_at ASC, gm.user_id ASC
            LIMIT 1
          )
          WHEN v.entity_type = 'OPPORTUNITY' THEN og.id
          WHEN v.entity_type = 'PROJECT' THEN pg.id
          ELSE NULL
        END AS entity_id,
        CASE
          WHEN v.entity_type = 'GROUP' THEN 'RESEARCHER'::search_entity_type
          WHEN v.entity_type = 'OPPORTUNITY' THEN 'GROUP'::search_entity_type
          WHEN v.entity_type = 'PROJECT' AND pg.id IS NOT NULL THEN 'GROUP'::search_entity_type
          ELSE NULL
        END AS entity_type,
        CASE
          WHEN v.entity_type = 'OPPORTUNITY' THEN coalesce(og.name, v.authors_text)
          WHEN v.entity_type = 'PROJECT' THEN coalesce(pg.name, v.authors_text)
          ELSE v.authors_text
        END AS authors_text,
        CASE
          WHEN v.entity_type = 'PROJECT' THEN pj.project_type
          ELSE NULL
        END AS project_type,
        CASE
          WHEN v.entity_type = 'PROJECT' THEN pl.user_id
          ELSE NULL
        END AS lead_id,
        CASE
          WHEN v.entity_type = 'PROJECT' THEN pl.full_name
          ELSE NULL
        END AS lead_name,
        CASE
          WHEN v.entity_type = 'PROJECT' THEN pg.id
          ELSE NULL
        END AS group_id,
        CASE
          WHEN v.entity_type = 'PROJECT' THEN pg.name
          ELSE NULL
        END AS group_name
      FROM (SELECT 1) AS one
      LEFT JOIN research_groups g
        ON v.entity_type = 'GROUP' AND g.id = v.entity_id
      LEFT JOIN research_opportunities op
        ON v.entity_type = 'OPPORTUNITY' AND op.id = v.entity_id
      LEFT JOIN research_groups og
        ON og.id = op.group_id
      LEFT JOIN research_projects pj
        ON v.entity_type = 'PROJECT' AND pj.id = v.entity_id
      LEFT JOIN research_groups pg
        ON pg.id = pj.group_id
      LEFT JOIN LATERAL (
        SELECT pm.user_id, u.full_name
        FROM project_members pm
        JOIN users u ON u.id = pm.user_id
        WHERE pm.project_id = pj.id
          AND pm.membership_role = 'PROJECT_LEADER'::project_member_role
        ORDER BY pm.joined_at ASC, pm.user_id ASC
        LIMIT 1
      ) pl ON TRUE
    )`;
  }

  /**
   * Relevance of a research-tab row, in tiers that never overlap:
   * a title match (20+), an abstract or author match (10+), a PDF-only
   * match (0+).
   *
   * Inside a tier, `ts_rank` with normalization 32 (`rank / (rank + 1)`)
   * stays below 1, so it cannot lift a row into the tier above.
   */
  private researchRank(term: string): Prisma.Sql {
    return Prisma.sql`(
      10 * CASE
        WHEN to_tsvector('simple', v.title) @@ q OR ${titleMatches(term)} THEN 2
        WHEN v.doc @@ q THEN 1
        ELSE 0
      END
      + ts_rank(v.doc, q, 32)
    )::float8`;
  }

  private buildOrderByClause(
    sort: Partial<Record<SearchSortColumn, 'asc' | 'desc'>>,
  ): Prisma.Sql {
    if (sort.title) {
      return sort.title === 'asc'
        ? Prisma.sql`v.title ASC, rank DESC, v.entity_id ASC`
        : Prisma.sql`v.title DESC, rank DESC, v.entity_id ASC`;
    }

    if (sort.updated_at) {
      return sort.updated_at === 'asc'
        ? Prisma.sql`v.updated_at ASC, rank DESC, v.entity_id ASC`
        : Prisma.sql`v.updated_at DESC, rank DESC, v.entity_id ASC`;
    }

    if (sort.rank === 'asc') {
      return Prisma.sql`rank ASC, v.updated_at DESC, v.entity_id ASC`;
    }

    return Prisma.sql`rank DESC, v.updated_at DESC, v.entity_id ASC`;
  }

  private mapRowToDto(
    row: RawSearchIndexRow,
    pages: Map<string, number[]>,
  ): SearchResultItemDto {
    const fullTextMatch =
      row.ft_file_id && row.ft_extraction_id
        ? {
            fileId: row.ft_file_id,
            pages: pages.get(row.ft_extraction_id) ?? [],
          }
        : null;
    return {
      fullTextMatch,
      entityType: row.entity_type,
      entityId: row.entity_id,
      revisionId: row.revision_id ?? null,
      ownerId: row.owner_id ?? null,
      scopeType: row.scope_type,
      audience: row.audience,
      accessGroupId: row.access_group_id ?? null,
      title: row.title,
      body: row.body ?? null,
      authorsText: row.authors_text ?? null,
      avatarUrl: avatarUrlFor(row.entity_id, row.avatar_storage_key),
      subtitleEntityType: row.subtitle_entity_type ?? null,
      subtitleEntityId: row.subtitle_entity_id ?? null,
      projectType: row.project_type ?? null,
      leadId: row.lead_id ?? null,
      leadName: row.lead_name ?? null,
      groupId: row.group_id ?? null,
      groupName: row.group_name ?? null,
      rank: typeof row.rank === 'number' ? row.rank : Number(row.rank),
      updatedAt:
        row.updated_at instanceof Date
          ? row.updated_at.toISOString()
          : new Date(row.updated_at).toISOString(),
    };
  }
}
