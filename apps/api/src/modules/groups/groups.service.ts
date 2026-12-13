import { BadRequestException, HttpStatus, Injectable } from '@nestjs/common';
import { GroupMemberRole, Prisma, PrismaService } from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import {
  buildPaginationMeta,
  parseSortParam,
} from '../../common/dto/pagination.dto.js';
import {
  CHECK_VIOLATION_SQL_STATE,
  readDatabaseFailure,
} from '../../common/errors/database-errors.js';
import { CodedHttpException } from '../../common/errors/error-codes.js';
import {
  escapeLikePattern,
  SEARCH_STATEMENT_TIMEOUT_MS,
  searchTerm,
} from '../../common/search/search-index.js';
import { ChatProvisioningService } from '../chat/chat-provisioning.service.js';
import { AccessService } from '../identity/access.service.js';
import type { CreateResearchGroupDto } from './dto/create-research-group.dto.js';
import type { ListResearchGroupsQueryDto } from './dto/list-research-groups.query.dto.js';
import type { ListDiscoverableGroupsQueryDto } from './dto/list-discoverable-groups.query.dto.js';
import { GroupDiscoveryScope } from './dto/list-discoverable-groups.query.dto.js';
import type { PaginatedResearchGroupsResponseDto } from './dto/paginated-research-groups-response.dto.js';
import type { PaginatedDiscoverableResearchGroupsResponseDto } from './dto/discoverable-research-group-response.dto.js';
import type { DiscoverableResearchGroupResponseDto } from './dto/discoverable-research-group-response.dto.js';
import type { GroupPreviewResponseDto } from './dto/group-preview-response.dto.js';
import type { ResearchGroupResponseDto } from './dto/research-group-response.dto.js';
import type { UpdateResearchGroupDto } from './dto/update-research-group.dto.js';
import { hasGroupManagementAuthority } from './group-management.js';

type ResearchGroupRow = Prisma.research_groupsGetPayload<Record<string, never>>;

/**
 * The leader rows of a group, ordered the way the response reads them.
 *
 * The primary leader is the leader row with the oldest `joined_at`, and
 * a tie is broken by `user_id` ascending — so the answer does not depend
 * on the order the rows happen to arrive in.
 */
const groupLeadInclude = {
  where: { role: GroupMemberRole.GROUP_LEADER, archived_at: null },
  orderBy: [{ joined_at: 'asc' as const }, { user_id: 'asc' as const }],
  select: { user_id: true },
};

/**
 * The group row with its leaders.
 *
 * Leadership lives in the membership table, so a group read has to carry
 * its leader rows with it — otherwise the response would cost a second
 * request per group.
 */
type GroupWithLeaders = Prisma.research_groupsGetPayload<{
  include: { group_members: typeof groupLeadInclude };
}>;

/**
 * A group row read through raw SQL, with its leader ids aggregated.
 *
 * The raw queries cannot join the membership table without changing the
 * shape of the result, so the leader ids are aggregated into an array
 * instead — the same answer, in one column.
 */
type GroupRowWithLeadIds = ResearchGroupRow & { lead_ids: string[] | null };

/**
 * How many interest-matching groups the catalogue puts ahead of the rest.
 *
 * The groups whose published directions match the caller's research
 * interests are the ones worth surfacing first; the remainder fills the
 * page so the catalogue is never half empty.
 */
const INTEREST_MATCH_PROMOTION_LIMIT = 5;

/**
 * The interest status a declared interest carries once it is accepted.
 *
 * Only an accepted interest steers the discovery ranking — a suggested
 * or rejected one is not a statement of what the caller wants to work on.
 */
const ACTIVE_INTEREST_STATUS = 'ACTIVE';

/**
 * The group row with its published directions and their linked topic.
 *
 * The directions are joined in rather than fetched separately, so the
 * preview costs one query instead of one per direction.
 */
const previewInclude = {
  group_directions: {
    where: { archived_at: null },
    include: { research_topics: true },
    orderBy: [{ created_at: 'desc' as const }, { id: 'asc' as const }],
  },
};

type GroupPreviewRow = Prisma.research_groupsGetPayload<{
  include: typeof previewInclude;
}>;

