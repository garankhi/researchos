import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ProjectMemberRole,
  ProjectStatus,
  ProjectType,
} from '@researchos/database';

/**
 * A research project the caller may post into.
 *
 * The project is the container of a work with a PROJECT scope: the
 * project lead and the leads of the parent group decide who may read
 * the work, while the poster keeps the right to edit the content.
 *
 * The fields beyond the identity of the project are what the project
 * header shows: where the money comes from, how much of it there is,
 * when the project runs, which direction it follows and how many people
 * are in it. They are read with the project, so the header costs no
 * second request.
 */
export class ResearchProjectResponseDto {
  @ApiProperty({
    description: 'Unique identifier of the research project.',
    format: 'uuid',
    example: '66666666-6666-4666-8666-666666666666',
  })
  id: string;

  @ApiProperty({
    description: 'Project code, when the project has one.',
    type: String,
    nullable: true,
    example: 'AI-2026-01',
  })
  code: string | null;

  @ApiProperty({
    description: 'Project title.',
    example: 'Federated learning for clinical imaging',
  })
  title: string;

  @ApiProperty({
    description:
      'Free text that says what the project is about. Null when the ' +
      'project has no description.',
    type: String,
    nullable: true,
    example:
      'A three-year study of privacy-preserving model training across ' +
      'three hospitals.',
  })
  description: string | null;

  @ApiProperty({
    description: 'Kind of project.',
    enum: ProjectType,
    example: ProjectType.COLLABORATIVE_RESEARCH,
  })
  projectType: ProjectType;

  @ApiProperty({
    description:
      'The group the project belongs to. Null for a standalone project.',
    format: 'uuid',
    nullable: true,
    example: '55555555-5555-4555-8555-555555555555',
  })
  groupId: string | null;

  @ApiProperty({
    description:
      'The name of the group the project belongs to. Null for a ' +
      'standalone project.',
    type: String,
    nullable: true,
    example: 'Biomedical Imaging Group',
  })
  groupName: string | null;

  @ApiProperty({
    description: 'The user who leads the project.',
    format: 'uuid',
    example: '22222222-2222-4222-8222-222222222222',
  })
  leadId: string;

  @ApiProperty({
    description: 'The full name of the user who leads the project.',
    type: String,
    example: 'Nguyen Van A',
  })
  leadName: string;

  @ApiProperty({
    description:
      'Every user who leads the project. Leadership lives in the ' +
      'membership table, so a project may have more than one leader.',
    type: 'array',
    items: { type: 'string', format: 'uuid' },
    example: ['22222222-2222-4222-8222-222222222222'],
  })
  leadIds: string[];

  @ApiProperty({
    description: 'Lifecycle status of the project.',
    enum: ProjectStatus,
    example: ProjectStatus.IN_PROGRESS,
  })
  status: ProjectStatus;

  @ApiPropertyOptional({
    description:
      'Whether the caller leads the project. A project lead manages the ' +
      'audience of the works posted into the project.',
    type: Boolean,
  })
  isCallerLead?: boolean;

  @ApiProperty({
    description: 'The research direction the project follows.',
    format: 'uuid',
    nullable: true,
    example: '44444444-4444-4444-8444-444444444444',
  })
  directionId: string | null;

  @ApiProperty({
    description: 'Where the money for the project comes from.',
    type: String,
    nullable: true,
    example: 'Ministry of Science and Technology — key project 2026',
  })
  fundingSource: string | null;

  @ApiProperty({
    description: 'Budget of the project.',
    type: Number,
    nullable: true,
    example: 500000000,
  })
  budgetAmount: number | null;

  @ApiProperty({
    description: 'First day of the project.',
    type: String,
    format: 'date',
    nullable: true,
    example: '2026-01-01',
  })
  startDate: string | null;

  @ApiProperty({
    description: 'Last day of the project.',
    type: String,
    format: 'date',
    nullable: true,
    example: '2027-12-31',
  })
  endDate: string | null;

  @ApiProperty({
    description: 'How many people are members of the project.',
    example: 4,
  })
  memberCount: number;

  @ApiProperty({
    description:
      'When the project was archived, if it was. An archived project is ' +
      'retained but is no longer a place to post.',
    type: String,
    format: 'date-time',
    nullable: true,
  })
  archivedAt: string | null;
}
