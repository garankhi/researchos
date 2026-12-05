import { ApiProperty } from '@nestjs/swagger';
import { PaginatedResultDto } from '../../../common/dto/pagination.dto.js';
import { RecordFileResponseDto } from './record-file-response.dto.js';
import { RecordStatus, RecordVisibility } from '../record-vocabulary.js';

/**
 * A research record as the API returns it.
 *
 * A record is a FINDING — what was learned. The artifacts made from it
 * are not inlined here; the `/records/:recordId/outputs` endpoint answers
 * "what was produced from this finding?" separately, because a record may
 * have many works and the list has its own paging.
 */
export class RecordResponseDto {
  @ApiProperty({
    description: 'Unique identifier of the research record.',
    format: 'uuid',
  })
  id: string;

  @ApiProperty({
    description: 'Title of the finding.',
    maxLength: 500,
  })
  title: string;

  @ApiProperty({
    description: 'The researcher who owns the record.',
    format: 'uuid',
  })
  ownerId: string;

  @ApiProperty({
    description: 'The problem the finding answers, or null.',
    nullable: true,
  })
  problemStatement: string | null;

  @ApiProperty({
    description: 'The research questions the finding answers.',
    type: [String],
  })
  researchQuestions: string[];

  @ApiProperty({
    description: 'The claim the finding makes, or null.',
    nullable: true,
  })
  claim: string | null;

  @ApiProperty({
    description: 'The evidence supporting the claim, or null.',
    nullable: true,
  })
  evidence: string | null;

  @ApiProperty({
    description: 'How the finding was produced, or null.',
    nullable: true,
  })
  methodology: string | null;

  @ApiProperty({
    description: 'What was learned, in prose, or null.',
    nullable: true,
  })
  finding: string | null;

  @ApiProperty({
    description: 'Whether AI was used in producing the finding.',
  })
  evidenceOfAiUse: boolean;

  @ApiProperty({
    description: 'What the AI was asked to do, or null.',
    nullable: true,
  })
  aiTaskDescription: string | null;

  @ApiProperty({
    description: 'What the AI contributed, or null.',
    nullable: true,
  })
  aiContributionSummary: string | null;

  @ApiProperty({
    description: 'The decisions a human made, or null.',
    nullable: true,
  })
  humanDecisionPoints: string | null;

  @ApiProperty({
    description:
      'Where the finding is in its lifecycle. It only moves forward: ' +
      'DRAFT → RESEARCHER_CONFIRMED → VALIDATED, and ARCHIVED from ' +
      'anywhere.',
    enum: RecordStatus,
  })
  recordStatus: RecordStatus;

  @ApiProperty({
    description:
      'Who may read the finding. PRIVATE is the owner alone, ' +
      'RESEARCH_GROUP is the members of the record group, and ' +
      'FPTU_COMMUNITY is every signed-in researcher. There is no level ' +
      'beyond the community.',
    enum: RecordVisibility,
  })
  visibility: RecordVisibility;

  @ApiProperty({
    description:
      'Whether the finding has been published outside ResearchOS. A ' +
      'record is internal until a work reports it.',
  })
  published: boolean;

  @ApiProperty({
    description: 'The research group the finding belongs to, or null.',
    format: 'uuid',
    nullable: true,
  })
  groupId: string | null;

  @ApiProperty({
    description: 'The research project the finding belongs to, or null.',
    format: 'uuid',
    nullable: true,
  })
  projectId: string | null;

  @ApiProperty({
    description: 'The research topic the finding is filed under, or null.',
    format: 'uuid',
    nullable: true,
  })
  topicId: string | null;

  @ApiProperty({
    description:
      'Whether the caller owns the record. Only the owner may edit it, ' +
      'move it through its lifecycle or change its lineage.',
  })
  isOwner: boolean;

  @ApiProperty({
    description:
      'The documents attached to the finding. They are the evidence the ' +
      'claim was written from, so nothing is read out of them: the ' +
      'researcher writes the finding themselves.',
    type: [RecordFileResponseDto],
  })
  files: RecordFileResponseDto[];

  @ApiProperty({
    description: 'When the record was created.',
  })
  createdAt: string;

  @ApiProperty({
    description: 'When the record was last changed.',
  })
  updatedAt: string;
}

/**
 * A page of records.
 */
export class PaginatedRecordsResponseDto extends PaginatedResultDto<RecordResponseDto> {
  @ApiProperty({
    description: 'The research records on this page.',
    type: [RecordResponseDto],
  })
  declare items: RecordResponseDto[];
}
