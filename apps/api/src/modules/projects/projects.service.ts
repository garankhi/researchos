import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ExpectedRoleType,
  Prisma,
  PrismaService,
  ProjectMemberRole,
  ProjectStatus,
  stageNotificationEvent,
} from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import { buildPaginationMeta } from '../../common/dto/pagination.dto.js';
import {
  CHECK_VIOLATION_SQL_STATE,
  readDatabaseFailure,
} from '../../common/errors/database-errors.js';
import { CodedHttpException } from '../../common/errors/error-codes.js';
import { avatarUrlFor } from '../profiles/avatar-url.js';
import { ChatProvisioningService } from '../chat/chat-provisioning.service.js';
import { ChatRoomEventsService } from '../chat/chat-room-events.service.js';
import { DiscoveryService } from '../discovery/discovery.service.js';
import type {
  PaginatedUserCandidatesResponseDto,
  UserCandidateQueryDto,
} from '../identity/user-candidate.dto.js';
import type { CreateResearchProjectDto } from './dto/create-research-project.dto.js';
import type { ListResearchProjectsQueryDto } from './dto/list-research-projects.query.dto.js';
import type { PaginatedResearchProjectsResponseDto } from './dto/paginated-research-projects-response.dto.js';
import type {
  AddProjectMemberDto,
  ProjectMemberResponseDto,
  UpdateProjectMemberDto,
} from './dto/project-member.dto.js';
import type { ResearchProjectResponseDto } from './dto/research-project-response.dto.js';
import type { UpdateResearchProjectDto } from './dto/update-research-project.dto.js';
import {
  reachableProjectsWhere,
  resolveProjectReach,
} from './project-reach.js';
import { toDateOnly } from './project-date.js';

/**
 * The plain project row, without any relation included.
 */
type ProjectRow = Prisma.research_projectsGetPayload<Record<string, never>>;

/**
 * The client the project reads go through.
 *
 * A read happens either inside a write transaction or outside one, so the
 * helper takes the narrow shape both satisfy.
 */
type ProjectClient = Pick<
  Prisma.TransactionClient,
  | 'research_projects'
  | 'research_groups'
  | 'group_directions'
  | 'project_members'
  | 'users'
>;

/**
 * The project row with the counts the project header shows.
 *
 * The membership count is read with the project, so the header costs no
 * second request.
 */
type ProjectWithCounts = Prisma.research_projectsGetPayload<{
  include: { _count: { select: { project_members: true } } };
}>;

/**
 * The leader rows a project read carries.
 *
 * Leadership lives in the membership table, so a project read has to
 * carry its leader rows with it — otherwise the response would cost a
 * second request per project.
 */
const projectLeadInclude = {
  where: { membership_role: ProjectMemberRole.PROJECT_LEADER },
  orderBy: [{ joined_at: 'asc' as const }, { user_id: 'asc' as const }],
  include: { users: { select: { full_name: true } } },
};

/**
 * The project row with the counts, the group's name and its leaders.
 *
 * The group's name is read with the project, so a list of projects
 * renders without a request per card. The leaders are read with it too:
 * leadership lives in the membership table, so the response cannot be
 * built without them.
 */
type ProjectWithDisplay = Prisma.research_projectsGetPayload<{
  include: {
    _count: { select: { project_members: true } };
    research_groups: { select: { name: true } };
    project_members: typeof projectLeadInclude;
  };
}>;

/**
 * A project membership row with the name of its holder.
 *
 * The join to the account row is what makes the roster renderable: the
 * membership table holds the relation and the role, and the name of the
 * person lives on the account.
 */
type MemberRow = Prisma.project_membersGetPayload<{
  include: {
    users: {
      include: { researcher_profiles: true };
    };
  };
}>;

