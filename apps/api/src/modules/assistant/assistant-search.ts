import type { AnalyticsPlan } from './analytics-plan.js';
import { activeGroupDirections, AssistantList } from './assistant-list.js';
import { publishedOpportunities } from './assistant-opportunities.js';
import type { PaperFilter, RankedPlan } from './ranked-papers.js';
import { randomUUID } from 'node:crypto';
import { articleDois } from './assistant-requirements.js';
import type { ListPlan } from './list-plan.js';
import { limits } from './assistant-limits.js';
import { Injectable, Optional } from '@nestjs/common';
import { Prisma, PrismaService } from '@researchos/database';
import { normalizeArticleDoi } from '@researchos/publication-metadata';
import { DiscoveryService } from '../discovery/discovery.service.js';
import {
  SearchTab,
  MIN_SEARCH_QUERY_LENGTH,
  MAX_SEARCH_QUERY_LENGTH,
} from '../discovery/dto/search-query.dto.js';
import { RecordsService } from '../records/records.service.js';
import { OutputsService } from '../outputs/outputs.service.js';
import type { AssistantSourceDto } from './assistant.dto.js';

/**
 * A looser query for a phrase that no item matches in full. Full-text search
 * reads “river or sensor” as either word and ranks by relevance. Undefined for
 * one word, or if the phrase already has its own search operators.
 */
