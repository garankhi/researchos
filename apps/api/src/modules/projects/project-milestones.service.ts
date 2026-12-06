import { HttpStatus, Injectable } from '@nestjs/common';
import {
  MilestoneStage,
  MilestoneStatus,
  Prisma,
  PrismaService,
  ProjectMemberRole,
} from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import {
  CHECK_VIOLATION_SQL_STATE,
  readDatabaseFailure,
} from '../../common/errors/database-errors.js';
import { CodedHttpException } from '../../common/errors/error-codes.js';
import type {
  CreateProjectMilestoneDto,
  MoveProjectMilestoneDto,
  ProjectMilestoneResponseDto,
  UpdateProjectMilestoneDto,
} from './dto/project-milestone.dto.js';
import { isStageChangeAllowed } from './project-milestone-stage.js';
import { toDateOnly } from './project-date.js';
import { resolveProjectReach } from './project-reach.js';

type MilestoneRow = Prisma.project_milestonesGetPayload<Record<string, never>>;

/**
 * Service owning the milestone board of a project.
 *
 * A board is one screen rather than a paginated list, so it is read in a
 * single query and ordered by `(stage, position, id)` — the column, then
 * the slot, then the id so two cards that share a slot keep a stable
 * order.
 *
 * The permission split is the reach rule from RES-213: reaching the
 * project lets a person read the board and move a card, and leading it
 * lets them create, delete and curate. A milestone's health is a
 * self-report — the researcher says the work is delayed — and no AI
 * inference is involved anywhere on this board.
 */
