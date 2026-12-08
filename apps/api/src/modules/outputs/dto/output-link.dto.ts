import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import {
  OutputLinkType,
  OUTPUT_LINK_RESPONSE_TYPES,
} from '../output-link-vocabulary.js';

/**
 * The relation between two artifacts.
 *
 * The vocabulary is about the physical life of a work, NOT about the
 * knowledge it carries. A record that stands on another record lives in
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
  @IsUUID(undefined, { message: 'id_uuid' })
  targetOutputId!: string;

  /**
   * The relation between the two works.
   *
   * `LINKED_ARTICLE` is the one the creation flow writes by itself, and
   * the one a person may also assert by hand: the work names the article
   * it belongs to. It carries stricter rules than the others — the
   * article has to be an article, it has to be the caller's own, and a
   * work may name only one — and the service enforces them whichever
   * way the link was made.
   */
  @ApiProperty({
    enum: OUTPUT_LINK_RESPONSE_TYPES,
    description:
      'The relation between the two works. PREPRINT_OF and ' +
      'PUBLISHED_VERSION_OF are the two ends of one version chain; ' +
      'SUPPLEMENTS and SUPPLEMENTED_BY are its two ends as well; ' +
      'DERIVED_FROM points at the work this one was derived from; ' +
      'CONCURRENT_WITH says the two appeared at the same time; ' +
      'LINKED_ARTICLE names the article a work belongs to.',
  })
  @IsIn(OUTPUT_LINK_RESPONSE_TYPES, { message: 'output_link_type_invalid' })
  linkType!: OutputLinkType | 'LINKED_ARTICLE';

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Why the relation holds, in the words of the person asserting it.',
  })
  @IsOptional()
  @IsString({ message: 'output_link_note_invalid' })
  @MaxLength(2000, { message: 'output_link_note_too_long' })
  note?: string | null;
}
