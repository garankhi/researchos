import { ApiProperty } from '@nestjs/swagger';
import {
  OutputAudience,
  OutputScopeType,
  ProjectType,
  SearchEntityType,
} from '@researchos/database';
import { PaginatedResultDto } from '../../../common/dto/pagination.dto.js';

/**
 * Where a research result matched in the full text of one of its PDFs.
 *
 * Only page numbers are returned: the text is indexed for search and never
 * leaves the server.
 */
export class FullTextMatchDto {
  @ApiProperty({
    description:
      'The output file whose text matched: of the matching PDFs the reader may open on the current revision, the one with the smallest id.',
    format: 'uuid',
    example: '55555555-5555-4555-8555-555555555555',
  })
  fileId: string;

  @ApiProperty({
    description:
      'Up to three page numbers (from 1, ascending, distinct) where a positive word of the query occurs in that file.',
    type: [Number],
    example: [3, 7],
  })
  pages: number[];
}

/**
 * A single permission-filtered search result item from `search_index`.
 *
 * The item is deliberately one flat shape for all five entity types: the
 * client branches on `entityType` and picks the field that carries the
 * subtitle for that tab.
 *
 * | `entityType` | title | body | authorsText |
 * | --- | --- | --- | --- |
 * | `OUTPUT` | work title | abstract | author names |
 * | `RESEARCHER` | researcher full name | bio | researcher full name |
 * | `GROUP` | group name | group description | group leader name |
 * | `OPPORTUNITY` | opportunity title | opportunity description | publishing group name |
 * | `PROJECT` | project title | project description | project lead name |
 *
 * `avatarUrl` is the one field that only the `RESEARCHER` row
 * carries: it is the researcher's avatar, and an output, a group and an
 * opportunity have none.
 *
 * The subtitle is a plain string, so a client cannot tell what it points
 * at. `subtitleEntityType` and `subtitleEntityId` say so: they name the
 * entity the subtitle refers to, which lets the client turn the subtitle
 * into a link to that entity's screen.
 *
 * A typed `subtitle` field was considered and rejected: it would add a
 * field the server has to keep in sync with the index, for a value the
 * client can already pick per tab.
 *
 * A project names four things — the project, the person who leads it,
 * the group it belongs to and its kind — and the index holds only the
 * title and the description. The subtitle can carry one of the two
 * names, so the rest travel in their own fields: `projectType`,
 * `leadId`, `leadName`, `groupId` and `groupName`. They are `null` for
 * every entity type but `PROJECT`.
 */
export class SearchResultItemDto {
  @ApiProperty({
    description:
      'Entity category of the indexed record (`OUTPUT`, `RESEARCHER`, `GROUP`, `OPPORTUNITY`, `PROJECT`, or `RESEARCH_RECORD`).',
    enum: SearchEntityType,
    example: SearchEntityType.OUTPUT,
  })
  entityType: SearchEntityType;

  @ApiProperty({
    description: 'Primary key UUID of the source entity.',
    format: 'uuid',
    example: '11111111-1111-4111-8111-111111111111',
  })
  entityId: string;

  @ApiProperty({
    description:
      'Current released revision UUID when `entityType` is `OUTPUT`; `null` for other entity types.',
    format: 'uuid',
    nullable: true,
    example: '22222222-2222-4222-8222-222222222222',
  })
  revisionId: string | null;

  @ApiProperty({
    description:
      'Owner UUID of the indexed record (output owner, researcher user ID, group lead ID, opportunity creator ID, or project lead ID).',
    format: 'uuid',
    nullable: true,
    example: '33333333-3333-4333-8333-333333333333',
  })
  ownerId: string | null;

  @ApiProperty({
    description:
      'Where an indexed work was posted: PERSONAL (its author owns it), ' +
      'GROUP (the group owns it) or PROJECT (the project owns it). ' +
      'PERSONAL for the other entity types, which carry no scope of ' +
      'their own.',
    enum: OutputScopeType,
    example: OutputScopeType.PERSONAL,
  })
  scopeType: OutputScopeType;

  @ApiProperty({
    description:
      'Who may read an indexed work: PRIVATE (the owner alone), CONTAINER ' +
      '(the narrow audience of the group or the project) or FPTU_COMMUNITY ' +
      '(every signed-in researcher).',
    enum: OutputAudience,
    example: OutputAudience.FPTU_COMMUNITY,
  })
  audience: OutputAudience;

  @ApiProperty({
    description:
      'Research group UUID scoping access when the work is scoped to a ' +
      'group or to a project inside one; `null` otherwise.',
    format: 'uuid',
    nullable: true,
    example: null,
  })
  accessGroupId: string | null;

  @ApiProperty({
    description: 'Display title of the matched entity.',
    example: 'Deep Learning for Medical Imaging',
  })
  title: string;

