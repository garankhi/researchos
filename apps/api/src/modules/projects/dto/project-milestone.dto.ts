import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MilestoneStage, MilestoneStatus } from '@researchos/database';
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { trimText } from '../../../common/dto/submitted-value.js';

/**
 * Payload for creating a milestone on a project board.
 *
 * A milestone carries no position: the order inside a stage column is
 * decided by the board, not by the client. Only the move action sets a
 * position, and it does so for the whole affected column at once, so the
 * ordering can never be half applied.
 */
export class CreateProjectMilestoneDto {
  @ApiProperty({
    description: 'Title of the milestone.',
    example: 'Submit the ethics application',
    maxLength: 255,
  })
  @Transform(trimText)
  @IsString({ message: 'project_milestone_title_required' })
  @IsNotEmpty({ message: 'project_milestone_title_required' })
  @MaxLength(255, { message: 'project_milestone_title_too_long' })
  title: string;

  @ApiProperty({
    description: 'The day the milestone is due.',
    example: '2026-06-30',
    format: 'date',
  })
  @IsDateString({}, { message: 'project_milestone_due_date_invalid' })
  dueDate: string;

  @ApiProperty({
    description: 'The stage the milestone sits in.',
    enum: MilestoneStage,
    default: MilestoneStage.IDEA,
    example: MilestoneStage.IDEA,
  })
  @IsEnum(MilestoneStage, { message: 'project_milestone_stage_value_invalid' })
  stage: MilestoneStage;

  @ApiPropertyOptional({
    description:
      'The health of the milestone. ON_TRACK means nobody reported a ' +
      'problem; it is a self-report, and no AI inference is involved.',
    enum: MilestoneStatus,
    default: MilestoneStatus.ON_TRACK,
    example: MilestoneStatus.ON_TRACK,
  })
  @IsOptional()
  @IsEnum(MilestoneStatus, { message: 'project_milestone_status_invalid' })
  status?: MilestoneStatus;

  @ApiPropertyOptional({
    description:
      'The person responsible for the milestone. A milestone may be ' +
      'unowned — nobody has to be on the hook for it yet.',
    format: 'uuid',
    nullable: true,
    example: '22222222-2222-4222-8222-222222222222',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'project_milestone_owner_id_invalid' })
  ownerId?: string | null;

  @ApiPropertyOptional({
    description: 'Free-form notes about the milestone.',
    type: String,
    nullable: true,
  })
  @IsOptional()
  @IsString({ message: 'project_milestone_notes_invalid' })
  notes?: string | null;
}

/**
 * Payload for editing a milestone.
 *
 * The stage is not editable here: a stage change is a move, and the move
 * is the only operation that may reorder a column. A plain edit never
 * accepts a position, so the ordering of the board cannot drift.
 */
export class UpdateProjectMilestoneDto {
  @ApiPropertyOptional({
    description: 'Title of the milestone.',
    example: 'Submit the ethics application',
    maxLength: 255,
  })
  @IsOptional()
  @Transform(trimText)
  @IsString({ message: 'project_milestone_title_required' })
  @IsNotEmpty({ message: 'project_milestone_title_required' })
  @MaxLength(255, { message: 'project_milestone_title_too_long' })
  title?: string;

  @ApiPropertyOptional({
    description: 'The day the milestone is due.',
    example: '2026-06-30',
    format: 'date',
  })
  @IsOptional()
  @IsDateString({}, { message: 'project_milestone_due_date_invalid' })
  dueDate?: string;

  @ApiPropertyOptional({
    description:
      'The health of the milestone. ON_TRACK means nobody reported a ' +
      'problem; it is a self-report, and no AI inference is involved.',
    enum: MilestoneStatus,
    example: MilestoneStatus.DELAYED,
  })
  @IsOptional()
  @IsEnum(MilestoneStatus, { message: 'project_milestone_status_invalid' })
  status?: MilestoneStatus;

  @ApiPropertyOptional({
    description:
      'The person responsible for the milestone. Null leaves the ' +
      'milestone unowned.',
    format: 'uuid',
    nullable: true,
    example: '22222222-2222-4222-8222-222222222222',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'project_milestone_owner_id_invalid' })
  ownerId?: string | null;

  @ApiPropertyOptional({
    description: 'Free-form notes about the milestone.',
    type: String,
    nullable: true,
  })
  @IsOptional()
  @IsString({ message: 'project_milestone_notes_invalid' })
  notes?: string | null;
}

/**
 * Payload for the drag handler.
 *
 * The move names the target column and the target slot, and the server
 * recomputes the ordering of the affected columns in one transaction. A
 * client never sends a bare position for one card, so a reorder is never
 * half applied.
 */
export class MoveProjectMilestoneDto {
  @ApiProperty({
    description: 'The stage the milestone is moved into.',
    enum: MilestoneStage,
    example: MilestoneStage.PROPOSAL,
  })
  @IsEnum(MilestoneStage, { message: 'project_milestone_stage_value_invalid' })
  stage: MilestoneStage;

  @ApiProperty({
    description:
      'The slot the milestone takes in the target column, counted from ' +
      'zero.',
    example: 0,
    minimum: 0,
  })
  @IsInt({ message: 'project_milestone_position_invalid' })
  @Min(0, { message: 'project_milestone_position_invalid' })
  position: number;
}

/**
 * One milestone on a project board.
 *
 * The board is one screen rather than a paginated list, so a milestone
 * carries everything the card renders: the column it sits in, its health,
 * who is on the hook for it, its slot in the column and the day it is
 * due.
 */
export class ProjectMilestoneResponseDto {
  @ApiProperty({
    description: 'Unique identifier of the milestone.',
    format: 'uuid',
  })
  id: string;

  @ApiProperty({
    description: 'Project the milestone belongs to.',
    format: 'uuid',
  })
  projectId: string;

  @ApiProperty({
    description: 'Title of the milestone.',
    example: 'Submit the ethics application',
  })
  title: string;

  @ApiProperty({
    description: 'The day the milestone is due.',
    example: '2026-06-30',
    format: 'date',
  })
  dueDate: string;

  @ApiProperty({
    description: 'Free-form notes about the milestone.',
    type: String,
    nullable: true,
  })
  notes: string | null;

  @ApiProperty({
    description: 'The stage the milestone sits in.',
    enum: MilestoneStage,
    example: MilestoneStage.IN_PROGRESS,
  })
  stage: MilestoneStage;

  @ApiProperty({
    description: 'The health of the milestone.',
    enum: MilestoneStatus,
    example: MilestoneStatus.ON_TRACK,
  })
  status: MilestoneStatus;

  @ApiProperty({
    description:
      'The person responsible for the milestone. Null when the milestone ' +
      'is unowned.',
    format: 'uuid',
    nullable: true,
  })
  ownerId: string | null;

  @ApiProperty({
    description: 'The slot the milestone holds in its stage column.',
    example: 0,
  })
  position: number;
}