/**
 * How many published directions a preview shows.
 *
 * The card is a summary — enough to see what the group works on, not the
 * full list, which is one click away.
 */
const previewDirectionLimit = 5;

const GROUP_SORT_FIELDS = {
  name: 'name',
  code: 'code',
  createdAt: 'created_at',
  created_at: 'created_at',
  updatedAt: 'updated_at',
  updated_at: 'updated_at',
} as const;

/**
 * Service managing research groups: creation, listing, detail retrieval,
 * editing, and soft-archiving.
 */
@Injectable()
export class GroupsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessService: AccessService,
    private readonly chatProvisioning: ChatProvisioningService,
  ) {}

  /**
   * Creates a new research group.
   *
   * - Defaults the leader to `callerId` when `dto.leadId` is omitted.
   * - Requires an existing active researcher as the designated lead
   *   (`400 group_leader_ineligible`).
   * - Enforces unique `code` (`409 group_code_already_exists`).
   *
   * Leadership lives in the membership table, so the group and its first
   * leader row are written together.
   */
  async create(
    dto: CreateResearchGroupDto,
    callerId: string,
  ): Promise<ResearchGroupResponseDto> {
    const trimmedCode = dto.code.trim();
    const trimmedName = dto.name.trim();
    const targetLeadId = dto.leadId ?? callerId;

    await this.assertValidGroupLeader(targetLeadId, 'create');

    const existingCode = await this.prisma.research_groups.findFirst({
      where: {
        code: { equals: trimmedCode, mode: 'insensitive' },
      },
    });

    if (existingCode) {
      throw new CodedHttpException(
        domainErrorCodes.groups.groupCodeAlreadyExists,
        HttpStatus.CONFLICT,
      );
    }

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const group = await tx.research_groups.create({
          data: {
            code: trimmedCode,
            name: trimmedName,
            description:
              typeof dto.description === 'string'
                ? dto.description.trim() || null
                : null,
            // The leader is a membership row, written with the group.
            group_members: {
              create: {
                user_id: targetLeadId,
                role: GroupMemberRole.GROUP_LEADER,
              },
            },
          },
          include: { group_members: groupLeadInclude },
        });

        // The group's chat room is provisioned in the same transaction as
        // the group, so a group never exists without its room and a failed
        // room rolls the group back. The leader is the only member at
        // creation, so they are the room's owner.
        await this.chatProvisioning.ensureScopeConversation(tx, {
          scope: 'GROUP',
          scopeId: group.id,
          title: `Group: ${trimmedName}`,
          ownerIds: [targetLeadId],
          memberIds: [],
        });

        return group;
      });

      return this.mapToResponse(created);
    } catch (error) {
      this.rethrowDatabaseConstraintError(error);
      throw error;
    }
  }

  /**
   * Lists research groups visible to the caller:
   * - Active, non-archived groups (`is_active = true AND archived_at IS NULL`) are public.
   * - Groups the caller leads (a `GROUP_LEADER` membership row) or where the
   *   caller is a member (`group_members.user_id = callerId`) are also
   *   included regardless of archive state.
   */
  async findAll(
    query: ListResearchGroupsQueryDto,
    callerId: string,
  ): Promise<PaginatedResearchGroupsResponseDto> {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));
    const skip = (page - 1) * limit;

    const orderBy = parseSortParam(query.sort, GROUP_SORT_FIELDS, {
      created_at: 'desc',
    });
    if (!orderBy) {
      throw new BadRequestException('validation_failed');
    }

    const andConditions: Prisma.research_groupsWhereInput[] = [
      {
        OR: [
          { is_active: true, archived_at: null },
          {
            group_members: {
              some: {
                user_id: callerId,
                role: GroupMemberRole.GROUP_LEADER,
                archived_at: null,
              },
            },
          },
          { group_members: { some: { user_id: callerId, archived_at: null } } },
        ],
      },
    ];

    if (query.search?.trim()) {
      const term = query.search.trim();
      andConditions.push({
        OR: [
          { name: { contains: term, mode: 'insensitive' } },
          { code: { contains: term, mode: 'insensitive' } },
        ],
      });
    }

    if (query.leadId) {
      andConditions.push({
        group_members: {
          some: {
            user_id: query.leadId,
            role: GroupMemberRole.GROUP_LEADER,
            archived_at: null,
          },
        },
      });
    }

    if (query.memberId) {
      // Prisma renders this as the same `EXISTS (SELECT 1 FROM group_members
      // WHERE group_id = ... AND user_id = ...)` the plan describes. It is a
      // filter, not a visibility grant: the public/lead/member clause above
      // still decides which groups the caller may see at all.
      andConditions.push({
        group_members: { some: { user_id: query.memberId, archived_at: null } },
      });
    }

    if (query.isActive !== undefined) {
      andConditions.push({ is_active: query.isActive });
    }

    const where: Prisma.research_groupsWhereInput = { AND: andConditions };

    const [total, rows] = await Promise.all([
      this.prisma.research_groups.count({ where }),
      this.prisma.research_groups.findMany({
        where,
        skip,
        take: limit,
        orderBy,
        include: { group_members: groupLeadInclude },
      }),
    ]);

    const items = rows.map((row) => this.mapToResponse(row));

    return {
      items,
      meta: buildPaginationMeta({ page, limit }, items.length, total),
    };
  }

  /**
   * Lists the research groups a caller can browse.
   *
   * The `all` scope is the discoverable catalogue. The groups whose
   * published research directions point at one of the caller's own
   * research interests come first — at most
   * `INTEREST_MATCH_PROMOTION_LIMIT` of them — and the rest of the page
   * is filled with the remaining groups in a random order, so two
   * visitors do not read the same catalogue in the same order.
   *
   * The `mine` scope is the groups the caller leads or is an active
   * member of, most recently updated first.
   *
   * A search term narrows either scope to the groups the term matches,
   * and the results are ranked by text relevance instead.
   *
   * Visibility follows the ordinary list endpoint: an active,
   * unarchived group is public, and an archived one is readable only by
   * its lead and members.
   */
  async discover(
    query: ListDiscoverableGroupsQueryDto,
    callerId: string,
  ): Promise<PaginatedDiscoverableResearchGroupsResponseDto> {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));
    const scope = query.scope ?? GroupDiscoveryScope.ALL;

    if (query.q) {
      return this.searchGroups(query.q, callerId, page, limit);
    }

    if (scope === GroupDiscoveryScope.MINE) {
      return this.discoverMine(callerId, page, limit);
    }

    return this.discoverCatalogue(callerId, page, limit);
  }

  /**
   * The visibility clause every group read shares.
   *
   * It lives in one place so the catalogue and the ordinary list cannot
   * drift apart — a group the caller may read is a group the catalogue
   * may offer.
   */
  private visibleGroupsWhere(
    callerId: string,
  ): Prisma.research_groupsWhereInput {
    return {
      OR: [
        { is_active: true, archived_at: null },
        {
          group_members: {
            some: {
              user_id: callerId,
              role: GroupMemberRole.GROUP_LEADER,
              archived_at: null,
            },
          },
        },
        { group_members: { some: { user_id: callerId, archived_at: null } } },
      ],
    };
  }

  /**
   * The groups the caller leads or is an active member of.
   *
   * The most recently updated group comes first — the one the caller
   * touched last is the one they most likely came to see.
   */
  private async discoverMine(
    callerId: string,
    page: number,
    limit: number,
  ): Promise<PaginatedDiscoverableResearchGroupsResponseDto> {
    const where: Prisma.research_groupsWhereInput = {
      OR: [
        {
          group_members: {
            some: {
              user_id: callerId,
              role: GroupMemberRole.GROUP_LEADER,
              archived_at: null,
            },
          },
        },
        { group_members: { some: { user_id: callerId, archived_at: null } } },
      ],
    };

    const [total, rows] = await Promise.all([
      this.prisma.research_groups.count({ where }),
      this.prisma.research_groups.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [{ updated_at: 'desc' }, { id: 'asc' }],
        include: { group_members: groupLeadInclude },
      }),
    ]);

    const items = rows.map((row) =>
      this.mapToDiscoverable(row, 0, false, true),
    );

    return {
      items,
      meta: buildPaginationMeta({ page, limit }, items.length, total),
    };
  }

  /**
   * The browsable catalogue of groups.
   *
   * The matching groups are read first and capped at
   * `INTEREST_MATCH_PROMOTION_LIMIT`; the rest of the page is filled
   * with the remaining groups, drawn at random so the catalogue does not
   * always read in the same order.
   */
  private async discoverCatalogue(
    callerId: string,
    page: number,
    limit: number,
  ): Promise<PaginatedDiscoverableResearchGroupsResponseDto> {
    const interestTopicIds = await this.activeInterestTopicIds(callerId);
    const visible = this.visibleGroupsWhere(callerId);
    const where: Prisma.research_groupsWhereInput = { AND: [visible] };

    const matched = await this.findInterestMatchingGroups(
      callerId,
      interestTopicIds,
      INTEREST_MATCH_PROMOTION_LIMIT,
    );

    const items = matched.map(({ row, matchedInterestCount, isCallerMember }) =>
      this.mapToDiscoverable(row, matchedInterestCount, true, isCallerMember),
    );

    /**
     * The rest of the page is filled with groups that did not match an
     * interest. The draw is random, so two readers do not see the same
     * catalogue in the same order.
     */
    const remaining = limit - items.length;
    if (remaining > 0) {
      const fillers = await this.findRandomGroups(
        callerId,
        matched.map(({ row }) => row.id),
        remaining,
      );

      items.push(
        ...fillers.map(({ row, isCallerMember }) =>
          this.mapToDiscoverable(row, 0, false, isCallerMember),
        ),
      );
    }

    const total = await this.prisma.research_groups.count({ where });

    return {
      items,
      meta: buildPaginationMeta({ page, limit }, items.length, total),
    };
  }

  /**
   * The groups a search term matches.
   *
   * The search runs over the same index the search screen reads, so a
   * group is matched by its name, its description and its leader's name
   * — and the results are ranked by text relevance (`ts_rank`) in the
   * same way.
   *
   * The interest match no longer steers the order. A reader who typed
   * a term asked for the groups that match that term, and the ones that
   * also match their interests are labelled rather than promoted.
   *
   * An archived group has no index row — the trigger removes it when the
   * group is archived — so an archived group is browsable but not
   * searchable. That is a property of the index, not of this query.
   */
  private async searchGroups(
    query: string,
    callerId: string,
    page: number,
    limit: number,
  ): Promise<PaginatedDiscoverableResearchGroupsResponseDto> {
    const term = searchTerm(query);
    const interestTopicIds = await this.activeInterestTopicIds(callerId);
    const likePattern = `%${escapeLikePattern(term)}%`;
    const offset = (page - 1) * limit;

    /**
     * The count and the page are read in one snapshot, so a group
     * written between the two cannot make the total disagree with the
     * rows.
     */
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(
          `SET LOCAL statement_timeout = '${SEARCH_STATEMENT_TIMEOUT_MS}ms'`,
        );

        const countRows = await tx.$queryRaw<{ total: bigint }[]>(Prisma.sql`
          SELECT COUNT(*)::bigint AS total
          FROM visible_search_index(${callerId}::uuid) v,
               websearch_to_tsquery('simple', ${term}) q
          WHERE (v.doc @@ q OR v.title ILIKE ${likePattern} ESCAPE '\\')
            AND v.entity_type = 'GROUP'::search_entity_type
        `);
        const total = Number(countRows[0]?.total ?? 0);

        if (offset >= total) {
          return {
            items: [],
            meta: buildPaginationMeta({ page, limit }, 0, total),
          };
        }

        const rows = await tx.$queryRaw<
          (GroupRowWithLeadIds & {
            matched_interest_count: number;
            is_caller_member: boolean;
          })[]
        >(Prisma.sql`
          SELECT
            g.*,
            (
              SELECT count(d.id)::int
              FROM group_directions d
              WHERE d.group_id = g.id
                AND d.archived_at IS NULL
                AND d.topic_id = ANY(${interestTopicIds}::uuid[])
            ) AS matched_interest_count,
            EXISTS (
              SELECT 1 FROM group_members m
              WHERE m.group_id = g.id
                AND m.user_id = ${callerId}::uuid
                AND m.archived_at IS NULL
            ) AS is_caller_member,
            (
              SELECT array_agg(m.user_id ORDER BY m.joined_at ASC, m.user_id ASC)
              FROM group_members m
              WHERE m.group_id = g.id
                AND m.role = 'GROUP_LEADER'::group_member_role
                AND m.archived_at IS NULL
            ) AS lead_ids
          FROM visible_search_index(${callerId}::uuid) v,
               websearch_to_tsquery('simple', ${term}) q,
               research_groups g
          WHERE g.id = v.entity_id
            AND (v.doc @@ q OR v.title ILIKE ${likePattern} ESCAPE '\\')
            AND v.entity_type = 'GROUP'::search_entity_type
          ORDER BY ts_rank(v.doc, q) DESC, v.updated_at DESC, v.entity_id ASC
          LIMIT ${limit}
          OFFSET ${offset}
        `);

        const items = rows.map((row) =>
          this.mapToDiscoverable(
            row,
            Number(row.matched_interest_count),
            Number(row.matched_interest_count) > 0,
            row.is_caller_member === true,
          ),
        );

        return {
          items,
          meta: buildPaginationMeta({ page, limit }, items.length, total),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  /**
   * Maps a group row onto the discovery payload.
   *
   * The fields are listed one by one rather than spread from the group
   * response, so the discovery payload cannot silently inherit a field
   * the group record does not carry.
   */
  private mapToDiscoverable(
    group: ResearchGroupRow | GroupWithLeaders | GroupRowWithLeadIds,
    matchedInterestCount: number,
    matchesInterests: boolean,
    isCallerMember?: boolean,
  ): DiscoverableResearchGroupResponseDto {
    const leadIds = this.groupLeadIds(group);

    return {
      id: group.id,
      code: group.code,
      name: group.name,
      leadId: leadIds[0] ?? '',
      leadIds,
      description: group.description ?? null,
      isActive: group.is_active,
      archivedAt: group.archived_at?.toISOString() ?? null,
      createdAt: group.created_at.toISOString(),
      updatedAt: group.updated_at.toISOString(),
      matchedInterestCount,
      matchesInterests,
      ...(isCallerMember === undefined ? {} : { isCallerMember }),
    };
  }

  /**
   * The leader ids of a group, in the order the response reads them.
   *
   * The primary leader is the first of them: the leader row with the
   * oldest `joined_at`, tie-broken by `user_id` ascending.
   */
  private groupLeadIds(
    group: ResearchGroupRow | GroupWithLeaders | GroupRowWithLeadIds,
  ): string[] {
    if ('group_members' in group && group.group_members) {
      return group.group_members.map((member) => member.user_id);
    }

    if ('lead_ids' in group) {
      return group.lead_ids ?? [];
    }

    return [];
  }

  /**
   * The topics of the caller's accepted research interests.
   *
   * Only an accepted interest steers the ranking — a suggested one is
   * not yet a statement of what the caller wants to work on.
   */
  private async activeInterestTopicIds(callerId: string): Promise<string[]> {
    const rows = await this.prisma.research_interests.findMany({
      where: { user_id: callerId, status: ACTIVE_INTEREST_STATUS },
      select: { topic_id: true },
    });

    return [...new Set(rows.map((row) => row.topic_id))];
  }

  /**
   * The groups whose published directions point at one of the caller's
   * interests, the strongest match first.
   *
   * The count of matching directions is the score: a group that
   * publishes several directions in the caller's field is a closer match
   * than one that publishes a single direction there.
   *
   * The count and the ordering are computed by the database. Prisma
   * cannot count a filtered relation and order by that count in one
   * query, so the ranking is written as SQL — and it is the database
   * that decides which groups are the strongest match, not the order
   * the rows happen to arrive in.
   */
  private async findInterestMatchingGroups(
    callerId: string,
    interestTopicIds: string[],
    take: number,
  ): Promise<
    {
      row: GroupRowWithLeadIds;
      matchedInterestCount: number;
      isCallerMember: boolean;
    }[]
  > {
    if (interestTopicIds.length === 0 || take <= 0) {
      return [];
    }

    const rows = await this.prisma.$queryRaw<
      (GroupRowWithLeadIds & {
        matched_interest_count: number;
        is_caller_member: boolean;
      })[]
    >(Prisma.sql`
      SELECT
        g.*,
        count(d.id)::int AS matched_interest_count,
        EXISTS (
          SELECT 1 FROM group_members m
          WHERE m.group_id = g.id
            AND m.user_id = ${callerId}::uuid
            AND m.archived_at IS NULL
        ) AS is_caller_member,
        (
          SELECT array_agg(m.user_id ORDER BY m.joined_at ASC, m.user_id ASC)
          FROM group_members m
          WHERE m.group_id = g.id
            AND m.role = 'GROUP_LEADER'::group_member_role
            AND m.archived_at IS NULL
        ) AS lead_ids
      FROM research_groups g
      JOIN group_directions d
        ON d.group_id = g.id
       AND d.archived_at IS NULL
       AND d.topic_id = ANY(${interestTopicIds}::uuid[])
      WHERE (
        (
            g.is_active = true AND g.archived_at IS NULL
          )
          OR EXISTS (
            SELECT 1 FROM group_members m
            WHERE m.group_id = g.id
              AND m.user_id = ${callerId}::uuid
              AND m.role = 'GROUP_LEADER'::group_member_role
              AND m.archived_at IS NULL
          )
          OR EXISTS (
            SELECT 1 FROM group_members m
            WHERE m.group_id = g.id
              AND m.user_id = ${callerId}::uuid
              AND m.archived_at IS NULL
          )
        )
      GROUP BY g.id
      ORDER BY matched_interest_count DESC, g.updated_at DESC, g.id ASC
      LIMIT ${take}
    `);

    return rows.map((row) => ({
      row,
      matchedInterestCount: Number(row.matched_interest_count),
      isCallerMember: row.is_caller_member === true,
    }));
  }

  /**
   * Draws the remaining groups at random.
   *
   * The draw is a database-side `ORDER BY random()`, so the whole page is
   * drawn in one pass and the groups that already matched an interest
   * are excluded — a group is never offered twice.
   */
  private async findRandomGroups(
    callerId: string,
    excludeIds: string[],
    take: number,
  ): Promise<{ row: GroupRowWithLeadIds; isCallerMember: boolean }[]> {
    if (take <= 0) {
      return [];
    }

    const rows = await this.prisma.$queryRaw<
      (GroupRowWithLeadIds & { is_caller_member: boolean })[]
    >(Prisma.sql`
      SELECT
        g.*,
        EXISTS (
          SELECT 1 FROM group_members m
          WHERE m.group_id = g.id
            AND m.user_id = ${callerId}::uuid
            AND m.archived_at IS NULL
        ) AS is_caller_member,
        (
          SELECT array_agg(m.user_id ORDER BY m.joined_at ASC, m.user_id ASC)
          FROM group_members m
          WHERE m.group_id = g.id
            AND m.role = 'GROUP_LEADER'::group_member_role
            AND m.archived_at IS NULL
        ) AS lead_ids
      FROM research_groups g
      WHERE (
        (
            g.is_active = true AND g.archived_at IS NULL
          )
          OR EXISTS (
            SELECT 1 FROM group_members m
            WHERE m.group_id = g.id
              AND m.user_id = ${callerId}::uuid
              AND m.role = 'GROUP_LEADER'::group_member_role
              AND m.archived_at IS NULL
          )
          OR EXISTS (
            SELECT 1 FROM group_members m
            WHERE m.group_id = g.id
              AND m.user_id = ${callerId}::uuid
              AND m.archived_at IS NULL
          )
        )
        ${excludeIds.length > 0 ? Prisma.sql`AND g.id <> ALL(${excludeIds}::uuid[])` : Prisma.empty}
      ORDER BY random()
      LIMIT ${take}
    `);

    return rows.map((row) => ({
      row,
      isCallerMember: row.is_caller_member === true,
    }));
  }

  /**
   * Retrieves a single research group by ID.
   *
   * - Throws `404 group_not_found` when the group does not exist.
   * - Throws `403 Forbidden` when the group is inactive/archived and the caller
   *   is neither the group lead nor a group member.
   */
  async findOne(
    groupId: string,
    callerId: string,
  ): Promise<ResearchGroupResponseDto> {
    const group = await this.prisma.research_groups.findUnique({
      where: { id: groupId },
      include: { group_members: groupLeadInclude },
    });

    if (!group) {
      throw new CodedHttpException(
        domainErrorCodes.groups.groupNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    const membership = await this.prisma.group_members.findUnique({
      where: {
        group_id_user_id: {
          group_id: groupId,
          user_id: callerId,
        },
      },
    });
    const isPublic = group.is_active && group.archived_at === null;
    const isLeader =
      membership?.role === GroupMemberRole.GROUP_LEADER &&
      !membership.archived_at;
    if (!isPublic && !isLeader) {
      if (!membership || membership.archived_at) {
        throw new CodedHttpException(
          domainErrorCodes.groups.accessDenied,
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const response = this.mapToResponse(group);
    if (membership && !membership.archived_at)
      response.callerMembershipRole = membership.role;
    return response;
  }

  /**
   * Retrieves the quick information a hover card shows about a group.
   *
   * The group and its published directions are read in one query, so the
   * card costs the same whether the group has one direction or twenty.
   *
   * Visibility follows the group detail read exactly: an active,
   * unarchived group is public, and an archived one is readable only by
   * its lead and members.
   */
  async preview(
    groupId: string,
    callerId: string,
  ): Promise<GroupPreviewResponseDto> {
    const group = await this.prisma.research_groups.findUnique({
      where: { id: groupId },
      include: previewInclude,
    });

    if (!group) {
      throw new CodedHttpException(
        domainErrorCodes.groups.groupNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    const isPublic = group.is_active && group.archived_at === null;
    if (!isPublic) {
      const membership = await this.prisma.group_members.findUnique({
        where: {
          group_id_user_id: {
            group_id: groupId,
            user_id: callerId,
          },
        },
      });

      const isLeader =
        membership?.role === GroupMemberRole.GROUP_LEADER &&
        !membership.archived_at;

      if (!isLeader && (!membership || membership.archived_at)) {
        throw new CodedHttpException(
          domainErrorCodes.groups.accessDenied,
          HttpStatus.FORBIDDEN,
        );
      }
    }

    return this.mapToPreview(group);
  }

  /**
   * Updates research group attributes or archives/restores the group.
   *
   * - Throws `404 group_not_found` when the group does not exist.
   * - Requires active researcher access and leadership of this group.
   * - Setting `isActive: false` archives the group (`is_active = false`, `archived_at = now`).
   * - Setting `isActive: true` restores the group (`is_active = true`, `archived_at = null`).
   */
  async update(
    groupId: string,
    dto: UpdateResearchGroupDto,
    callerId: string,
  ): Promise<ResearchGroupResponseDto> {
    return this.prisma.$transaction((tx) =>
      this.updateGroup(tx, groupId, dto, callerId),
    );
  }

  private async updateGroup(
    tx: Prisma.TransactionClient,
    groupId: string,
    dto: UpdateResearchGroupDto,
    callerId: string,
  ): Promise<ResearchGroupResponseDto> {
    // Serialize changes to the designated lead with membership writes.
    await tx.$queryRaw`SELECT id FROM research_groups WHERE id = ${groupId}::uuid FOR UPDATE`;
    const existing = await tx.research_groups.findUnique({
      where: { id: groupId },
    });

    if (!existing) {
      throw new CodedHttpException(
        domainErrorCodes.groups.groupNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    if (!(await hasGroupManagementAuthority(tx, groupId, callerId))) {
      throw new CodedHttpException(
        domainErrorCodes.groups.accessDenied,
        HttpStatus.FORBIDDEN,
      );
    }

    const data: Prisma.research_groupsUpdateInput = {};

    if (dto.code !== undefined) {
      const trimmedCode = dto.code.trim();
      const codeConflict = await tx.research_groups.findFirst({
        where: {
          id: { not: groupId },
          code: { equals: trimmedCode, mode: 'insensitive' },
        },
      });

      if (codeConflict) {
        throw new CodedHttpException(
          domainErrorCodes.groups.groupCodeAlreadyExists,
          HttpStatus.CONFLICT,
        );
      }

      data.code = trimmedCode;
    }

    if (dto.name !== undefined) {
      data.name = dto.name.trim();
    }

    if (dto.leadId !== undefined) {
      await this.assertValidGroupLeader(dto.leadId, 'update');
      // The leader is a membership row, so the reassignment promotes the
      // person to GROUP_LEADER. The row is revived when it was archived,
      // and created when it does not exist yet.
      await tx.group_members.upsert({
        where: {
          group_id_user_id: { group_id: groupId, user_id: dto.leadId },
        },
        create: {
          group_id: groupId,
          user_id: dto.leadId,
          role: GroupMemberRole.GROUP_LEADER,
        },
        update: {
          role: GroupMemberRole.GROUP_LEADER,
          archived_at: null,
        },
      });
    }

    if (dto.description !== undefined) {
      data.description =
        typeof dto.description === 'string'
          ? dto.description.trim() || null
          : null;
    }

    if (dto.isActive !== undefined) {
      data.is_active = dto.isActive;
      data.archived_at = dto.isActive
        ? null
        : (existing.archived_at ?? new Date());
    }

    try {
      const updated = await tx.research_groups.update({
        where: { id: groupId },
        data,
        include: { group_members: groupLeadInclude },
      });

      // Archiving the group archives its chat room in the same transaction:
      // an archived group keeps its room and messages but leaves the active
      // conversation lists, the same way the group leaves the active list.
      if (dto.isActive === false) {
        await this.chatProvisioning.archiveScopeConversation(
          tx,
          'GROUP',
          groupId,
        );
      }

      return this.mapToResponse(updated);
    } catch (error) {
      this.rethrowDatabaseConstraintError(error);
      throw error;
    }
  }

  private async assertValidGroupLeader(
    userId: string,
    operation: 'create' | 'update',
  ): Promise<void> {
    const user = await this.prisma.users.findUnique({
      where: { id: userId },
    });

    if (!user && operation === 'update') {
      throw new CodedHttpException(
        domainErrorCodes.identity.userNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    if (
      !user ||
      !(await this.accessService.effectiveRoles(userId)).isResearcher
    ) {
      throw new CodedHttpException(
        domainErrorCodes.groups.groupLeaderIneligible,
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  /**
   * Maps Prisma/PostgreSQL unique and check constraint violations on
   * `research_groups` to domain `CodedHttpException`s.
   */
  private rethrowDatabaseConstraintError(error: unknown): void {
    if (error instanceof CodedHttpException) {
      throw error;
    }

    const failure = readDatabaseFailure(error);
    if (!failure) {
      return;
    }

    if (failure.prismaCode === 'P2002') {
      throw new CodedHttpException(
        domainErrorCodes.groups.groupCodeAlreadyExists,
        HttpStatus.CONFLICT,
      );
    }

    if (failure.sqlState === CHECK_VIOLATION_SQL_STATE) {
      throw new CodedHttpException(
        domainErrorCodes.groups.groupLeaderIneligible,
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  private mapToResponse(
    group: ResearchGroupRow | GroupWithLeaders,
  ): ResearchGroupResponseDto {
    const leadIds = this.groupLeadIds(group);

    return {
      id: group.id,
      code: group.code,
      name: group.name,
      leadId: leadIds[0] ?? '',
      leadIds,
      description: group.description ?? null,
      isActive: group.is_active,
      archivedAt: group.archived_at?.toISOString() ?? null,
      createdAt: group.created_at.toISOString(),
      updatedAt: group.updated_at.toISOString(),
    };
  }

  /**
   * Maps a group and its joined directions to the hover card payload.
   *
   * The directions are capped here rather than in the query, so the
   * database still reads the rows in one round trip and only the
   * response is trimmed.
   */
  private mapToPreview(group: GroupPreviewRow): GroupPreviewResponseDto {
    return {
      name: group.name,
      description: group.description ?? null,
      directions: group.group_directions
        .slice(0, previewDirectionLimit)
        .map((direction) => ({
          title: direction.title,
          topic: direction.research_topics?.name ?? null,
        })),
    };
  }
}