/**
 * Service listing and curating the research projects the caller may post
 * into.
 *
 * A project is a container of its own: the project lead and the leads of
 * the parent group decide who may read the works posted into it. The
 * poster keeps the right to edit the content.
 *
 * The list is scoped to the caller on purpose. It exists so a composer
 * can offer the containers the caller can actually post into, and a
 * project the caller cannot post into is not one of them — the caller is
 * a project lead, a project member, or a member of the group that owns
 * the project. That triple is the reach rule, and it lives in
 * `project-reach.ts` so every method — and the output scope check —
 * reads the same one.
 */
@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly discovery: DiscoveryService,
    private readonly chatProvisioning: ChatProvisioningService,
    private readonly chatEvents: ChatRoomEventsService,
  ) {}

  /**
   * Lists the projects the caller may post a work into.
   *
   * A standalone project counts when the caller leads it or is one of its
   * members. A project inside a group also counts for the members of that
   * group, because a project post belongs to the whole group and the
   * group leads manage it too.
   */
  async findAll(
    query: ListResearchProjectsQueryDto,
    callerId: string,
  ): Promise<PaginatedResearchProjectsResponseDto> {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));
    const skip = (page - 1) * limit;

    const andConditions: Prisma.research_projectsWhereInput[] = [];

    if (query.search?.trim()) {
      const term = query.search.trim();
      andConditions.push({
        OR: [
          { title: { contains: term, mode: 'insensitive' } },
          { code: { contains: term, mode: 'insensitive' } },
        ],
      });
    }

    if (query.groupId) {
      andConditions.push({ group_id: query.groupId });
    }

    if (query.directionId) {
      andConditions.push({ direction_id: query.directionId });
    }

    if (query.relation === 'LEAD') {
      andConditions.push({
        project_members: {
          some: { user_id: callerId, membership_role: 'PROJECT_LEADER' },
        },
      });
    } else if (query.relation === 'MEMBER') {
      andConditions.push({
        project_members: { some: { user_id: callerId } },
      });
    }

    if (query.status) {
      andConditions.push({ status: query.status });
    }

    if (query.isActive !== undefined) {
      andConditions.push(
        query.isActive ? { archived_at: null } : { archived_at: { not: null } },
      );
    }

    const where: Prisma.research_projectsWhereInput = {
      AND: [
        reachableProjectsWhere(callerId),
        // An archived project is not somewhere to post. The exception is
        // the lead, who may still see the project they run.
        {
          OR: [
            { archived_at: null },
            {
              project_members: {
                some: { user_id: callerId, membership_role: 'PROJECT_LEADER' },
              },
            },
          ],
        },
        // A cancelled project is not somewhere to post either: the work it
        // held is over, so offering it as a container would let a poster
        // file into a project nobody runs any more. An explicit status
        // filter is honoured, so a caller who asks for CANCELLED still
        // gets those rows.
        ...(query.status ? [] : [{ status: { not: ProjectStatus.CANCELLED } }]),
        ...andConditions,
      ],
    };

    const [total, rows] = await Promise.all([
      this.prisma.research_projects.count({ where }),
      this.prisma.research_projects.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ archived_at: 'asc' }, { created_at: 'desc' }],
        include: {
          _count: { select: { project_members: true } },
          research_groups: { select: { name: true } },
          project_members: projectLeadInclude,
        },
      }),
    ]);

    const items = rows.map((row) => this.mapToResponse(row, callerId));

    return {
      items,
      meta: buildPaginationMeta({ page, limit }, items.length, total),
    };
  }

  /**
   * Retrieves a single project the caller may post into.
   *
   * Throws `404 project_not_found` when the project does not exist and
   * `403 project_access_denied` when the caller cannot reach it.
   */
  async findOne(
    projectId: string,
    callerId: string,
  ): Promise<ResearchProjectResponseDto> {
    const project = await this.prisma.research_projects.findUnique({
      where: { id: projectId },
      include: {
        _count: { select: { project_members: true } },
        research_groups: { select: { name: true } },
        project_members: projectLeadInclude,
      },
    });

    if (!project) {
      throw new CodedHttpException(
        domainErrorCodes.projects.projectNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    if (!(await this.canReach(projectId, callerId))) {
      throw new CodedHttpException(
        domainErrorCodes.projects.projectAccessDenied,
        HttpStatus.FORBIDDEN,
      );
    }

    return this.mapToResponse(project, callerId);
  }

  /**
   * Creates a research project.
   *
   * The caller becomes the lead: a project always has one, and the
   * creator is the only person who can be assumed to be running it.
   *
   * A duplicate code is a `409 project_code_already_exists`, and a group
   * that does not exist is a `400 project_group_invalid`.
   */
  async create(
    dto: CreateResearchProjectDto,
    callerId: string,
  ): Promise<ResearchProjectResponseDto> {
    const code = dto.code?.trim() ? dto.code.trim() : null;

    if (code) {
      const existing = await this.prisma.research_projects.findFirst({
        where: { code: { equals: code, mode: 'insensitive' } },
        select: { id: true },
      });

      if (existing) {
        throw new CodedHttpException(
          domainErrorCodes.projects.projectCodeAlreadyExists,
          HttpStatus.CONFLICT,
        );
      }
    }

    const groupId = dto.groupId ?? null;

    if (groupId) {
      const group = await this.prisma.research_groups.findUnique({
        where: { id: groupId },
        select: { id: true },
      });

      if (!group) {
        throw new CodedHttpException(
          domainErrorCodes.projects.projectGroupInvalid,
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    if (dto.directionId && !groupId) {
      // A direction belongs to a group, so a direction without a group
      // cannot point anywhere.
      throw new CodedHttpException(
        domainErrorCodes.projects.projectGroupInvalid,
        HttpStatus.BAD_REQUEST,
      );
    }

    if (dto.directionId && groupId) {
      await this.requireDirectionOfGroup(this.prisma, groupId, dto.directionId);
    }

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const project = await tx.research_projects.create({
          data: {
            code,
            title: dto.title.trim(),
            description: dto.description?.trim()
              ? dto.description.trim()
              : null,
            project_type: dto.projectType,
            group_id: groupId,
            direction_id: dto.directionId ?? null,
            funding_source: dto.fundingSource ?? null,
            budget_amount:
              dto.budgetAmount === undefined || dto.budgetAmount === null
                ? null
                : new Prisma.Decimal(dto.budgetAmount),
            start_date: dto.startDate ? new Date(dto.startDate) : null,
            end_date: dto.endDate ? new Date(dto.endDate) : null,
            status: dto.status ?? ProjectStatus.PROPOSAL_DRAFT,
            // Leadership lives in the membership table, so the creator is
            // written as the project's first leader in the same statement.
            // The contribution role is the closest neutral one.
            project_members: {
              create: {
                user_id: callerId,
                role: ExpectedRoleType.CO_PI,
                membership_role: ProjectMemberRole.PROJECT_LEADER,
              },
            },
          },
          include: {
            _count: { select: { project_members: true } },
            research_groups: { select: { name: true } },
            project_members: projectLeadInclude,
          },
        });

        // The project's chat room is provisioned in the same transaction
        // as the project, so a project never exists without its room and a
        // failed room rolls the project back. The creator is the only
        // member at creation, so they are the room's owner.
        await this.chatProvisioning.ensureScopeConversation(tx, {
          scope: 'PROJECT',
          scopeId: project.id,
          title: `Project: ${project.title}`,
          ownerIds: [callerId],
          memberIds: [],
        });

        return project;
      });

      return this.mapToResponse(created, callerId);
    } catch (error) {
      this.rethrowProjectConstraintError(error);
      throw error;
    }
  }

  /**
   * Updates a research project.
   *
   * Only the lead may edit the project: the lead runs it, and the people
   * who work in it do not get to rename or re-scope it.
   */
  async update(
    projectId: string,
    dto: UpdateResearchProjectDto,
    callerId: string,
  ): Promise<ResearchProjectResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const project = await this.requireProject(tx, projectId);

      await this.requireLead(tx, projectId, callerId);

      const data: Prisma.research_projectsUncheckedUpdateInput = {};

      if (dto.code !== undefined) {
        const code = dto.code?.trim() ? dto.code.trim() : null;

        if (code) {
          const conflict = await tx.research_projects.findFirst({
            where: {
              id: { not: projectId },
              code: { equals: code, mode: 'insensitive' },
            },
            select: { id: true },
          });

          if (conflict) {
            throw new CodedHttpException(
              domainErrorCodes.projects.projectCodeAlreadyExists,
              HttpStatus.CONFLICT,
            );
          }
        }

        data.code = code;
      }

      if (dto.title !== undefined) {
        data.title = dto.title.trim();
      }

      if (dto.description !== undefined) {
        data.description = dto.description?.trim()
          ? dto.description.trim()
          : null;
      }

      if (dto.projectType !== undefined) {
        data.project_type = dto.projectType;
      }

      // The direction is bound to the group by a composite key, so the
      // pair has to agree before the write is attempted. The group in
      // play is the one being written, or the one already on the project.
      let effectiveGroupId: string | null = project.group_id;

      if (dto.groupId !== undefined) {
        const groupId = dto.groupId ?? null;

        if (groupId) {
          const group = await tx.research_groups.findUnique({
            where: { id: groupId },
            select: { id: true },
          });

          if (!group) {
            throw new CodedHttpException(
              domainErrorCodes.projects.projectGroupInvalid,
              HttpStatus.BAD_REQUEST,
            );
          }
        }

        data.group_id = groupId;
        effectiveGroupId = groupId;
      }

      if (dto.directionId !== undefined) {
        if (dto.directionId) {
          await this.requireDirectionOfGroup(
            tx,
            effectiveGroupId,
            dto.directionId,
          );
        }

        data.direction_id = dto.directionId ?? null;
      }

      if (dto.fundingSource !== undefined) {
        data.funding_source = dto.fundingSource ?? null;
      }

      if (dto.budgetAmount !== undefined) {
        data.budget_amount =
          dto.budgetAmount === null
            ? null
            : new Prisma.Decimal(dto.budgetAmount);
      }

      if (dto.startDate !== undefined) {
        data.start_date = dto.startDate ? new Date(dto.startDate) : null;
      }

      if (dto.endDate !== undefined) {
        data.end_date = dto.endDate ? new Date(dto.endDate) : null;
      }

      if (dto.status !== undefined) {
        data.status = dto.status;
      }

      try {
        const updated = await tx.research_projects.update({
          where: { id: projectId },
          data,
          include: {
            _count: { select: { project_members: true } },
            research_groups: { select: { name: true } },
            project_members: projectLeadInclude,
          },
        });

        return this.mapToResponse(updated, callerId);
      } catch (error) {
        this.rethrowProjectConstraintError(error);
        throw error;
      }
    });
  }

  /**
   * Archives a research project.
   *
   * The row and its milestones stay: an archived project is retained, it
   * is just no longer somewhere to post. The archive stamp is what the
   * project list reads to keep it out of the container list, so the same
   * rule that hides it from a poster hides it from the board.
   */
  async archive(
    projectId: string,
    callerId: string,
  ): Promise<ResearchProjectResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const project = await this.requireProject(tx, projectId);

      await this.requireLead(tx, projectId, callerId);

      const updated = await tx.research_projects.update({
        where: { id: projectId },
        data: { archived_at: project.archived_at ?? new Date() },
        include: {
          _count: { select: { project_members: true } },
          research_groups: { select: { name: true } },
          project_members: projectLeadInclude,
        },
      });

      // Archiving the project archives its chat room in the same
      // transaction: an archived project keeps its room and messages but
      // leaves the active conversation lists, the same way the project
      // leaves the container list.
      await this.chatProvisioning.archiveScopeConversation(
        tx,
        'PROJECT',
        projectId,
      );

      return this.mapToResponse(updated, callerId);
    });
  }

  /**
   * Lists the members of a project.
   *
   * The roster is readable by anyone who reaches the project, because the
   * board shows who is on the hook for what.
   */
  async findMembers(
    projectId: string,
    callerId: string,
  ): Promise<ProjectMemberResponseDto[]> {
    await this.requireReachable(projectId, callerId);

    const rows = await this.prisma.project_members.findMany({
      where: { project_id: projectId },
      orderBy: [{ joined_at: 'asc' }, { user_id: 'asc' }],
      include: { users: { include: { researcher_profiles: true } } },
    });

    return rows.map((row) => this.mapMember(row));
  }

  /**
   * Lists the people who could be added to this project.
   *
   * Only the project lead may look: the picker feeds a write, and the
   * write is the lead's to make.
   *
   * The people are read from the search index, so the picker offers the
   * same researchers the discovery search finds by name.
   *
   * Every member of the project is left out — the membership table has no
   * archive column, so every row of it is an active membership.
   */
  async findMemberCandidates(
    projectId: string,
    query: UserCandidateQueryDto,
    callerId: string,
  ): Promise<PaginatedUserCandidatesResponseDto> {
    const memberIds = await this.prisma.$transaction(async (tx) => {
      await this.requireProject(tx, projectId);

      await this.requireLead(tx, projectId, callerId);

      // Every row of `project_members` is an active membership — the
      // table has no archive column — so every one of them is left out.
      const members = await tx.project_members.findMany({
        where: { project_id: projectId },
        select: { user_id: true },
      });

      return members.map((member) => member.user_id);
    });

    return this.discovery.findUserCandidates(callerId, query, memberIds);
  }

  /**
   * Adds a person to a project.
   *
   * Only the lead may add people: the membership decides who may see the
   * project, so the lead decides it.
   */
  async addMember(
    projectId: string,
    dto: AddProjectMemberDto,
    callerId: string,
  ): Promise<ProjectMemberResponseDto> {
    // The room is announced after the transaction commits: a socket event
    // emitted from inside one would fire even if the membership rolls back.
    let chatConversationId: string | null = null;
    const response = await this.prisma.$transaction(async (tx) => {
      await this.requireProject(tx, projectId);

      await this.requireLead(tx, projectId, callerId);

      const user = await tx.users.findUnique({
        where: { id: dto.userId },
        select: { id: true },
      });

      if (!user) {
        throw new CodedHttpException(
          domainErrorCodes.projects.projectMemberNotFound,
          HttpStatus.NOT_FOUND,
        );
      }

      const existing = await tx.project_members.findUnique({
        where: {
          project_id_user_id: { project_id: projectId, user_id: dto.userId },
        },
      });

      if (existing) {
        throw new CodedHttpException(
          domainErrorCodes.projects.projectMemberAlreadyExists,
          HttpStatus.CONFLICT,
        );
      }

      const row = await tx.project_members.create({
        data: {
          project_id: projectId,
          user_id: dto.userId,
          role: dto.role,
          membership_role: dto.membershipRole ?? ProjectMemberRole.MEMBER,
        },
        include: { users: { include: { researcher_profiles: true } } },
      });

      // The membership and the chat participant commit together: a member
      // who can read the project is a member of its room. A project leader
      // is the room's owner, so the role is promoted right after the row
      // exists.
      await this.chatProvisioning.addParticipant(
        tx,
        'PROJECT',
        projectId,
        dto.userId,
      );
      if (dto.membershipRole === ProjectMemberRole.PROJECT_LEADER) {
        await this.chatProvisioning.setRole(
          tx,
          'PROJECT',
          projectId,
          dto.userId,
          'OWNER',
        );
      }

      // The notification links to the room as well as the project, so a
      // recipient lands in the conversation the membership just granted.
      chatConversationId = await this.chatProvisioning.conversationIdFor(
        tx,
        'PROJECT',
        projectId,
      );
      await stageNotificationEvent(tx, {
        // The join timestamp makes the key unique per membership: a person
        // removed and re-added gets a fresh event, a retried add does not.
        key: `project-member-added:${projectId}:${dto.userId}:${row.joined_at.toISOString()}`,
        type: 'PROJECT_MEMBER_ADDED',
        actorId: callerId,
        subjectType: 'PROJECT',
        subjectId: projectId,
        payload: {
          recipientId: dto.userId,
          link: `/projects/${projectId}`,
          ...(chatConversationId ? { chatConversationId } : {}),
        },
      });

      return this.mapMember(row);
    });

    // Now that the membership is committed, the new member's sockets join
    // the room and their conversation list learns about it.
    if (chatConversationId) {
      this.chatEvents.announceMemberAdded(dto.userId, chatConversationId);
    }

    return response;
  }

  /**
   * Changes the role a person plays in a project.
   */
  async updateMember(
    projectId: string,
    userId: string,
    dto: UpdateProjectMemberDto,
    callerId: string,
  ): Promise<ProjectMemberResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      await this.requireProject(tx, projectId);

      await this.requireLead(tx, projectId, callerId);

      const existing = await tx.project_members.findUnique({
        where: {
          project_id_user_id: { project_id: projectId, user_id: userId },
        },
      });

      if (!existing) {
        throw new CodedHttpException(
          domainErrorCodes.projects.projectMemberNotFound,
          HttpStatus.NOT_FOUND,
        );
      }

      // Demoting the last leader would leave the project without anyone
      // who may curate it, so it is refused.
      if (
        dto.membershipRole !== undefined &&
        dto.membershipRole !== ProjectMemberRole.PROJECT_LEADER &&
        existing.membership_role === ProjectMemberRole.PROJECT_LEADER
      ) {
        await this.requireAnotherLeader(tx, projectId, userId);
      }

      const row = await tx.project_members.update({
        where: {
          project_id_user_id: { project_id: projectId, user_id: userId },
        },
        data: {
          role: dto.role,
          ...(dto.membershipRole !== undefined
            ? { membership_role: dto.membershipRole }
            : {}),
        },
        include: { users: { include: { researcher_profiles: true } } },
      });

      // The chat role mirrors the membership role in the same transaction:
      // a project leader is an owner of the room, a member is a member. The
      // last-leader guard above already refused the one demotion the room
      // would refuse (its last owner), so this cannot throw for that case.
      if (dto.membershipRole !== undefined) {
        await this.chatProvisioning.setRole(
          tx,
          'PROJECT',
          projectId,
          userId,
          dto.membershipRole === ProjectMemberRole.PROJECT_LEADER
            ? 'OWNER'
            : 'MEMBER',
        );
      }

      return this.mapMember(row);
    });
  }

  /**
   * Removes a person from a project.
   *
   * The membership row is deleted rather than archived: a project
   * membership has no lifecycle of its own, and a person who comes back
   * is added again with a fresh role.
   */
  async removeMember(
    projectId: string,
    userId: string,
    callerId: string,
  ): Promise<ProjectMemberResponseDto> {
    // Announced after commit, like the add: the removed member's sockets
    // leave the room once the membership is really gone.
    let chatConversationId: string | null = null;
    const response = await this.prisma.$transaction(async (tx) => {
      await this.requireProject(tx, projectId);

      await this.requireLead(tx, projectId, callerId);

      const existing = await tx.project_members.findUnique({
        where: {
          project_id_user_id: { project_id: projectId, user_id: userId },
        },
        include: { users: { include: { researcher_profiles: true } } },
      });

      if (!existing) {
        throw new CodedHttpException(
          domainErrorCodes.projects.projectMemberNotFound,
          HttpStatus.NOT_FOUND,
        );
      }

      // Removing the last leader would leave the project without anyone
      // who may curate it, so it is refused.
      if (existing.membership_role === ProjectMemberRole.PROJECT_LEADER) {
        await this.requireAnotherLeader(tx, projectId, userId);
      }

      const removed = await tx.project_members.delete({
        where: {
          project_id_user_id: { project_id: projectId, user_id: userId },
        },
        include: { users: { include: { researcher_profiles: true } } },
      });

      // The chat participant goes with the membership. The last-leader guard
      // above already refused the only case removeParticipant would refuse
      // (the last leader), so this cannot throw for a leader; a plain member
      // is never the room's last owner.
      await this.chatProvisioning.removeParticipant(
        tx,
        'PROJECT',
        projectId,
        userId,
      );

      chatConversationId = await this.chatProvisioning.conversationIdFor(
        tx,
        'PROJECT',
        projectId,
      );
      await stageNotificationEvent(tx, {
        // The removal has no surviving row to stamp, so the event carries
        // the wall-clock time: every removal is a distinct event, and a
        // replayed transaction recomputes the same key only by chance —
        // which the ON CONFLICT DO NOTHING dedupe tolerates either way.
        key: `project-member-removed:${projectId}:${userId}:${new Date().toISOString()}`,
        type: 'PROJECT_MEMBER_REMOVED',
        actorId: callerId,
        subjectType: 'PROJECT',
        subjectId: projectId,
        payload: {
          recipientId: userId,
          link: `/projects/${projectId}`,
          ...(chatConversationId ? { chatConversationId } : {}),
        },
      });

      return this.mapMember(removed);
    });

    if (chatConversationId) {
      this.chatEvents.announceMemberRemoved(userId, chatConversationId);
    }

    return response;
  }

  /**
   * Whether the caller reaches the project by any of the three ways.
   */
  async canReach(projectId: string, callerId: string): Promise<boolean> {
    const reach = await resolveProjectReach(this.prisma, projectId, callerId);

    return reach.canReach;
  }

  /**
   * Checks that a direction belongs to the group the project sits in.
   *
   * The database binds the pair with a composite foreign key, so a
   * direction of another group would fail the write with an opaque
   * constraint error. Checking it here answers the `400
   * project_group_invalid` the caller can actually act on.
   */
  private async requireDirectionOfGroup(
    client: ProjectClient,
    groupId: string | null | undefined,
    directionId: string,
  ): Promise<void> {
    if (!groupId) {
      throw new CodedHttpException(
        domainErrorCodes.projects.projectGroupInvalid,
        HttpStatus.BAD_REQUEST,
      );
    }

    const direction = await client.group_directions.findFirst({
      where: { id: directionId, group_id: groupId },
      select: { id: true },
    });

    if (!direction) {
      throw new CodedHttpException(
        domainErrorCodes.projects.projectGroupInvalid,
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  /**
   * The project row, or a 404.
   *
   * The client is the narrow one the callers have: a transaction client
   * inside a write and the module's own client outside one.
   */
  private async requireProject(
    tx: ProjectClient,
    projectId: string,
  ): Promise<ProjectRow> {
    const project = await tx.research_projects.findUnique({
      where: { id: projectId },
    });

    if (!project) {
      throw new CodedHttpException(
        domainErrorCodes.projects.projectNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    return project;
  }

  /**
   * The project row, or a 404, or a 403 for a caller who cannot reach it.
   */
  private async requireReachable(
    projectId: string,
    callerId: string,
  ): Promise<void> {
    const reach = await resolveProjectReach(this.prisma, projectId, callerId);

    if (!reach.projectExists) {
      throw new CodedHttpException(
        domainErrorCodes.projects.projectNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    if (!reach.canReach) {
      throw new CodedHttpException(
        domainErrorCodes.projects.projectAccessDenied,
        HttpStatus.FORBIDDEN,
      );
    }
  }

  /**
   * The caller, or a 403 for a caller who does not lead the project.
   *
   * The lead-only rule is the curation rule: the person who runs the
   * project decides who is in it and what it holds. Leadership lives in
   * the membership table, so the check reads a `PROJECT_LEADER` row for
   * the caller rather than a column on the project.
   */
  private async requireLead(
    tx: ProjectClient,
    projectId: string,
    callerId: string,
  ): Promise<void> {
    const leader = await tx.project_members.findFirst({
      where: {
        project_id: projectId,
        user_id: callerId,
        membership_role: ProjectMemberRole.PROJECT_LEADER,
      },
      select: { user_id: true },
    });

    if (!leader) {
      throw new CodedHttpException(
        domainErrorCodes.projects.projectLeadOnly,
        HttpStatus.FORBIDDEN,
      );
    }
  }

  /**
   * Refuses a write that would leave the project without a leader.
   *
   * A project always has somebody who may curate it, so the last leader
   * cannot be removed or demoted. A project with other leaders is left
   * alone — the rule is about the last one, not about every leader.
   */
  private async requireAnotherLeader(
    tx: ProjectClient,
    projectId: string,
    excludedUserId: string,
  ): Promise<void> {
    const others = await tx.project_members.count({
      where: {
        project_id: projectId,
        user_id: { not: excludedUserId },
        membership_role: ProjectMemberRole.PROJECT_LEADER,
      },
    });

    if (others === 0) {
      throw new CodedHttpException(
        domainErrorCodes.projects.projectLeadRemovalDenied,
        HttpStatus.CONFLICT,
      );
    }
  }

  /**
   * Maps a Prisma/PostgreSQL constraint failure onto a domain code.
   *
   * The unique index on the project code is the conflict the caller can
   * act on; the check constraints on the budget and the dates are the
   * values the database refuses.
   */
  private rethrowProjectConstraintError(error: unknown): void {
    if (error instanceof CodedHttpException) {
      throw error;
    }

    const failure = readDatabaseFailure(error);
    if (!failure) {
      return;
    }

    if (failure.prismaCode === 'P2002' || failure.sqlState === '23505') {
      throw new CodedHttpException(
        domainErrorCodes.projects.projectCodeAlreadyExists,
        HttpStatus.CONFLICT,
      );
    }

    if (failure.sqlState === CHECK_VIOLATION_SQL_STATE) {
      throw new CodedHttpException(
        domainErrorCodes.projects.projectGroupInvalid,
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  private mapToResponse(
    project: ProjectRow | ProjectWithCounts | ProjectWithDisplay,
    callerId: string,
  ): ResearchProjectResponseDto {
    const budget = 'budget_amount' in project ? project.budget_amount : null;
    const count = '_count' in project ? project._count.project_members : 0;
    const groupName =
      'research_groups' in project
        ? (project.research_groups?.name ?? null)
        : null;

    // Leadership lives in the membership table, so the leaders come with
    // the project. The primary leader is the first of them, because the
    // rows are read oldest first.
    const leaders = 'project_members' in project ? project.project_members : [];
    const leadIds = leaders.map((leader) => leader.user_id);
    const primary = leaders[0];

    // PostgreSQL returns a UUID in lower case, while the caller may send
    // the same UUID in upper case, so the comparison is made in one case.
    const caller = callerId.toLowerCase();

    return {
      id: project.id,
      code: project.code,
      title: project.title,
      description: project.description ?? null,
      projectType: project.project_type,
      groupId: project.group_id,
      groupName,
      leadId: primary?.user_id ?? '',
      leadName: primary?.users?.full_name ?? '',
      leadIds,
      status: project.status,
      isCallerLead: leadIds.some((id) => id.toLowerCase() === caller),
      directionId: project.direction_id,
      fundingSource: project.funding_source,
      budgetAmount: budget === null ? null : Number(budget.toString()),
      startDate: toDateOnly(project.start_date),
      endDate: toDateOnly(project.end_date),
      memberCount: count,
      archivedAt: project.archived_at?.toISOString() ?? null,
    };
  }

  /**
   * Maps a membership row onto the roster payload.
   *
   * The display fields come off the joined account row. The profile row
   * is optional, so the avatar falls back to `null` rather than failing
   * the whole roster.
   */
  private mapMember(row: MemberRow): ProjectMemberResponseDto {
    const profile = row.users?.researcher_profiles ?? null;

    return {
      projectId: row.project_id,
      userId: row.user_id,
      role: row.role,
      membershipRole: row.membership_role,
      joinedAt: row.joined_at.toISOString(),
      fullName: row.users?.full_name ?? '',
      email: row.users?.email ?? '',
      departmentUnit: row.users?.department_unit ?? '',
      avatarUrl: avatarUrlFor(row.user_id, profile?.avatar_storage_key),
    };
  }
}
