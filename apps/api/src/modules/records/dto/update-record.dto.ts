import { ApiProperty, PartialType, PickType } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { CreateRecordDto } from './create-record.dto.js';
import { RecordVisibility } from '../record-vocabulary.js';

/**
 * The fields a researcher may change on a record they own.
 *
 * The container is fixed at creation: `groupId`, `projectId` and
 * `topicId` are not part of the update, because moving a finding into
 * another container would silently change who may read it.
 *
 * `visibility` IS editable, and at any time. The lifecycle of a finding
 * and its audience are independent axes: a draft can be shared with the
 * community, and a validated finding can be made private again.
 */
export class UpdateRecordDto extends PartialType(
  PickType(CreateRecordDto, [
    'title',
    'problemStatement',
    'researchQuestions',
    'claim',
    'evidence',
    'methodology',
    'finding',
    'evidenceOfAiUse',
    'aiTaskDescription',
    'aiContributionSummary',
    'humanDecisionPoints',
  ]),
) {
  @ApiProperty({
    enum: RecordVisibility,
    description:
      'Who may read the record. PRIVATE is the owner alone, ' +
      'RESEARCH_GROUP is the members of the record group, and ' +
      'FPTU_COMMUNITY is every signed-in researcher.',
  })
  @IsOptional()
  @IsEnum(RecordVisibility, { message: 'record_visibility_invalid' })
  visibility?: RecordVisibility;
}