  @ApiProperty({
    description:
      'Secondary text of the matched entity (abstract, researcher bio, group description, opportunity description, or project description).',
    nullable: true,
    example: 'A survey of convolutional and transformer architectures...',
  })
  body: string | null;

  @ApiProperty({
    description:
      'Formatted author names, researcher full name, group leader name, publishing group name, or project lead name.',
    nullable: true,
    example: 'Nguyen Van A, Tran Thi B',
  })
  authorsText: string | null;

  @ApiProperty({
    description:
      "Kind of entity the subtitle refers to — `RESEARCHER` for a group leader, `GROUP` for an opportunity publishing group or the group that owns a project. `null` when the subtitle names no entity, as it does for an output's authors.",
    enum: SearchEntityType,
    nullable: true,
    example: SearchEntityType.RESEARCHER,
  })
  subtitleEntityType: SearchEntityType | null;

  @ApiProperty({
    description:
      'Kind of project, when `entityType` is `PROJECT`. `null` for every ' +
      'other entity type.',
    enum: ProjectType,
    nullable: true,
    example: ProjectType.COLLABORATIVE_RESEARCH,
  })
  projectType: ProjectType | null;

  @ApiProperty({
    description:
      'The uuid of the person who leads the project, when `entityType` is ' +
      '`PROJECT`. This is the primary leader — the oldest ' +
      '`PROJECT_LEADER` membership, tie-broken by the user id — and the ' +
      'same person the `ownerId` names. `null` for every other entity type, ' +
      'and for a project with no leader.',
    format: 'uuid',
    nullable: true,
    example: '22222222-2222-4222-8222-222222222222',
  })
  leadId: string | null;

  @ApiProperty({
    description:
      'The name of the person who leads the project, when `entityType` is ' +
      '`PROJECT`. `null` for every other entity type, and for a project ' +
      'with no leader.',
    type: String,
    nullable: true,
    example: 'Nguyen Van A',
  })
  leadName: string | null;

  @ApiProperty({
    description:
      'The uuid of the group the project belongs to, when `entityType` is ' +
      '`PROJECT` and the project is not standalone. `null` for every other ' +
      'entity type, and for a standalone project.',
    format: 'uuid',
    nullable: true,
    example: '55555555-5555-4555-8555-555555555555',
  })
  groupId: string | null;

  @ApiProperty({
    description:
      'The name of the group the project belongs to, when `entityType` is ' +
      '`PROJECT` and the project is not standalone. `null` for every other ' +
      'entity type, and for a standalone project.',
    type: String,
    nullable: true,
    example: 'Biomedical Imaging Group',
  })
  groupName: string | null;

  @ApiProperty({
    type: String,
    description:
      "Path of the researcher's avatar image, served by the API. `null` for every entity type but `RESEARCHER`, and `null` for a researcher whose profile carries no avatar. The path is resolved against the API origin by the client — it is never a storage key or a bucket URL.",
    nullable: true,
    example: '/profiles/1f0d2f2e-6f0a-4a2f-9f6b-2d1c9a3b7e11/avatar',
  })
  avatarUrl: string | null;

  @ApiProperty({
    description:
      'Primary key UUID of the entity the subtitle refers to; `null` when the subtitle names no entity.',
    format: 'uuid',
    nullable: true,
    example: '44444444-4444-4444-8444-444444444444',
  })
  subtitleEntityId: string | null;

  @ApiProperty({
    description:
      'Text relevance score, computed from the text alone (`BR-11`, `S-33`). ' +
      'Other tabs: `ts_rank` on the index vector. Research tab: ' +
      '`10 × tier + ts_rank(doc, q, 32)`, where the tier is 2 for a title ' +
      'match, 1 for an abstract or author match and 0 for a match in the ' +
      'PDF full text only. Tiers never overlap.',
    example: 20.0607927,
  })
  rank: number;

  @ApiProperty({
    description:
      'Research tab: where the work matched in the full text of a PDF the reader may open on its current revision; `null` when it did not, and for the other tabs.',
    type: () => FullTextMatchDto,
    nullable: true,
  })
  fullTextMatch: FullTextMatchDto | null;

  @ApiProperty({
    description: 'Timestamp when the search index entry was last updated.',
    format: 'date-time',
    example: '2026-11-10T12:00:00.000Z',
  })
  updatedAt: string;
}

/**
 * Paginated response payload for `GET /search`.
 */
export class PaginatedSearchResultsResponseDto extends PaginatedResultDto<SearchResultItemDto> {
  @ApiProperty({
    description: 'The search result items belonging to this page.',
    type: [SearchResultItemDto],
  })
  declare items: SearchResultItemDto[];
}
