import { ApiProperty } from '@nestjs/swagger';
import { PaginatedResultDto } from '../../../common/dto/pagination.dto.js';
import { RecordFileResponseDto } from './record-file-response.dto.js';
import { RecordValidationResponseDto } from './record-validation-response.dto.js';
import { RecordStatus, RecordVisibility } from '../record-vocabulary.js';

/**
 * A research record as the API returns it.
 *
 * A record is what was learned. The artifacts made from it
 * are not inlined here; the `/records/:recordId/outputs` endpoint answers
 * "what was produced from this record?" separately, because a record may
 * have many works and the list has its own paging.
 */
export class RecordResponseDto {
  @ApiProperty({
    description: 'Unique identifier of the research record.',
    format: 'uuid',
  })
  id: string;

  @ApiProperty({
    description: 'Title of the record.',
    maxLength: 500,
  })
  title: string;

  @ApiProperty({
    description: 'The researcher who owns the record.',
    format: 'uuid',
  })
  ownerId: string;

  @ApiProperty({
    description: 'The problem the record answers, or null.',
    nullable: true,
  })
  problemStatement: string | null;

  @ApiProperty({
    description: 'The research questions the record answers.',
    type: [String],
  })
  researchQuestions: string[];

  @ApiProperty({
    description: 'The claim the record makes, or null.',
    nullable: true,
  })
  claim: string | null;

  @ApiProperty({
    description: 'The evidence supporting the claim, or null.',
    nullable: true,
  })
  evidence: string | null;

  @ApiProperty({
    description: 'How the record was produced, or null.',
    nullable: true,
  })
  methodology: string | null;

  @ApiProperty({
    description: 'What was learned, in prose, or null.',
    nullable: true,
  })
  finding: string | null;

  @ApiProperty({
    description: 'Whether AI was used in producing the record.',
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
      'Where the record is in its lifecycle. It only moves forward: ' +
      'DRAFT → RESEARCHER_CONFIRMED → VALIDATED, and ARCHIVED from ' +
      'anywhere.',
    enum: RecordStatus,
  })
  recordStatus: RecordStatus;

  @ApiProperty({
    description:
      'Who may read the record. PRIVATE is the owner alone, ' +
      'RESEARCH_GROUP is the members of the record group, and ' +
      'FPTU_COMMUNITY is every signed-in researcher. There is no level ' +
      'beyond the community.',
    enum: RecordVisibility,
  })
  visibility: RecordVisibility;

  @ApiProperty({
    description:
      'Whether the record has been published outside ResearchOS. A ' +
      'record is internal until a work reports it.',
  })
  published: boolean;

  @ApiProperty({
    description: 'The research group the record belongs to, or null.',
    format: 'uuid',
    nullable: true,
  })
  groupId: string | null;

  @ApiProperty({
    description: 'The research project the record belongs to, or null.',
    format: 'uuid',
    nullable: true,
  })
  projectId: string | null;

  @ApiProperty({
    description: 'The research topic the record is filed under, or null.',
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
      'The validations this record carries. A validation is an act ' +
      'somebody performed: the list names who checked the record and ' +
      'what kind of check it was. A record with no validation has not ' +
      'been checked by anybody.',
    type: [RecordValidationResponseDto],
  })
  validations: RecordValidationResponseDto[];

  @ApiProperty({
    description:
      'Whether the caller may validate this record. The owner may, where ' +
      'the owner independently holds the authority the kind of check ' +
      'asks for — a supervisor who owns their own record may validate it.',
  })
  canValidate: boolean;

  @ApiProperty({
    description:
      'The documents attached to the record. They are the evidence the ' +
      'claim was written from, so nothing is read out of them: the ' +
      'researcher writes the record themselves.',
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
