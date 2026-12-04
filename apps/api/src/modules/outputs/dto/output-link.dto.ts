import { ApiProperty } from '@nestjs/swagger';
import { OutputLinkType } from '../output-link-vocabulary.js';

/**
 * The relation between two artifacts.
 *
 * The vocabulary is about the physical life of a work, NOT about the
 * knowledge it carries. A finding that stands on another finding lives in
 * `record_lineage`; a work that cites another work lives in
 * `knowledge_graph_edges`.
 */
export class CreateOutputLinkDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    description:
      'The work this link points at — the earlier or the contained one.',
  })
  targetOutputId!: string;

  @ApiProperty({
    enum: Object.values(OutputLinkType),
    description:
      'The relation between the two works. PREPRINT_OF and ' +
      'PUBLISHED_VERSION_OF are the two ends of one version chain; ' +
      'SUPPLEMENTS and SUPPLEMENTED_BY are its two ends as well; ' +
      'DERIVED_FROM points at the work this one was derived from; ' +
      'CONCURRENT_WITH says the two appeared at the same time.',
  })
  linkType!: OutputLinkType;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Why the relation holds, in the words of the person asserting it.',
  })
  note?: string | null;
}
