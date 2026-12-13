import { BadRequestException, HttpStatus, Injectable } from '@nestjs/common';
import {
  GroupMemberRole,
  Prisma,
  PrismaService,
  stageNotificationEvent,
} from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import { CodedHttpException } from '../../common/errors/error-codes.js';
import { ChatProvisioningService } from '../chat/chat-provisioning.service.js';
import { ChatRoomEventsService } from '../chat/chat-room-events.service.js';
import {
  buildPaginationMeta,
  parseSortParam,
} from '../../common/dto/pagination.dto.js';
import {
  archiveFilter,
  type ArchiveListQueryDto,
} from '../../common/dto/archive-list.query.dto.js';
import { readDatabaseFailure } from '../../common/errors/database-errors.js';
import { AcademicDegreeEnum } from '../profiles/dto/academic-degree.enum.js';
import { AcademicRankEnum } from '../profiles/dto/academic-rank.enum.js';
import { avatarUrlFor } from '../profiles/avatar-url.js';
import { DiscoveryService } from '../discovery/discovery.service.js';
import type {
  PaginatedUserCandidatesResponseDto,
  UserCandidateQueryDto,
} from '../identity/user-candidate.dto.js';
import { hasGroupManagementAuthority } from './group-management.js';
import type {
  AddGroupMemberDto,
  GroupMemberPageDto,
  GroupMemberResponseDto,
  UpdateGroupMemberDto,
} from './dto/group-member.dto.js';

type MemberRow = Prisma.group_membersGetPayload<{
  include: {
    users: {
      include: { researcher_profiles: true };
    };
  };
}>;

/**
 * The display fields of a member, read from the joined account row.
 *
 * `researcher_profiles` is optional, so the profile-backed fields are
 * nullable: a member without a profile row still appears in the roster.
 */
interface MemberDisplay {
  fullName: string;
  email: string;
  departmentUnit: string;
  academicRank: AcademicRankEnum;
  academicDegree: AcademicDegreeEnum;
  userType: string;
  avatarUrl: string | null;
  bio: string | null;
}

