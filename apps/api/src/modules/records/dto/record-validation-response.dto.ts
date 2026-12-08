import { ApiProperty } from '@nestjs/swagger';
import { ValidationType } from '../record-vocabulary.js';

/**
 * One validation of a record.
 *
 * The validator is named, because a validation that names nobody carries
 * no trust: the reader has to see WHO checked the record and WHAT kind of
 * check it was.
 *
 * The evidence is the proof that the check was actually performed. It is
 * not the record's own evidence attribute, which says what backs the
 * claim.
 */
export class RecordValidationResponseDto {
  @ApiProperty({
    description: 'Unique identifier of the validation.',
    format: 'uuid',
  })
  id: string;

  @ApiProperty({
    description: 'The researcher who performed the validation.',
    format: 'uuid',
  })
  validatorId: string;

  @ApiProperty({
    description: 'The name of the validator, as the platform knows it.',
  })
  validatorName: string;

  @ApiProperty({
    description: 'The avatar of the validator, or null.',
    nullable: true,
  })
  validatorAvatarUrl: string | null;

  @ApiProperty({
    description: 'What kind of check it was.',
    enum: ValidationType,
  })
  validationType: ValidationType;

  @ApiProperty({
    description:
      'What the validation looked at, or null. This is the proof that ' +
      'the check was performed, not the record’s own evidence.',
    nullable: true,
  })
  evidence: string | null;

  @ApiProperty({
    description: 'The validator’s comment, or null.',
    nullable: true,
  })
  note: string | null;

  @ApiProperty({
    description:
      'Whether the validator is the owner of the record. A record may ' +
      'be validated by its own owner where the owner independently holds ' +
      'the authority the kind of check asks for, and this flag says the ' +
      'check was self-attested.',
  })
  isSelfValidation: boolean;

  @ApiProperty({
    description: 'When the validation was performed.',
  })
  createdAt: string;
}
