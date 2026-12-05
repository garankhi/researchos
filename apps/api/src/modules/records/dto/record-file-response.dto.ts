import { ApiProperty } from '@nestjs/swagger';
import { RecordVisibility } from '../record-vocabulary.js';

/**
 * One document attached to a research record.
 *
 * The shape is the file, not the finding: the attachment stands behind
 * the claim, and the researcher wrote the claim themselves. Nothing is
 * read out of the file, so there is no extracted title, author or date
 * here — only what the file IS.
 */
export class RecordFileResponseDto {
  @ApiProperty({
    description: 'Identifier of the attached file.',
    format: 'uuid',
  })
  id: string;

  @ApiProperty({
    description: 'Original file name.',
    maxLength: 255,
  })
  fileName: string;

  @ApiProperty({
    description: 'Content type stored on the uploaded object.',
  })
  mimeType: string;

  @ApiProperty({
    description: 'Size of the file in bytes.',
    type: 'integer',
  })
  sizeBytes: number;

  @ApiProperty({
    description:
      'Who may read the file. It is never more widely visible than the ' +
      'record that carries it.',
    enum: RecordVisibility,
  })
  visibility: RecordVisibility;

  @ApiProperty({
    description: 'When the file was attached.',
  })
  uploadedAt: string;
}