export function anyWord(q: string) {
  // An identifier names one work. Its parts would find unrelated ones.
  if (articleDois(q).length || normalizeArticleDoi(q)) return;
  if (/["”“]|(?:^|\s)(?:or(?=\s)|-\S)/iu.test(q)) return;
  const words = [
    ...new Set(q.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []),
  ].filter((word) => Array.from(word).length >= 3);
  if (words.length < 2) return;
  const looser = words.slice(0, 6).join(' or ');
  return looser.length <= MAX_SEARCH_QUERY_LENGTH ? looser : undefined;
}

type RecordItem = Awaited<
  ReturnType<RecordsService['findAll']>
>['items'][number];
const alternatives = (q: string) => q.split(/\s+or\s+/iu).slice(0, 6);

export type SearchSource = AssistantSourceDto & {
  doi?: string;
  authors?: string;
  revision?: string;
  year?: number;
  outputGroup?: string;
};
export type OutputDetail = {
  id: string;
  revision: string;
  title: string;
  abstract: string | null;
  venue: string | null;
  publisher: string | null;
  doi: string | null;
  year: number | null;
  outputType: string;
  publicationStatus: string;
  authors: string[];
  topics: string[];
  outputGroup: string | null;
  projectTitle: string | null;
};
export type ProjectDetail = {
  id: string;
  title: string;
  description: string | null;
  status: string;
  groupName: string | null;
};
export type GroupDetail = {
  id: string;
  code: string | null;
  name: string;
  description: string | null;
  directions: string[];
  activeMemberCount: number;
  // Leaders first. Not all of them if the lab is very large.
  members: { name: string; leads: boolean }[];
  opportunities: {
    title: string;
    status: string;
    expectedRole: string | null;
    expertiseTags: string[];
    deadline: string | null;
  }[];
  visibleProjects: {
    title: string;
    status: string;
    description: string | null;
  }[];
};
export type RecordDetail = {
  id: string;
  title: string;
  problemStatement: string | null;
  researchQuestions: string[];
  claim: string | null;
  methodology: string | null;
  evidence: string | null;
  finding: string | null;
  recordStatus: string;
  visibility: string;
};
export const SEARCH_PREFIX = '/search ';
export const scopes = [...Object.values(SearchTab), 'record', 'all'] as const;
export type KeywordPlan = {
  scope: (typeof scopes)[number];
  q: string;
  metadataOnly?: true;
};

export type AgentSubPlan =
  KeywordPlan | RankedPlan | { scope: 'list'; q: ''; listing: ListPlan };
export type AgentPlan = {
  scope: 'agent';
  q: string;
  subPlans: AgentSubPlan[];
  // The most rows of this plan. A saved answer keeps the limit of its time.
  room?: number;
  analytics?: AnalyticsPlan;
};
export type Plan = AgentSubPlan | AgentPlan;
// Saved plans must not regain full-text access on reload. Keep this flag
// out of the model's tool schema and never mutate a cached routing decision.
export function metadataPlan(plan: KeywordPlan): KeywordPlan;
export function metadataPlan(
  plan: KeywordPlan | AgentPlan,
): KeywordPlan | AgentPlan;
export function metadataPlan(plan: Plan): Plan;
export function metadataPlan(plan: Plan): Plan {
  const restrict = (sub: AgentSubPlan): AgentSubPlan =>
    sub.scope === SearchTab.RESEARCH || sub.scope === 'all'
      ? { ...sub, metadataOnly: true }
      : sub;
  return plan.scope === 'agent'
    ? { ...plan, subPlans: plan.subPlans.map(restrict) }
    : restrict(plan);
}

export function parsePlan(text: string): KeywordPlan | undefined {
  try {
    const value: unknown = JSON.parse(text);
    if (
      !value ||
      typeof value !== 'object' ||
      !('scope' in value) ||
      !('q' in value) ||
      Object.keys(value).length !== 2
    )
      return;
    const scope = scopes.find((s) => s === value.scope);
    const q = typeof value.q === 'string' ? value.q.trim() : '';
    if (
      scope &&
      q.length >= MIN_SEARCH_QUERY_LENGTH &&
      (q.length <= MAX_SEARCH_QUERY_LENGTH ||
        (scope === SearchTab.RESEARCH && normalizeArticleDoi(q) === q)) &&
      /[\p{L}\p{N}]/u.test(q) &&
      !/[\r\n]/.test(q)
    )
      return { scope, q };
  } catch {
    // Never execute arbitrary tool names or arguments from a model.
  }
}

export function literalSearch(q: string) {
  const doi = normalizeArticleDoi(q);
  return parsePlan(
    JSON.stringify(
      doi ? { scope: SearchTab.RESEARCH, q: doi } : { scope: 'all', q },
    ),
  );
}

// Build only from canonical identifiers parsed out of the user's request.
// Reuse the existing bounded multi-plan replay for comparisons.
export function doiSearch(
  dois: readonly string[],
): KeywordPlan | AgentPlan | undefined {
  if (!dois.length || dois.length > limits.alternatives) return;
  const subPlans: KeywordPlan[] = dois.map((q) => ({
    scope: SearchTab.RESEARCH,
    q,
  }));
  return subPlans.length === 1
    ? subPlans[0]
    : {
        scope: 'agent',
        q: dois.join(' · ').slice(0, 200),
        subPlans,
        room: limits.agentSources,
      };
}

// A dash in a compound can break both the full-text query and the literal
// substring match. Only retry plain word sequences, never search operators.
function titlePhrase(q: string) {
  const phrase = q.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();
  if (!/^[\p{L}\p{M}\p{N}]+(?: [\p{L}\p{M}\p{N}]+)+$/u.test(phrase)) return;
  const words = phrase.split(' ');
  if (words.includes('or')) return;
  const anchor = words.reduce((a, b) => (a.length >= b.length ? a : b));
  if (Array.from(anchor).length < MIN_SEARCH_QUERY_LENGTH) return;
  const exact = new RegExp(
    `(?<![\\p{L}\\p{M}\\p{N}])${phrase}(?![\\p{L}\\p{M}\\p{N}])`,
    'u',
  );
  return {
    anchor,
    matches(title: string) {
      const tokens = title
        .normalize('NFC')
        .toLowerCase()
        .replace(/[\s\p{Pd}]+/gu, ' ');
      return exact.test(tokens);
    },
  };
}

@Injectable()
export class AssistantSearch {
  constructor(
    private readonly discovery: DiscoveryService,
    private readonly records: RecordsService,
    private readonly outputs: OutputsService,
    private readonly lists: AssistantList,
    @Optional() private readonly db?: PrismaService,
  ) {}

  private publishedPapers(actor: string, keyword: string, limit: number) {
    return this.lists.sources(actor, {
      entity: 'papers',
      order: 'newest',
      keyword,
      status: null,
      fromYear: null,
      toYear: null,
      hasPdf: null,
      seed: randomUUID(),
      offset: 0,
      limit,
    });
  }

  async rankedSources(
    actor: string,
    ids: string[],
    { fromYear, toYear, hasPdf }: PaperFilter,
  ) {
    if (!ids.length) return [];
    const rows = await this.lists.sources(
      actor,
      {
        entity: 'papers',
        order: 'newest',
        status: null,
        keyword: null,
        fromYear,
        toYear,
        hasPdf,
        seed: randomUUID(),
        offset: 0,
        limit: ids.length,
      },
      ids,
    );
    const visible = new Map(rows.map((r) => [r.id, r]));
    return ids.flatMap((id) => visible.get(id) ?? []);
  }
  async sources(actor: string, plan: Plan): Promise<SearchSource[]> {
    if (plan.scope === 'agent') {
      const merged: SearchSource[] = [];
      const seen = new Set<string>();
      const room = plan.room ?? limits.earlierSources;
      for (const sub of plan.subPlans) {
        const rows = await this.sources(actor, sub);
        for (const row of rows) {
          const key = `${row.kind}:${row.id}`;
          if (seen.has(key)) continue;
          seen.add(key);
          merged.push(row);
          if (merged.length >= room) return merged;
        }
      }
      return merged;
    }
    if (plan.scope === 'ranked')
      return this.rankedSources(actor, plan.ids, plan);
    if (plan.scope === 'list') return this.lists.sources(actor, plan.listing);
    const { scope, q } = plan;
    const limit =
      scope === 'all' ? limits.searchPerScope : limits.searchResults;
    // Identifiers must not expand to records or publications mentioning them.
    const doi =
      (scope === 'all' || scope === SearchTab.RESEARCH) &&
      normalizeArticleDoi(q);
    const tabs = doi
      ? [SearchTab.RESEARCH]
      : scope === 'all'
        ? [...Object.values(SearchTab), 'record' as const]
        : [scope];
    const results: SearchSource[] = [];
    // Bound concurrent service calls even for broad searches.
    const lookup = async (
      tab: SearchTab | 'record',
    ): Promise<SearchSource[]> => {
      if (tab === SearchTab.OPPORTUNITY)
        return this.lists.sources(actor, {
          entity: 'opportunities',
          order: 'relevance',
          keyword: q,
          limit,
          offset: 0,
        });
      if (tab === 'record') {
        // Records match a phrase, not a search expression.
        const found = new Map<string, { item: RecordItem; hits: number }>();
        for (const search of alternatives(q)) {
          const page = await this.records.findAll(actor, {
            search,
            page: 1,
            limit,
          });
          for (const item of page.items) {
            const hits = (found.get(item.id)?.hits ?? 0) + 1;
            found.set(item.id, { item, hits });
          }
        }
        const items = [...found.values()]
          .sort((a, b) => b.hits - a.hits)
          .slice(0, limit)
          .map(({ item }) => item);
        return items.map(({ id, title, claim }) => ({
          id,
          title,
          kind: 'RESEARCH_RECORD',
          excerpt: claim?.slice(0, limits.excerptChars) ?? '',
        }));
      }
      // An exact DOI identifies one publication. A full-text search could
      // instead return other works citing it, including when access is lost.
      if (doi) return this.publishedPapers(actor, doi, limit);
      const discover = (term: string) => {
        const query = { q: term, tab, page: 1, limit };
        return plan.metadataOnly && tab === SearchTab.RESEARCH
          ? this.discovery.search(actor, query, { metadataOnly: true })
          : this.discovery.search(actor, query);
      };
      const page = await discover(q);
      let items = page.items;
      if (!items.length && tab === SearchTab.RESEARCH) {
        const phrase = titlePhrase(q);
        if (phrase) {
          const candidates = await discover(phrase.anchor);
          items = candidates.items.filter((item) => phrase.matches(item.title));
        }
        // The discovery index can omit publication metadata. Preserve search
        // operators, and avoid another query for successful or broad lookups.
        if (
          !items.length &&
          scope === SearchTab.RESEARCH &&
          !/(?:^|\s)(?:or\s|-\S)|"/iu.test(q) &&
          q
            .split(/\s+/u)
            .some((word) => Array.from(word).length >= MIN_SEARCH_QUERY_LENGTH)
        )
          return this.publishedPapers(actor, q, limit);
      }
      return items.map(
        ({ entityId, entityType, title, body, authorsText, revisionId }) => ({
          ...(entityType === 'OUTPUT' && authorsText
            ? { authors: authorsText.slice(0, limits.authorChars) }
            : {}),
          ...(revisionId ? { revision: revisionId } : {}),
          id: entityId,
          kind: entityType,
          title,
          excerpt: body?.slice(0, limits.excerptChars) ?? '',
        }),
      );
    };
    for (let i = 0; i < tabs.length; i += limits.searchConcurrency)
      results.push(
        ...(
          await Promise.all(
            tabs.slice(i, i + limits.searchConcurrency).map(lookup),
          )
        ).flat(),
      );
    const works = results.filter((r) => r.kind === 'OUTPUT');
    if (!works.length) return results;
    const releases = await this.outputs.visibleReleaseDetails(
      actor,
      works.map((r) => r.id),
    );
    return results.filter((row) => {
      if (row.kind !== 'OUTPUT') return true;
      const detail = releases.find(
        (r) => r.id === row.id && r.revision === row.revision,
      );
      if (!detail) return false;
      // Only the exact DOI branch above checks equality against the output
      // identifier. A mention in the search excerpt proves no such identity.
      if (doi) row.doi = doi;
      row.year = detail.year ?? undefined;
      row.outputGroup = detail.outputGroup?.slice(0, limits.groupChars);
      return true;
    });
  }

  async outputDetails(
    actor: string,
    works: SearchSource[],
  ): Promise<OutputDetail[]> {
    const pinned = works.filter((w) => w.kind === 'OUTPUT' && w.revision);
    if (!pinned.length) return [];
    const details = await this.outputs.visibleOutputDetails(
      actor,
      pinned.map((w) => w.id),
    );
    const byKey = new Map(details.map((d) => [`${d.id}:${d.revision}`, d]));
    return pinned.flatMap((w) => {
      const detail = byKey.get(`${w.id}:${w.revision}`);
      return detail ? [detail] : [];
    });
  }

  /**
   * Returns rich details for visible active groups including directions, active
   * member count, visible published opportunities, and visible projects.
   * Groups and projects require index visibility. The opportunity index only
   * covers open calls, so published postings use the same rule as lists.
   */
  async groupDetails(
    actor: string,
    groups: SearchSource[],
  ): Promise<GroupDetail[]> {
    const requested = groups.filter((g) => g.kind === 'GROUP');
    if (!requested.length || !this.db) return [];
    const requestedIds = Prisma.join(
      requested.map((g) => Prisma.sql`${g.id}::uuid`),
    );
    const details = await this.db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.$executeRaw`SELECT set_config('statement_timeout', ${limits.sqlMs + 'ms'}, true)`;
        const base = await tx.$queryRaw<
          {
            id: string;
            code: string | null;
            name: string;
            description: string | null;
            activeMemberCount: number;
          }[]
        >(Prisma.sql`
          SELECT
            g.id,
            g.code,
            g.name,
            g.description,
            (SELECT count(*)::int FROM group_members gm
             WHERE gm.group_id = g.id AND gm.archived_at IS NULL) AS "activeMemberCount"
          FROM visible_search_index(${actor}::uuid) v
          JOIN research_groups g ON g.id = v.entity_id
          WHERE v.entity_type = 'GROUP'
            AND g.is_active AND g.archived_at IS NULL
            AND g.id IN (${requestedIds})
        `);
        if (!base.length) return [];
        const ids = Prisma.join(base.map((g) => Prisma.sql`${g.id}::uuid`));
        const [directionRows, memberRows, opportunityRows, projectRows] =
          await Promise.all([
            tx.$queryRaw<{ groupId: string; name: string }[]>(Prisma.sql`
            SELECT d.group_id AS "groupId", d.name
            FROM (${activeGroupDirections}) d
            WHERE d.group_id IN (${ids})
            ORDER BY d.name, d.id
          `),
            // The group page shows the roster of an active lab to every
            // signed-in user. See GroupMembersService.authorize.
            tx.$queryRaw<{ groupId: string; name: string; leads: boolean }[]>(
              Prisma.sql`
            SELECT "groupId", name, leads FROM (
              SELECT gm.group_id AS "groupId", u.full_name AS name,
                     gm.role = 'GROUP_LEADER' AS leads,
                     row_number() OVER (
                       PARTITION BY gm.group_id
                       ORDER BY gm.role = 'GROUP_LEADER' DESC, gm.joined_at, gm.user_id
                     ) AS place
              FROM group_members gm JOIN users u ON u.id = gm.user_id
              WHERE gm.group_id IN (${ids}) AND gm.archived_at IS NULL
            ) roster
            WHERE place <= ${limits.labMembers}
            ORDER BY "groupId", place
          `,
            ),
            tx.$queryRaw<
              {
                groupId: string;
                title: string;
                status: string;
                expectedRole: string | null;
                expertiseTags: string[] | null;
                deadline: string | null;
              }[]
            >(Prisma.sql`
            SELECT
              op.group_id AS "groupId",
              op.title,
              op.status::text AS status,
              op.expected_role AS "expectedRole",
              op.required_expertise_tags AS "expertiseTags",
              op.deadline
            FROM (${publishedOpportunities(actor)}) op
            WHERE op.group_id IN (${ids})
            ORDER BY op.published_at DESC, op.id
          `),
            tx.$queryRaw<
              {
                groupId: string;
                title: string;
                status: string;
                description: string | null;
              }[]
            >(Prisma.sql`
            SELECT
              p.group_id AS "groupId",
              p.title,
              p.status::text AS status,
              p.description
            FROM visible_search_index(${actor}::uuid) v
            JOIN research_projects p ON p.id = v.entity_id
            WHERE v.entity_type = 'PROJECT'
              AND p.group_id IN (${ids})
              AND p.archived_at IS NULL
              AND p.status <> 'CANCELLED'
            ORDER BY p.created_at DESC, p.id
          `),
          ]);
        const membersByGroup = new Map<string, GroupDetail['members']>();
        for (const { groupId, name, leads } of memberRows) {
          const list = membersByGroup.get(groupId) ?? [];
          list.push({ name, leads });
          membersByGroup.set(groupId, list);
        }
        const directionsByGroup = new Map<string, string[]>();
        for (const row of directionRows) {
          const list = directionsByGroup.get(row.groupId) ?? [];
          list.push(row.name);
          directionsByGroup.set(row.groupId, list);
        }
        const opportunitiesByGroup = new Map<
          string,
          GroupDetail['opportunities']
        >();
        for (const row of opportunityRows) {
          const list = opportunitiesByGroup.get(row.groupId) ?? [];
          list.push({
            title: row.title,
            status: row.status,
            expectedRole: row.expectedRole,
            expertiseTags: row.expertiseTags ?? [],
            deadline: row.deadline,
          });
          opportunitiesByGroup.set(row.groupId, list);
        }
        const projectsByGroup = new Map<
          string,
          GroupDetail['visibleProjects']
        >();
        for (const row of projectRows) {
          const list = projectsByGroup.get(row.groupId) ?? [];
          list.push({
            title: row.title,
            status: row.status,
            description: row.description,
          });
          projectsByGroup.set(row.groupId, list);
        }
        return base.map((g) => ({
          ...g,
          directions: directionsByGroup.get(g.id) ?? [],
          members: membersByGroup.get(g.id) ?? [],
          opportunities: opportunitiesByGroup.get(g.id) ?? [],
          visibleProjects: projectsByGroup.get(g.id) ?? [],
        }));
      },
      { maxWait: limits.txWaitMs, timeout: limits.txMs },
    );
    const byId = new Map(details.map((d) => [d.id, d]));
    return requested.flatMap((g) => {
      const detail = byId.get(g.id);
      return detail ? [detail] : [];
    });
  }

  /**
   * Returns the status and lab of visible projects. A lab that the reader
   * cannot see is not named. Members, funding and budget are left out.
   */
  async projectDetails(
    actor: string,
    projects: SearchSource[],
  ): Promise<ProjectDetail[]> {
    const requested = projects.filter((p) => p.kind === 'PROJECT');
    if (!requested.length || !this.db) return [];
    const ids = Prisma.join(requested.map((p) => Prisma.sql`${p.id}::uuid`));
    const rows = await this.db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.$executeRaw`SELECT set_config('statement_timeout', ${limits.sqlMs + 'ms'}, true)`;
        return tx.$queryRaw<ProjectDetail[]>(Prisma.sql`
          WITH visible AS MATERIALIZED (
            SELECT entity_id, entity_type
            FROM visible_search_index(${actor}::uuid)
            WHERE entity_type IN ('PROJECT', 'GROUP')
          )
          SELECT p.id, p.title, p.description, p.status::text AS status,
                 g.name AS "groupName"
          FROM visible v
          JOIN research_projects p ON p.id = v.entity_id
          LEFT JOIN research_groups g ON g.id = p.group_id
            AND g.is_active AND g.archived_at IS NULL
            AND EXISTS (SELECT FROM visible lab
                        WHERE lab.entity_type = 'GROUP' AND lab.entity_id = g.id)
          WHERE v.entity_type = 'PROJECT' AND p.id IN (${ids})
            AND p.archived_at IS NULL AND p.status <> 'CANCELLED'
        `);
      },
      { maxWait: limits.txWaitMs, timeout: limits.txMs },
    );
    const byId = new Map(rows.map((row) => [row.id, row]));
    return requested.flatMap((p) => byId.get(p.id) ?? []);
  }

  /**
   * Returns full permission-checked details for research records (including
   * problemStatement, methodology, evidence, and finding). Inaccessible or
   * deleted records are omitted cleanly.
   */
  async recordDetails(
    actor: string,
    records: SearchSource[],
  ): Promise<RecordDetail[]> {
    const requested = records.filter((r) => r.kind === 'RESEARCH_RECORD');
    if (!requested.length) return [];
    const results: RecordDetail[] = [];
    for (const r of requested) {
      try {
        const dto = await this.records.findOne(r.id, actor);
        results.push({
          id: dto.id,
          title: dto.title,
          problemStatement: dto.problemStatement,
          researchQuestions: dto.researchQuestions,
          claim: dto.claim,
          methodology: dto.methodology,
          evidence: dto.evidence,
          finding: dto.finding,
          recordStatus: dto.recordStatus,
          visibility: dto.visibility,
        });
      } catch {
        // Unauthorized or missing records are omitted without failing the batch.
      }
    }
    return results;
  }
}
