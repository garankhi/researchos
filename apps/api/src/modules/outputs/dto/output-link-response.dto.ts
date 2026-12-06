import { ApiProperty } from '@nestjs/swagger';
import {
  OUTPUT_LINK_RESPONSE_TYPES,
  type OutputLinkResponseType,
} from '../output-link-vocabulary.js';

/**
 * One link of a work, read from that work's point of view.
 *
 * `direction` says whether the work in the path is the SOURCE of the
 * link (it asserts the relation) or the TARGET of it (the other work
 * asserts it). `linkType` is already the type seen from the path's side,
 * so a `PREPRINT_OF` row read from its target reads as
 * `PUBLISHED_VERSION_OF`.
 */
export class OutputLinkResponseDto {
  @ApiProperty({
    description: 'Unique identifier of the link.',
    format: 'uuid',
  })
  id: string;

  @ApiProperty({
    description: 'The work the link is about, seen from the work in the path.',
    format: 'uuid',
  })
  otherOutputId: string;

  @ApiProperty({
    description:
      'The relation between the two works, seen from the work in the path.',
    enum: OUTPUT_LINK_RESPONSE_TYPES,
  })
  linkType: OutputLinkResponseType;

  @ApiProperty({
    description:
      'SOURCE when the work in the path asserts the relation, TARGET when ' +
      'the other work asserts it.',
    enum: ['SOURCE', 'TARGET'],
  })
  direction: 'SOURCE' | 'TARGET';

  @ApiProperty({
    description:
      'The title of the other work, so the reader does not need a second ' +
      'request to recognise it.',
    nullable: true,
  })
  otherTitle: string | null;

  @ApiProperty({
    description: 'The DOI of the other work, or null.',
    nullable: true,
  })
  otherDoi: string | null;

  @ApiProperty({
    description: 'Who asserted the relation, or null when the account is gone.',
    format: 'uuid',
    nullable: true,
  })
  createdBy: string | null;

  @ApiProperty({
    description:
      'Why the relation holds, in the words of the person who asserted it.',
    nullable: true,
  })
  note: string | null;

  @ApiProperty({
    description: 'When the link was recorded.',
  })
  createdAt: string;
}
