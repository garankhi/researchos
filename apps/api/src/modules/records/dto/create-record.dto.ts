import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import {
  submittedValue,
  trimText,
} from '../../../common/dto/submitted-value.js';
import { RecordVisibility } from '../record-vocabulary.js';

/**
 * The knowledge a record carries when it is created.
 *
 * Everything except the title is optional, because a record starts as a
 * draft: a researcher writes down what they are working on before the
 * claim, the evidence and the method are settled. The gates live in the
 * transitions — `confirm` refuses a record without a claim and a method,
 * `validate` refuses one without evidence — so the create endpoint does
 * not have to enforce them.
 */
export class CreateRecordDto {
  @ApiProperty({
    type: String,
    maxLength: 500,
    description: 'Title of the finding, in the words of the researcher.',
    example: 'Attention degrades sharply beyond 30k tokens of context',
  })
  @Transform(trimText)
  @IsString({ message: 'record_title_invalid' })
  @IsNotEmpty({ message: 'record_title_required' })
  @MaxLength(500, { message: 'record_title_too_long' })
  title!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'The problem the finding answers.',
  })
  @Transform(trimText)
  @IsOptional()
  @IsString({ message: 'record_problem_statement_invalid' })
  @MaxLength(20_000, { message: 'record_problem_statement_too_long' })
  problemStatement?: string | null;

  @ApiPropertyOptional({
    type: [String],
    description: 'The research questions the finding answers.',
    example: ['Does the degradation start at 30k tokens?'],
  })
  @IsOptional()
  @IsArray({ message: 'record_research_questions_invalid' })
  @ArrayMaxSize(20, { message: 'record_research_questions_invalid' })
  @IsString({ each: true, message: 'record_research_questions_invalid' })
  @MaxLength(1000, {
    each: true,
    message: 'record_research_questions_too_long',
  })
  researchQuestions?: string[];

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      'The claim the finding makes. Required before the record can be confirmed.',
  })
  @Transform(trimText)
  @IsOptional()
  @IsString({ message: 'record_claim_invalid' })
  @MaxLength(20_000, { message: 'record_claim_too_long' })
  claim?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      'The evidence supporting the claim. Required before the record can be validated.',
  })
  @Transform(trimText)
  @IsOptional()
  @IsString({ message: 'record_evidence_invalid' })
  @MaxLength(20_000, { message: 'record_evidence_too_long' })
  evidence?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      'How the finding was produced. Required before the record can be confirmed.',
  })
  @Transform(trimText)
  @IsOptional()
  @IsString({ message: 'record_methodology_invalid' })
  @MaxLength(20_000, { message: 'record_methodology_too_long' })
  methodology?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'What was learned, in prose.',
  })
  @Transform(trimText)
  @IsOptional()
  @IsString({ message: 'record_finding_invalid' })
  @MaxLength(20_000, { message: 'record_finding_too_long' })
  finding?: string | null;

  @ApiPropertyOptional({
    type: Boolean,
    description: 'Whether AI was used in producing the finding.',
    example: false,
  })
  @Transform(({ value }) => value)
  @IsOptional()
  @IsBoolean({ message: 'record_ai_use_invalid' })
  evidenceOfAiUse?: boolean;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'What the AI was asked to do.',
  })
  @Transform(trimText)
  @IsOptional()
  @IsString({ message: 'record_ai_task_description_invalid' })
  @MaxLength(5000, { message: 'record_ai_task_description_too_long' })
  aiTaskDescription?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'What the AI contributed.',
  })
  @Transform(trimText)
  @IsOptional()
  @IsString({ message: 'record_ai_contribution_summary_invalid' })
  @MaxLength(5000, { message: 'record_ai_contribution_summary_too_long' })
  aiContributionSummary?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'The decisions a human made, and who made them.',
  })
  @Transform(trimText)
  @IsOptional()
  @IsString({ message: 'record_human_decision_points_invalid' })
  @MaxLength(5000, { message: 'record_human_decision_points_too_long' })
  humanDecisionPoints?: string | null;

  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    description:
      'The research group the finding belongs to. The caller must be a ' +
      'member of it.',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'id_uuid' })
  groupId?: string | null;

  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    description:
      'The research project the finding belongs to. The caller must reach ' +
      'the project.',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'id_uuid' })
  projectId?: string | null;

  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    description: 'The research topic the finding is filed under.',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'id_uuid' })
  topicId?: string | null;

  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    description:
      'An unclaimed, verified file upload to attach to the record. The ' +
      'file is evidence the finding was written from; nothing is read ' +
      'out of it. Requires fileVisibility.',
  })
  @Transform(submittedValue)
  @ValidateIf(
    (dto: CreateRecordDto, value) =>
      value !== undefined || dto.fileVisibility !== undefined,
  )
  @IsUUID(undefined, { message: 'id_uuid' })
  uploadId?: string;

  @ApiPropertyOptional({
    enum: RecordVisibility,
    description:
      'Visibility of the attached file. Requires uploadId. The file may ' +
      'never be more widely visible than the record itself.',
  })
  @Transform(submittedValue)
  @ValidateIf(
    (dto: CreateRecordDto, value) =>
      value !== undefined || dto.uploadId !== undefined,
  )
  @IsIn(Object.values(RecordVisibility), {
    message: 'record_visibility_invalid',
  })
  fileVisibility?: RecordVisibility;
}
