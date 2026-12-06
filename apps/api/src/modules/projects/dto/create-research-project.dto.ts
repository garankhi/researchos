import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ProjectStatus, ProjectType } from '@researchos/database';
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { trimText } from '../../../common/dto/submitted-value.js';

/**
 * Payload for creating a research project.
 *
 * The caller becomes the lead: a project always has one, and the creator
 * is the only person who can be assumed to be running it. The lead is
 * therefore never part of the payload — naming a different lead would
 * create a project nobody asked for.
 */
export class CreateResearchProjectDto {
  @ApiPropertyOptional({
    description:
      'Short code identifying the project. Unique across the platform, ' +
      'and optional — a project may be created without one.',
    example: 'AI-2026-01',
    maxLength: 100,
    nullable: true,
  })
  @IsOptional()
  @Transform(trimText)
  @IsString({ message: 'project_code_required' })
  @IsNotEmpty({ message: 'project_code_required' })
  @MaxLength(100, { message: 'project_code_too_long' })
  code?: string;

  @ApiProperty({
    description: 'Title of the research project.',
    example: 'Federated learning for clinical imaging',
    maxLength: 500,
  })
  @Transform(trimText)
  @IsString({ message: 'project_title_required' })
  @IsNotEmpty({ message: 'project_title_required' })
  @MaxLength(500, { message: 'project_title_too_long' })
  title: string;

  @ApiPropertyOptional({
    description:
      'Free text that says what the project is about. A project may be ' +
      'created without one.',
    example:
      'A three-year study of privacy-preserving model training across ' +
      'three hospitals.',
    maxLength: 2000,
    nullable: true,
  })
  @IsOptional()
  @Transform(trimText)
  @IsString({ message: 'project_description_invalid' })
  @MaxLength(2000, { message: 'project_description_too_long' })
  description?: string | null;

  @ApiProperty({
    description: 'Kind of project.',
    enum: ProjectType,
    example: ProjectType.COLLABORATIVE_RESEARCH,
  })
  @IsEnum(ProjectType, { message: 'project_type_invalid' })
  projectType: ProjectType;

  @ApiPropertyOptional({
    description:
      'The research group that owns the project. Null for a standalone ' +
      'project. The group must exist when it is given.',
    format: 'uuid',
    nullable: true,
    example: '55555555-5555-4555-8555-555555555555',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'project_group_id_invalid' })
  groupId?: string | null;

  @ApiPropertyOptional({
    description:
      'The research direction of the group the project belongs to. A ' +
      'direction requires a group, so it may only be given together with ' +
      'a group.',
    format: 'uuid',
    nullable: true,
    example: '44444444-4444-4444-8444-444444444444',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'project_direction_id_invalid' })
  directionId?: string | null;

  @ApiPropertyOptional({
    description: 'Where the money for the project comes from.',
    example: 'Ministry of Science and Technology — key project 2026',
    maxLength: 255,
    nullable: true,
  })
  @IsOptional()
  @Transform(trimText)
  @IsString({ message: 'project_funding_source_invalid' })
  @MaxLength(255, { message: 'project_funding_source_too_long' })
  fundingSource?: string | null;

  @ApiPropertyOptional({
    description: 'Budget of the project, in the currency of the institution.',
    example: 500000000,
    nullable: true,
  })
  @IsOptional()
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'project_budget_amount_invalid' },
  )
  @Min(0, { message: 'project_budget_amount_invalid' })
  budgetAmount?: number | null;

  @ApiPropertyOptional({
    description: 'First day of the project.',
    example: '2026-01-01',
    format: 'date',
    nullable: true,
  })
  @IsOptional()
  @IsDateString({}, { message: 'project_start_date_invalid' })
  startDate?: string | null;

  @ApiPropertyOptional({
    description: 'Last day of the project. It cannot be before the start.',
    example: '2027-12-31',
    format: 'date',
    nullable: true,
  })
  @IsOptional()
  @IsDateString({}, { message: 'project_end_date_invalid' })
  endDate?: string | null;

  @ApiPropertyOptional({
    description:
      'Lifecycle status of the project. A new project starts as ' +
      'PROPOSAL_DRAFT.',
    enum: ProjectStatus,
    default: ProjectStatus.PROPOSAL_DRAFT,
  })
  @IsOptional()
  @IsEnum(ProjectStatus, { message: 'project_status_invalid' })
  status?: ProjectStatus;
}