@Injectable()
export class GroupMembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly discovery: DiscoveryService,
    private readonly chatProvisioning: ChatProvisioningService,
    private readonly chatEvents: ChatRoomEventsService,
  ) {}

  async findAll(
    groupId: string,
    query: ArchiveListQueryDto,
    callerId: string,
  ): Promise<GroupMemberPageDto> {
    return this.prisma.$transaction(async (tx) => {
      await this.authorize(
        tx,
        groupId,
        callerId,
        query.archived === 'true' || query.archived === 'all'
          ? 'readArchive'
          : 'read',
      );
      const orderBy = parseSortParam(
        query.sort,
        { joinedAt: 'joined_at', role: 'role', userId: 'user_id' } as const,
        { joined_at: 'asc' },
      );
      if (!orderBy) throw new BadRequestException('validation_failed');
      const page = query.page ?? 1;
      const limit = query.limit ?? 20;
      const where = { group_id: groupId, ...archiveFilter(query.archived) };
      const total = await tx.group_members.count({ where });
      const rows = await tx.group_members.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [orderBy, { user_id: 'asc' }],
        include: {
          users: { include: { researcher_profiles: true } },
        },
      });
      const items = rows.map((row) => this.toResponse(row));
      return {
        items,
        meta: buildPaginationMeta({ page, limit }, items.length, total),
      };
    });
  }

  /**
   * Lists the people who could be added to this group.
   *
   * Only a caller with group management authority may look: the picker
   * feeds a write, and the write is theirs to make.
   *
   * The people are read from the search index, so the picker offers the
   * same researchers the discovery search finds by name.
   *
   * The people who are already active members are left out. A person
   * whose membership was archived is *not* left out: adding them again
   * restores the membership, so they are still a valid candidate.
   */
  async findCandidates(
    groupId: string,
    query: UserCandidateQueryDto,
    callerId: string,
  ): Promise<PaginatedUserCandidatesResponseDto> {
    const memberIds = await this.prisma.$transaction(async (tx) => {
      if (!(await hasGroupManagementAuthority(tx, groupId, callerId)))
        throw new CodedHttpException(
          domainErrorCodes.groups.accessDenied,
          HttpStatus.FORBIDDEN,
        );

      // Only an active membership blocks the candidate. An archived one
      // is restored by the add, so such a person may be offered again.
      const members = await tx.group_members.findMany({
        where: { group_id: groupId, archived_at: null },
        select: { user_id: true },
      });

      return members.map((member) => member.user_id);
    });

    return this.discovery.findUserCandidates(callerId, query, memberIds);
  }

  async add(
    groupId: string,
    dto: AddGroupMemberDto,
    callerId: string,
  ): Promise<GroupMemberResponseDto> {
    // The room is announced after the transaction: a socket event emitted
    // from inside one would fire even if the membership later rolls back.
    let chatConversationId: string | null = null;
    const response = await this.write(async (tx) => {
      await this.authorize(tx, groupId, callerId, 'write');
      if (dto.userId.toLowerCase() === callerId.toLowerCase())
        throw new CodedHttpException(
          domainErrorCodes.groups.accessDenied,
          HttpStatus.FORBIDDEN,
        );
      const user = await tx.users.findUnique({
        where: { id: dto.userId },
        select: { id: true },
      });
      if (!user)
        throw new CodedHttpException(
          domainErrorCodes.groups.memberNotFound,
          HttpStatus.NOT_FOUND,
        );
      const previous = await tx.group_members.findUnique({
        where: { group_id_user_id: { group_id: groupId, user_id: dto.userId } },
      });
      if (previous && !previous.archived_at)
        throw new CodedHttpException(
          domainErrorCodes.groups.memberAlreadyExists,
          HttpStatus.CONFLICT,
        );
      const include = {
        users: { include: { researcher_profiles: true } },
      } as const;
      const row = previous
        ? await tx.group_members.update({
            where: {
              group_id_user_id: { group_id: groupId, user_id: dto.userId },
            },
            data: { archived_at: null, role: dto.role },
            include,
          })
        : await tx.group_members.create({
            data: { group_id: groupId, user_id: dto.userId, role: dto.role },
            include: {
              users: { include: { researcher_profiles: true } },
            },
          });
      // The membership and the chat participant commit together: a member
      // who can read the group is a member of its room. A leader is the
      // room's owner, so the role is promoted right after the row exists.
      await this.chatProvisioning.addParticipant(
        tx,
        'GROUP',
        groupId,
        dto.userId,
      );
      if (dto.role === GroupMemberRole.GROUP_LEADER) {
        await this.chatProvisioning.setRole(
          tx,
          'GROUP',
          groupId,
          dto.userId,
          'OWNER',
        );
      }

      // The notification links to the room as well as the group, so a
      // recipient lands in the conversation the membership just granted.
      chatConversationId = await this.chatProvisioning.conversationIdFor(
        tx,
        'GROUP',
        groupId,
      );
      await stageNotificationEvent(tx, {
        key: `group-member-added:${groupId}:${dto.userId}:${previous?.archived_at?.toISOString() ?? 'initial'}`,
        type: 'GROUP_MEMBER_ADDED',
        actorId: callerId,
        subjectType: 'GROUP',
        subjectId: groupId,
        payload: {
          recipientId: dto.userId,
          link: `/groups/${groupId}`,
          ...(chatConversationId ? { chatConversationId } : {}),
        },
      });
      return this.toResponse(row);
    });

    // Now that the membership is committed, the new member's sockets join
    // the room and their conversation list learns about it.
    if (chatConversationId) {
      this.chatEvents.announceMemberAdded(dto.userId, chatConversationId);
    }

    return response;
  }

  async update(
    groupId: string,
    userId: string,
    dto: UpdateGroupMemberDto,
    callerId: string,
  ): Promise<GroupMemberResponseDto> {
    return this.write(async (tx) => {
      await this.authorize(tx, groupId, callerId, 'write');
      const row = await tx.group_members.update({
        where: {
          group_id_user_id: { group_id: groupId, user_id: userId },
          archived_at: null,
        },
        data: { role: dto.role },
        include: {
          users: { include: { researcher_profiles: true } },
        },
      });
      // The chat role mirrors the membership role in the same transaction:
      // a group leader is an owner of the room, a member is a member.
      await this.chatProvisioning.setRole(
        tx,
        'GROUP',
        groupId,
        userId,
        dto.role === GroupMemberRole.GROUP_LEADER ? 'OWNER' : 'MEMBER',
      );
      return this.toResponse(row);
    });
  }

  async remove(
    groupId: string,
    userId: string,
    callerId: string,
  ): Promise<void> {
    // Announced after commit, like the add: the removed member's sockets
    // leave the room once the membership is really gone.
    let chatConversationId: string | null = null;
    await this.write(async (tx) => {
      const group = await this.authorize(tx, groupId, callerId, 'write');

      const target = await tx.group_members.findUnique({
        where: { group_id_user_id: { group_id: groupId, user_id: userId } },
      });

      // Leadership lives in the membership table, so removing a leader is
      // removing a row whose role says GROUP_LEADER. The last active
      // leader of an active group cannot go: the group would have nobody
      // who may manage it.
      if (
        group.is_active &&
        target?.role === GroupMemberRole.GROUP_LEADER &&
        !target.archived_at
      ) {
        await this.requireAnotherLeader(tx, groupId, userId);
      }

      const archivedAt = new Date();
      await tx.group_members.update({
        where: {
          group_id_user_id: { group_id: groupId, user_id: userId },
          archived_at: null,
        },
        data: { archived_at: archivedAt },
      });

      // The chat participant goes with the membership. The last-owner guard
      // above already refused the only case removeParticipant would refuse
      // (the last active leader of an active group), so this cannot throw
      // for a leader; a plain member is never the room's last owner.
      await this.chatProvisioning.removeParticipant(
        tx,
        'GROUP',
        groupId,
        userId,
      );

      chatConversationId = await this.chatProvisioning.conversationIdFor(
        tx,
        'GROUP',
        groupId,
      );
      await stageNotificationEvent(tx, {
        key: `group-member-removed:${groupId}:${userId}:${archivedAt.toISOString()}`,
        type: 'GROUP_MEMBER_REMOVED',
        actorId: callerId,
        subjectType: 'GROUP',
        subjectId: groupId,
        payload: {
          recipientId: userId,
          link: `/groups/${groupId}`,
          ...(chatConversationId ? { chatConversationId } : {}),
        },
      });
    });

    if (chatConversationId) {
      this.chatEvents.announceMemberRemoved(userId, chatConversationId);
    }
  }

  async restore(
    groupId: string,
    userId: string,
    callerId: string,
  ): Promise<GroupMemberResponseDto> {
    // A restore is an add: the room is announced after the transaction.
    let chatConversationId: string | null = null;
    const response = await this.write(async (tx) => {
      await this.authorize(tx, groupId, callerId, 'write');
      const row = await tx.group_members.update({
        where: {
          group_id_user_id: { group_id: groupId, user_id: userId },
          archived_at: { not: null },
        },
        data: { archived_at: null, role: GroupMemberRole.MEMBER },
        include: { users: { include: { researcher_profiles: true } } },
      });
      // A restored member is a member of the room again, with the plain
      // MEMBER role the restore just wrote on the membership.
      await this.chatProvisioning.addParticipant(tx, 'GROUP', groupId, userId);
      chatConversationId = await this.chatProvisioning.conversationIdFor(
        tx,
        'GROUP',
        groupId,
      );
      return this.toResponse(row);
    });

    if (chatConversationId) {
      this.chatEvents.announceMemberAdded(userId, chatConversationId);
    }

    return response;
  }

  private async authorize(
    tx: Prisma.TransactionClient,
    groupId: string,
    callerId: string,
    action: 'read' | 'readArchive' | 'write',
  ) {
    // Serialize membership changes with each other and with lead/archive changes.
    // Readers hold a shared lock until the private member list has been read.
    await tx.$queryRaw(
      Prisma.sql`SELECT id FROM research_groups WHERE id = ${groupId}::uuid ${action === 'write' ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`}`,
    );
    const group = await tx.research_groups.findUnique({
      where: { id: groupId },
    });
    if (!group)
      throw new CodedHttpException(
        domainErrorCodes.groups.groupNotFound,
        HttpStatus.NOT_FOUND,
      );
    if (action !== 'read') {
      if (!(await hasGroupManagementAuthority(tx, groupId, callerId)))
        throw new CodedHttpException(
          domainErrorCodes.groups.accessDenied,
          HttpStatus.FORBIDDEN,
        );
      return group;
    }
    // The roster of an active group is public to any signed-in researcher, so
    // the group hub is not empty for an outsider. An archived or inactive
    // group keeps its private roster: only its leaders and its members
    // read it.
    const active = group.is_active && group.archived_at === null;
    if (active) return group;
    const member = await tx.group_members.findUnique({
      where: { group_id_user_id: { group_id: groupId, user_id: callerId } },
    });
    if (!member || member.archived_at)
      throw new CodedHttpException(
        domainErrorCodes.groups.accessDenied,
        HttpStatus.FORBIDDEN,
      );
    return group;
  }

  /**
   * Refuses an archiving that would leave the group without a leader.
   *
   * A group always has somebody who may manage it, so the last active
   * leader of an active group cannot be archived. A group with other
   * leaders is left alone — the rule is about the last one, not about
   * every leader.
   */
  private async requireAnotherLeader(
    tx: Prisma.TransactionClient,
    groupId: string,
    excludedUserId: string,
  ): Promise<void> {
    const others = await tx.group_members.findFirst({
      where: {
        group_id: groupId,
        user_id: { not: excludedUserId },
        role: GroupMemberRole.GROUP_LEADER,
        archived_at: null,
      },
      select: { user_id: true },
    });

    if (!others) {
      throw new CodedHttpException(
        domainErrorCodes.groups.leadRemovalDenied,
        HttpStatus.FORBIDDEN,
      );
    }
  }

  private async write<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.prisma.$transaction(operation);
    } catch (error) {
      const failure = readDatabaseFailure(error);
      if (failure?.prismaCode === 'P2002' || failure?.sqlState === '23505')
        throw new CodedHttpException(
          domainErrorCodes.groups.memberAlreadyExists,
          HttpStatus.CONFLICT,
        );
      if (
        failure?.prismaCode === 'P2025' ||
        failure?.prismaCode === 'P2003' ||
        failure?.sqlState === '23503'
      )
        throw new CodedHttpException(
          domainErrorCodes.groups.memberNotFound,
          HttpStatus.NOT_FOUND,
        );
      throw error;
    }
  }

  private toResponse(row: MemberRow): GroupMemberResponseDto {
    const display = this.toDisplay(row);
    return {
      groupId: row.group_id,
      userId: row.user_id,
      role: row.role,
      joinedAt: row.joined_at.toISOString(),
      ...(row.archived_at && { archivedAt: row.archived_at.toISOString() }),
      ...display,
    };
  }

  /**
   * Reads the display fields of a member off the joined account row.
   *
   * The join is optional in the type, because a membership row may be
   * read without it: the display fields then fall back to empty strings
   * rather than throwing, so a missing join cannot break a roster.
   */
  private toDisplay(row: MemberRow): MemberDisplay {
    const user = row.users;
    const profile = user?.researcher_profiles ?? null;

    return {
      fullName: user?.full_name ?? '',
      email: user?.email ?? '',
      departmentUnit: user?.department_unit ?? '',
      academicRank: (user?.academic_rank ?? 'NONE') as AcademicRankEnum,
      academicDegree: (user?.academic_degree ?? 'NONE') as AcademicDegreeEnum,
      userType: user?.user_type ?? '',
      avatarUrl: avatarUrlFor(user?.id ?? '', profile?.avatar_storage_key),
      bio: profile?.bio ?? null,
    };
  }
}