@Injectable()
export class ProjectMilestonesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Reads the whole board of a project.
   *
   * The board is not paginated: a project has a handful of milestones,
   * and a screen that shows half a board is a screen nobody trusts.
   */
  async findAll(
    projectId: string,
    callerId: string,
  ): Promise<ProjectMilestoneResponseDto[]> {
    await this.requireReachable(projectId, callerId);

    const rows = await this.prisma.project_milestones.findMany({
      where: { project_id: projectId },
      orderBy: [{ stage: 'asc' }, { position: 'asc' }, { id: 'asc' }],
    });

    return rows.map((row) => this.mapToResponse(row));
  }

  /**
   * Creates a milestone.
   *
   * Only the project lead may add a card: the board is the project's own
   * statement of where it stands, and the lead curates it.
   */
  async create(
    projectId: string,
    dto: CreateProjectMilestoneDto,
    callerId: string,
  ): Promise<ProjectMilestoneResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      await this.requireLead(tx, projectId, callerId);

      const position = await this.nextPosition(tx, projectId, dto.stage);

      const row = await tx.project_milestones.create({
        data: {
          project_id: projectId,
          title: dto.title.trim(),
          due_date: new Date(dto.dueDate),
          stage: dto.stage,
          status: dto.status ?? MilestoneStatus.ON_TRACK,
          owner_id: dto.ownerId ?? null,
          notes: dto.notes ?? null,
          position,
        },
      });

      return this.mapToResponse(row);
    });
  }

  /**
   * Edits a milestone.
   *
   * Any member of the project may edit one: the title, the due date, the
   * notes, the health and the owner are all self-reported facts, and the
   * researcher who does the work is the one who knows them.
   */
  async update(
    projectId: string,
    milestoneId: string,
    dto: UpdateProjectMilestoneDto,
    callerId: string,
  ): Promise<ProjectMilestoneResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      await this.requireReachable(projectId, callerId);

      const milestone = await this.requireMilestone(tx, projectId, milestoneId);

      const data: Prisma.project_milestonesUncheckedUpdateInput = {};

      if (dto.title !== undefined) {
        data.title = dto.title.trim();
      }

      if (dto.dueDate !== undefined) {
        data.due_date = new Date(dto.dueDate);
      }

      if (dto.status !== undefined) {
        data.status = dto.status;
      }

      if (dto.ownerId !== undefined) {
        data.owner_id = dto.ownerId ?? null;
      }

      if (dto.notes !== undefined) {
        data.notes = dto.notes ?? null;
      }

      const updated = await tx.project_milestones.update({
        where: { id: milestone.id },
        data,
      });

      return this.mapToResponse(updated);
    });
  }

  /**
   * Deletes a milestone.
   *
   * Only the lead may delete one: the board is curated, and a card that
   * was wrong is removed rather than left behind.
   */
  async remove(
    projectId: string,
    milestoneId: string,
    callerId: string,
  ): Promise<ProjectMilestoneResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      await this.requireLead(tx, projectId, callerId);

      const milestone = await this.requireMilestone(tx, projectId, milestoneId);

      const removed = await tx.project_milestones.delete({
        where: { id: milestone.id },
      });

      return this.mapToResponse(removed);
    });
  }

  /**
   * Moves a milestone to another column and slot.
   *
   * The move recomputes the ordering of the affected columns in one
   * transaction: the card leaves its old slot, the cards behind it move
   * up, and the card lands in the requested slot of the target column.
   * A plain edit never accepts a position, so the ordering can never be
   * half applied.
   *
   * A stage may advance by one column and never moves backwards. The
   * database enforces the same rule through a trigger, so this check and
   * the trigger have to agree — the trigger raises `23514` with the
   * message `project_milestone_stage_invalid: ...`, and that failure is
   * mapped onto the same code here.
   */
  async move(
    projectId: string,
    milestoneId: string,
    dto: MoveProjectMilestoneDto,
    callerId: string,
  ): Promise<ProjectMilestoneResponseDto> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.requireReachable(projectId, callerId);
        await this.requireNotArchived(tx, projectId);

        const milestone = await this.requireMilestone(
          tx,
          projectId,
          milestoneId,
        );

        if (!isStageChangeAllowed(milestone.stage, dto.stage)) {
          throw new CodedHttpException(
            domainErrorCodes.projects.projectMilestoneStageInvalid,
            HttpStatus.BAD_REQUEST,
          );
        }

        const moved = await this.reorderColumn(tx, projectId, milestone, dto);

        return this.mapToResponse(moved);
      });
    } catch (error) {
      this.rethrowStageFailure(error);
      throw error;
    }
  }

  /**
   * Rewrites the ordering of the two columns a move touches.
   *
   * The old column loses the card and closes the gap behind it; the new
   * column opens a gap at the requested slot and the card takes it. Both
   * columns are rewritten inside the caller's transaction, so the board is
   * never observed half-reordered.
   *
   * Returns the card at its new slot, so the caller answers with the
   * board's own state rather than with a guess about it.
   */
  private async reorderColumn(
    tx: Prisma.TransactionClient,
    projectId: string,
    milestone: MilestoneRow,
    dto: MoveProjectMilestoneDto,
  ): Promise<MilestoneRow> {
    const target = Math.max(0, dto.position);

    if (milestone.stage !== dto.stage) {
      const source = await tx.project_milestones.findMany({
        where: { project_id: projectId, stage: milestone.stage },
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
      });

      const remaining = source.filter((row) => row.id !== milestone.id);

      for (const [index, row] of remaining.entries()) {
        await tx.project_milestones.update({
          where: { id: row.id },
          data: { position: index },
        });
      }
    }

    const targetColumn = await tx.project_milestones.findMany({
      where: {
        project_id: projectId,
        stage: dto.stage,
        ...(milestone.stage === dto.stage ? { id: { not: milestone.id } } : {}),
      },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
    });

    const slot = Math.min(target, targetColumn.length);

    for (const [index, row] of targetColumn.entries()) {
      const position = index < slot ? index : index + 1;

      if (row.position !== position) {
        await tx.project_milestones.update({
          where: { id: row.id },
          data: { position },
        });
      }
    }

    await tx.project_milestones.update({
      where: { id: milestone.id },
      data: { stage: dto.stage, position: slot },
    });

    return {
      ...milestone,
      stage: dto.stage,
      position: slot,
    };
  }

  /**
   * The slot a new card takes in its column.
   *
   * A new card lands at the end of its column, so creating a card never
   * silently reorders the ones that are already there.
   */
  private async nextPosition(
    tx: Prisma.TransactionClient,
    projectId: string,
    stage: MilestoneStage,
  ): Promise<number> {
    const last = await tx.project_milestones.findFirst({
      where: { project_id: projectId, stage },
      orderBy: [{ position: 'desc' }],
      select: { position: true },
    });

    return (last?.position ?? -1) + 1;
  }

  /**
   * The milestone, or a 404.
   *
   * The milestone is looked up inside its project, so a milestone id from
   * another project is simply not found here.
   */
  private async requireMilestone(
    tx: Prisma.TransactionClient,
    projectId: string,
    milestoneId: string,
  ): Promise<MilestoneRow> {
    const milestone = await tx.project_milestones.findFirst({
      where: { id: milestoneId, project_id: projectId },
    });

    if (!milestone) {
      throw new CodedHttpException(
        domainErrorCodes.projects.projectMilestoneNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    return milestone;
  }

  /**
   * The project, or a 404, or a 403 for a caller who cannot reach it.
   *
   * The reach is the triple of RES-213: the lead, a project member, and
   * a member of the group that owns the project.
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
   * The project, or a 404, or a 403 for a caller who does not lead it.
   */
  private async requireLead(
    tx: Prisma.TransactionClient,
    projectId: string,
    callerId: string,
  ): Promise<void> {
    const project = await tx.research_projects.findUnique({
      where: { id: projectId },
      select: { id: true, archived_at: true },
    });

    if (!project) {
      throw new CodedHttpException(
        domainErrorCodes.projects.projectNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    // Leadership lives in the membership table, so the check reads a
    // `PROJECT_LEADER` row for the caller rather than a column.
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
        domainErrorCodes.projects.projectMilestoneNotManageable,
        HttpStatus.FORBIDDEN,
      );
    }

    if (project.archived_at) {
      // An archived project is not somewhere to post, and its milestones
      // are not somewhere to curate.
      throw new CodedHttpException(
        domainErrorCodes.projects.projectArchived,
        HttpStatus.CONFLICT,
      );
    }
  }

  /**
   * Refuses a write on an archived project.
   *
   * The board of an archived project is frozen: its milestones are kept,
   * but they are not somewhere to move.
   */
  private async requireNotArchived(
    tx: Prisma.TransactionClient,
    projectId: string,
  ): Promise<void> {
    const project = await tx.research_projects.findUnique({
      where: { id: projectId },
      select: { archived_at: true },
    });

    if (project?.archived_at) {
      throw new CodedHttpException(
        domainErrorCodes.projects.projectArchived,
        HttpStatus.CONFLICT,
      );
    }
  }

  /**
   * Maps the database's own stage guard onto the domain code.
   *
   * The trigger raises `23514` with the message
   * `project_milestone_stage_invalid: ...`. The API answers with the same
   * code the pre-check raises, so a client cannot tell which of the two
   * caught the move — and the client does not have to.
   */
  private rethrowStageFailure(error: unknown): void {
    if (error instanceof CodedHttpException) {
      throw error;
    }

    const failure = readDatabaseFailure(error);
    if (!failure) {
      return;
    }

    if (
      failure.sqlState === CHECK_VIOLATION_SQL_STATE &&
      failure.message.includes('project_milestone_stage_invalid')
    ) {
      throw new CodedHttpException(
        domainErrorCodes.projects.projectMilestoneStageInvalid,
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  private mapToResponse(row: MilestoneRow): ProjectMilestoneResponseDto {
    return {
      id: row.id,
      projectId: row.project_id,
      title: row.title,
      dueDate: toDateOnly(row.due_date) ?? '',
      notes: row.notes ?? null,
      stage: row.stage,
      status: row.status,
      ownerId: row.owner_id ?? null,
      position: row.position,
    };
  }
}
