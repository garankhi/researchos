import { ApiProperty } from '@nestjs/swagger';

/**
 * One lineage edge of a record.
 *
 * The edge is reported from the record's point of view: `direction` says
 * whether the record in the path is the successor (it stands on the other
 * record) or the predecessor (the other record stands on it).
 */
export class RecordLineageResponseDto {
  @ApiProperty({
    description: 'Unique identifier of the lineage edge.',
    format: 'uuid',
  })
  id: string;

  @ApiProperty({
    description:
      'The successor of the edge — the record that stands on the other one.',
    format: 'uuid',
  })
  successorRecordId: string;

  @ApiProperty({
    description:
      'The predecessor of the edge, or null when the successor is a root of ' +
      'the lineage.',
    format: 'uuid',
    nullable: true,
  })
  predecessorRecordId: string | null;

  @ApiProperty({
    description: 'What the successor inherits from the predecessor.',
    maxLength: 100,
  })
  inheritanceType: string;

  @ApiProperty({
    description:
      'Whether the edge came from the Research Baseline Lineage import ' +
      'rather than from a person asserting it.',
  })
  rblOriginFlag: boolean;

  @ApiProperty({
    description:
      'OUTBOUND when the record in the path is the successor of the edge, ' +
      'INBOUND when it is the predecessor.',
    enum: ['OUTBOUND', 'INBOUND'],
  })
  direction: 'OUTBOUND' | 'INBOUND';

  @ApiProperty({
    description: 'When the edge was recorded.',
  })
  createdAt: string;
}
