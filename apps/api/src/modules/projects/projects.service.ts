import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, PrismaService, ProjectStatus } from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import { buildPaginationMeta } from '../../common/dto/pagination.dto.js';
import {
  CHECK_VIOLATION_SQL_STATE,
  readDatabaseFailure,
} from '../../common/errors/database-errors.js';
import { CodedHttpException } from '../../common/errors/error-codes.js';
import { avatarUrlFor } from '../profiles/avatar-url.js';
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
 * The project row with the counts and the display names.
 *
 * The lead's name and the group's name are read with the project, so a
 * list of projects renders without a request per card.
 */
type ProjectWithDisplay = Prisma.research_projectsGetPayload<{
  include: {
    _count: { select: { project_members: true } };
    users: { select: { full_name: true } };
    research_groups: { select: { name: true } };
  };
}>;

/**
 * The display fields of a project member.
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
  constructor(private readonly prisma: PrismaService) {}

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
      andConditions.push({ lead_id: callerId });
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
          OR: [{ archived_at: null }, { lead_id: callerId }],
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
          users: { select: { full_name: true } },
          research_groups: { select: { name: true } },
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
        users: { select: { full_name: true } },
        research_groups: { select: { name: true } },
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
      const created = await this.prisma.research_projects.create({
        data: {
          code,
          title: dto.title.trim(),
          description: dto.description?.trim() ? dto.description.trim() : null,
          project_type: dto.projectType,
          group_id: groupId,
          direction_id: dto.directionId ?? null,
          lead_id: callerId,
          funding_source: dto.fundingSource ?? null,
          budget_amount:
            dto.budgetAmount === undefined || dto.budgetAmount === null
              ? null
              : new Prisma.Decimal(dto.budgetAmount),
          start_date: dto.startDate ? new Date(dto.startDate) : null,
          end_date: dto.endDate ? new Date(dto.endDate) : null,
          status: dto.status ?? ProjectStatus.PROPOSAL_DRAFT,
        },
        include: {
          _count: { select: { project_members: true } },
          users: { select: { full_name: true } },
          research_groups: { select: { name: true } },
        },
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

      this.requireLead(project, callerId);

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
            users: { select: { full_name: true } },
            research_groups: { select: { name: true } },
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

      this.requireLead(project, callerId);

      const updated = await tx.research_projects.update({
        where: { id: projectId },
        data: { archived_at: project.archived_at ?? new Date() },
        include: {
          _count: { select: { project_members: true } },
          users: { select: { full_name: true } },
          research_groups: { select: { name: true } },
        },
      });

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
    return this.prisma.$transaction(async (tx) => {
      const project = await this.requireProject(tx, projectId);

      this.requireLead(project, callerId);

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
        },
        include: { users: { include: { researcher_profiles: true } } },
      });

      return this.mapMember(row);
    });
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
      const project = await this.requireProject(tx, projectId);

      this.requireLead(project, callerId);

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

      const row = await tx.project_members.update({
        where: {
          project_id_user_id: { project_id: projectId, user_id: userId },
        },
        data: { role: dto.role },
        include: { users: { include: { researcher_profiles: true } } },
      });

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
    return this.prisma.$transaction(async (tx) => {
      const project = await this.requireProject(tx, projectId);

      this.requireLead(project, callerId);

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

      const removed = await tx.project_members.delete({
        where: {
          project_id_user_id: { project_id: projectId, user_id: userId },
        },
        include: { users: { include: { researcher_profiles: true } } },
      });

      return this.mapMember(removed);
    });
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
   * The project row, or a 403 for a caller who does not lead it.
   *
   * The lead-only rule is the curation rule: the person who runs the
   * project decides who is in it and what it holds.
   */
  private requireLead(project: ProjectRow, callerId: string): void {
    if (project.lead_id !== callerId) {
      throw new CodedHttpException(
        domainErrorCodes.projects.projectLeadOnly,
        HttpStatus.FORBIDDEN,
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
    const leadName =
      'users' in project ? (project.users ? project.users.full_name : '') : '';
    const groupName =
      'research_groups' in project
        ? (project.research_groups?.name ?? null)
        : null;

    return {
      id: project.id,
      code: project.code,
      title: project.title,
      description: project.description ?? null,
      projectType: project.project_type,
      groupId: project.group_id,
      groupName,
      leadId: project.lead_id,
      leadName,
      status: project.status,
      isCallerLead: project.lead_id === callerId,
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
      joinedAt: row.joined_at.toISOString(),
      fullName: row.users?.full_name ?? '',
      email: row.users?.email ?? '',
      departmentUnit: row.users?.department_unit ?? '',
      avatarUrl: avatarUrlFor(row.user_id, profile?.avatar_storage_key),
    };
  }
}
