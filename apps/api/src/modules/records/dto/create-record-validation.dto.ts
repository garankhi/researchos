import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { trimText } from '../../../common/dto/submitted-value.js';
import { ValidationType } from '../record-vocabulary.js';

/**
 * A validation somebody performs on a record.
 *
 * The validator is NOT part of this body. The validator is whoever holds
 * the session — the API never takes an identity from the payload, so a
 * caller cannot validate a record in somebody else's name.
 *
 * The kind of check says what was checked. `SUPERVISOR` and
 * `REPLICATION` need the evidence that says what was actually done; the
 * other three may stand on the validation itself.
 */
export class CreateRecordValidationDto {
  @ApiProperty({
    enum: ValidationType,
    description:
      'What kind of check it was. SUPERVISOR is an authority claim and ' +
      'needs the group lead, the project lead or an admin; ' +
      'PEER_REVIEW, REPLICATION, DATA_CHECK and METHOD_REVIEW are ' +
      'expertise claims, and any researcher who may read the record may ' +
      'perform them.',
  })
  @IsEnum(ValidationType, { message: 'record_validation_type_invalid' })
  validationType!: ValidationType;

  @ApiPropertyOptional({
    type: String,
    maxLength: 4000,
    nullable: true,
    description:
      'What the validation looked at — the proof that the check was ' +
      'actually performed. This is NOT the record’s own evidence ' +
      'attribute, which says what backs the claim; this says what the ' +
      'validator looked at. Required for SUPERVISOR and REPLICATION.',
  })
  @IsOptional()
  @Transform(trimText)
  @IsString({ message: 'record_validation_evidence_invalid' })
  @MaxLength(4000, { message: 'record_validation_evidence_too_long' })
  evidence?: string;

  @ApiPropertyOptional({
    type: String,
    maxLength: 2000,
    nullable: true,
    description:
      'The validator’s comment, in their own words. Optional, but an ' +
      'empty comment is not stored.',
  })
  @IsOptional()
  @Transform(trimText)
  @IsString({ message: 'record_validation_note_invalid' })
  @MaxLength(2000, { message: 'record_validation_note_too_long' })
  note?: string;
}
