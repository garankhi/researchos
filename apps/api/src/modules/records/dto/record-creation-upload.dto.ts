import { ApiProperty, PickType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, Matches, ValidateBy } from 'class-validator';
import { submittedValue } from '../../../common/dto/submitted-value.js';
import { OutputUploadResponseDto } from '../../storage/dto/output-upload.dto.js';
import {
  MAX_RECORD_FILE_BYTES,
  RECORD_FILE_MIME_TYPES,
} from './record-file-vocabulary.js';

const uploadStatuses = ['PENDING', 'VERIFIED', 'CONSUMED', 'EXPIRED'] as const;

/**
 * The request that prepares an upload session for a record attachment.
 *
 * The session is a plain file upload: the caller declares what it is
 * about to send, the API signs a URL for it, and the caller PUTs the
 * bytes there. Nothing is read out of the file — a record attachment is
 * evidence the researcher wrote a claim around, not a work whose metadata
 * can be recovered from its pages.
 */
export class CreateRecordUploadDto {
  @ApiProperty({
    description: 'SHA-256 of the file as a 64-character hex digest.',
    minLength: 64,
    maxLength: 64,
  })
  @Transform(submittedValue)
  @Matches(/^[a-f\d]{64}$/iu, { message: 'record_file_sha256_invalid' })
  sha256!: string;

  @ApiProperty({
    description: 'Original file name.',
    maxLength: 255,
    example: 'experiment-log.csv',
  })
  @Transform(submittedValue)
  @Matches(/^(?=.*\S)[^\\/\p{Cc}]{1,255}$/u, {
    message: 'record_file_name_invalid',
  })
  fileName!: string;

  @ApiProperty({
    enum: RECORD_FILE_MIME_TYPES,
    description:
      'Content type of the file, and the content type to send with the ' +
      'signed PUT request. A record attachment is evidence, not an ' +
      'Article PDF, so the accepted types are the document formats: ' +
      'PDF, plain text, Markdown, CSV, and the two Microsoft Word ' +
      'formats.',
    example: 'application/pdf',
  })
  @Transform(submittedValue)
  @IsIn(RECORD_FILE_MIME_TYPES, { message: 'record_file_mime_type_invalid' })
  mimeType!: (typeof RECORD_FILE_MIME_TYPES)[number];

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    maximum: MAX_RECORD_FILE_BYTES,
    description: 'Exact size of the file in bytes.',
  })
  @Transform(submittedValue)
  @ValidateBy(
    {
      name: 'recordFileSize',
      validator: {
        validate: (value: unknown) =>
          typeof value === 'number' &&
          Number.isInteger(value) &&
          value >= 1 &&
          value <= MAX_RECORD_FILE_BYTES,
      },
    },
    { message: 'record_file_size_invalid' },
  )
  sizeBytes!: number;
}

export class RecordUploadResponseDto extends PickType(OutputUploadResponseDto, [
  'uploadUrl',
  'headers',
]) {
  @ApiProperty({
    format: 'uuid',
    description: 'Identifier of the new upload session.',
  })
  uploadId!: string;

  @ApiProperty({
    format: 'date-time',
    description:
      'Upload session expiry. The signed PUT URL expires in five minutes.',
  })
  expiresAt!: string;
}

/**
 * The state of one upload session.
 *
 * The endpoint reports the FILE and nothing else. There is no metadata
 * to report: nothing is extracted from a record attachment, so there is
 * no title, no author list and no date to report back — the researcher
 * writes the finding themselves.
 */
export class RecordUploadStatusDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Identifier of the upload session.',
  })
  uploadId!: string;

  @ApiProperty({ description: 'Original file name.' })
  fileName!: string;

  @ApiProperty({
    enum: RECORD_FILE_MIME_TYPES,
    description: 'Declared content type of the file.',
  })
  mimeType!: (typeof RECORD_FILE_MIME_TYPES)[number];

  @ApiProperty({ type: 'integer', description: 'Declared size in bytes.' })
  sizeBytes!: number;

  @ApiProperty({
    format: 'date-time',
    description: 'Time after which the upload cannot be attached.',
  })
  expiresAt!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Time at which the stored file was verified, if available.',
  })
  verifiedAt!: string | null;

  @ApiProperty({
    enum: uploadStatuses,
    description: 'State of the temporary upload.',
  })
  status!: (typeof uploadStatuses)[number];
}
