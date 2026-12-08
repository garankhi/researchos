import { ApiProperty } from '@nestjs/swagger';
import { RecordStatus, RecordVisibility } from '../record-vocabulary.js';

/**
 * A record a work reports.
 *
 * The list behind a work is a card list, not a record list: the reader
 * wants to recognise each record at a glance, so the shape carries the
 * headline, the short statement of what the record says, and the two
 * axes that decide how it may be read. The full record — the evidence,
 * the method, the attachments — stays behind the record itself.
 */
export class RecordLinkedResponseDto {
  @ApiProperty({
    description: 'Unique identifier of the research record.',
    format: 'uuid',
  })
  id: string;

  @ApiProperty({
    description: 'The headline of the record.',
  })
  title: string;

  @ApiProperty({
    description:
      'The short statement of what the record says, or null when the ' +
      'record has no claim yet.',
    type: 'string',
    nullable: true,
  })
  claim: string | null;

  @ApiProperty({
    description:
      'Where the record stands in its lifecycle: DRAFT, ' +
      'RESEARCHER_CONFIRMED, VALIDATED or ARCHIVED.',
    enum: RecordStatus,
  })
  recordStatus: RecordStatus;

  @ApiProperty({
    description:
      'Who may read the record: PRIVATE, RESEARCH_GROUP or ' +
      'FPTU_COMMUNITY.',
    enum: RecordVisibility,
  })
  visibility: RecordVisibility;

  @ApiProperty({
    description: 'The researcher who owns the record.',
    format: 'uuid',
  })
  ownerId: string;

  @ApiProperty({
    description: 'The display name of the researcher who owns the record.',
  })
  ownerName: string;

  @ApiProperty({
    description:
      'The path of the owner’s avatar, or null when the researcher has ' +
      'no picture. The path is relative to the API origin.',
    type: 'string',
    nullable: true,
    example: '/profiles/1f0d2f2e-6f0a-4a2f-9f6b-2d1c9a3b7e11/avatar',
  })
  ownerAvatarUrl: string | null;

  @ApiProperty({
    description:
      'Whether a shared work reports this record to the world. False ' +
      'while every work behind the record is a draft or an archive.',
  })
  published: boolean;

  @ApiProperty({
    description: 'When the record was created.',
  })
  createdAt: string;

  @ApiProperty({
    description: 'When the record was last changed.',
  })
  updatedAt: string;
}
