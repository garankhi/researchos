import { ApiProperty } from '@nestjs/swagger';
import { OutputImportState, OutputSharingStatus } from '@researchos/database';

/**
 * A work that reports a record.
 *
 * It is a summary rather than the full output response: the record screen
 * answers "what was produced from this finding?", and a title, a type and
 * a sharing state are what a reader needs to recognise the work.
 */
export class RecordOutputResponseDto {
  @ApiProperty({
    description: 'Unique identifier of the research output.',
    format: 'uuid',
  })
  id: string;

  @ApiProperty({
    description: 'Title of the current release of the work.',
    nullable: true,
  })
  title: string | null;

  @ApiProperty({
    description: 'The DOI of the work, or null.',
    nullable: true,
  })
  doi: string | null;

  @ApiProperty({
    description: 'The type of the work (ARTICLE, DATASET, SOFTWARE, …).',
    nullable: true,
  })
  outputType: string | null;

  @ApiProperty({
    description: 'The sharing status of the work: DRAFT, SHARED or ARCHIVED.',
    enum: OutputSharingStatus,
  })
  sharingStatus: OutputSharingStatus;

  @ApiProperty({
    description:
      'The import lifecycle of the work: NONE, CANDIDATE or ACCEPTED.',
    enum: OutputImportState,
  })
  importState: OutputImportState;

  @ApiProperty({
    description: 'The researcher who owns the work, or null.',
    format: 'uuid',
    nullable: true,
  })
  ownerId: string | null;

  @ApiProperty({
    description: 'When the work was created.',
  })
  createdAt: string;
}
