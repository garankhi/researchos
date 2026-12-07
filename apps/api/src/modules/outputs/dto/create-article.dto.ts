import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OutputType } from '@researchos/database';
import { Transform, Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  submittedValue,
  trimText,
} from '../../../common/dto/submitted-value.js';
import {
  MANUAL_OUTPUT_TYPES,
  MANUAL_OUTPUT_TYPE_VALUES,
  type ManualOutputType,
} from '../output-type-vocabulary.js';
import {
  articlePdfVisibilities,
  type ArticlePdfVisibility,
} from './article-pdf.dto.js';
import { OutputScopeDto } from './output-scope.dto.js';

export class CreateArticleAuthorDto {
  @ApiProperty({
    type: String,
    description: 'Name as it appears in the confirmed byline.',
    maxLength: 255,
    example: 'Nguyen Minh',
  })
  @Transform(trimText)
  @IsString({ message: 'author_name_invalid' })
  @IsNotEmpty({ message: 'author_name_invalid' })
  @MaxLength(255, { message: 'author_name_invalid' })
  displayName!: string;

  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'ResearchOS account explicitly selected for this author.',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'id_uuid' })
  userId?: string | null;
}

export class CreateArticleDto {
  @ApiPropertyOptional({
    enum: [...MANUAL_OUTPUT_TYPE_VALUES],
    default: OutputType.ARTICLE,
    description:
      'The kind of work this is. A work created inside the platform is ' +
      'one of five kinds — Paper (article), Dataset, Software, Report or ' +
      'Patent — and the wider import vocabulary is not offered here.',
    example: OutputType.ARTICLE,
  })
  @Transform(trimText)
  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(MANUAL_OUTPUT_TYPES, { message: 'output_type_invalid' })
  outputType?: ManualOutputType;

  @ApiPropertyOptional({
    type: OutputScopeDto,
    description:
      'Where the Article is posted. Defaults to a personal post. Posting ' +
      'inside a group or a project hands the post to that container: the ' +
      'poster keeps the right to edit the content, but the container leads ' +
      'decide who may read it. The scope is fixed at creation.',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateNested({ each: true, message: 'output_scope_invalid' })
  @Type(() => OutputScopeDto)
  scope?: OutputScopeDto;

  @ApiProperty({ type: String, maxLength: 500, description: 'Article title.' })
  @Transform(trimText)
  @IsString({ message: 'title_invalid' })
  @IsNotEmpty({ message: 'title_required' })
  @MaxLength(500, { message: 'revision_title_too_long' })
  title!: string;

  @ApiProperty({
    type: [CreateArticleAuthorDto],
    minItems: 1,
    description: 'The confirmed byline in publication order.',
  })
  @IsArray({ message: 'article_authors_invalid' })
  @ArrayNotEmpty({ message: 'article_authors_invalid' })
  @IsObject({ each: true, message: 'article_authors_invalid' })
  @ValidateNested({ each: true, message: 'article_authors_invalid' })
  @Type(() => CreateArticleAuthorDto)
  authors!: CreateArticleAuthorDto[];

  @ApiProperty({
    type: String,
    maxLength: 10,
    example: '18-11-2026',
    description:
      'Publication date as YYYY, YYYY-MM, YYYY-MM-DD or DD-MM-YYYY. Partial dates retain their precision.',
  })
  @Transform(trimText)
  @IsString({ message: 'publication_date_invalid' })
  @IsNotEmpty({ message: 'publication_date_required' })
  @MaxLength(10, { message: 'publication_date_invalid' })
  publicationDate!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'https://doi.org/10.1234/article',
    description:
      'A DOI, optionally prefixed by doi: or a doi.org resolver URL.',
  })
  @Transform(trimText)
  @IsOptional()
  @IsString({ message: 'doi_invalid' })
  doi?: string | null;

  @ApiPropertyOptional({
    type: String,
    description: 'Article abstract.',
    maxLength: 20_000,
    nullable: true,
  })
  @Transform(trimText)
  @IsOptional()
  @IsString({ message: 'abstract_invalid' })
  @MaxLength(20_000, { message: 'abstract_too_long' })
  abstract?: string | null;

  @ApiPropertyOptional({
    type: String,
    description: 'Journal name, returned as venue on the revision.',
    maxLength: 255,
    nullable: true,
  })
  @Transform(trimText)
  @IsOptional()
  @IsString({ message: 'venue_invalid' })
  @MaxLength(255, { message: 'venue_too_long' })
  journal?: string | null;

  @ApiPropertyOptional({
    type: String,
    description: 'Journal volume.',
    maxLength: 50,
    nullable: true,
  })
  @Transform(trimText)
  @IsOptional()
  @IsString({ message: 'article_volume_invalid' })
  @MaxLength(50, { message: 'article_volume_invalid' })
  volume?: string | null;

  @ApiPropertyOptional({
    type: String,
    description: 'Journal issue.',
    maxLength: 50,
    nullable: true,
  })
  @Transform(trimText)
  @IsOptional()
  @IsString({ message: 'article_issue_invalid' })
  @MaxLength(50, { message: 'article_issue_invalid' })
  issue?: string | null;

  @ApiPropertyOptional({
    type: String,
    description: 'Page range or article number.',
    maxLength: 100,
    nullable: true,
  })
  @Transform(trimText)
  @IsOptional()
  @IsString({ message: 'article_pages_invalid' })
  @MaxLength(100, { message: 'article_pages_invalid' })
  pages?: string | null;

  @ApiPropertyOptional({
    type: Boolean,
    description:
      'Whether the Article was peer-reviewed. Null means unspecified.',
    nullable: true,
  })
  @Transform(submittedValue)
  @IsOptional()
  @IsBoolean({ message: 'peer_reviewed_invalid' })
  peerReviewed?: boolean | null;

  @ApiPropertyOptional({
    type: 'array',
    items: { type: 'string', format: 'uuid' },
    description: 'Active ResearchOS Topic IDs confirmed by the submitter.',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsArray({ message: 'article_topics_invalid' })
  @IsUUID(undefined, { each: true, message: 'id_uuid' })
  topicIds?: string[];

  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    description: 'An unclaimed, verified PDF upload. Requires fileVisibility.',
  })
  @Transform(submittedValue)
  @ValidateIf(
    (dto: CreateArticleDto, value) =>
      value !== undefined || dto.fileVisibility !== undefined,
  )
  @IsUUID(undefined, { message: 'id_uuid' })
  uploadId?: string;

  @ApiPropertyOptional({
    type: 'array',
    items: { type: 'string', format: 'uuid' },
    nullable: true,
    description:
      'The research records this Article was written from — the validated ' +
      'findings the paper reports. One paper usually rests on more than ' +
      'one finding, so several may be named; each of them must be ' +
      'readable by the caller. Omit the field for a work that has no ' +
      'finding behind it.',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsArray({ message: 'article_source_records_invalid' })
  @IsUUID(undefined, { each: true, message: 'id_uuid' })
  sourceRecordIds?: string[] | null;

  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'The article this work is linked to — the artifact behind, or ' +
      'accompanying, it. Accepted for a Dataset, a Software or a ' +
      'Report; refused for an Article and for a Patent. The caller must ' +
      'own the named article.',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'id_uuid' })
  linkedArticleId?: string | null;

  @ApiPropertyOptional({
    type: String,
    format: 'uri',
    maxLength: 2000,
    nullable: true,
    description:
      'Where the work itself lives — the repository of a Software, for ' +
      'example. Stored as the revision’s publisher link.',
  })
  @Transform(trimText)
  @IsOptional()
  @IsUrl({}, { message: 'external_url_invalid' })
  @MaxLength(2000, { message: 'external_url_too_long' })
  repositoryUrl?: string | null;

  @ApiPropertyOptional({
    enum: [...articlePdfVisibilities],
    description: 'Visibility of the attached PDF. Requires uploadId.',
  })
  @Transform(submittedValue)
  @ValidateIf(
    (dto: CreateArticleDto, value) =>
      value !== undefined || dto.uploadId !== undefined,
  )
  @IsIn([...articlePdfVisibilities], { message: 'output_visibility_invalid' })
  fileVisibility?: ArticlePdfVisibility;
}

export class CreateArticleResponseDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    description: 'Created Article ID.',
  })
  outputId!: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    description: 'First released revision ID.',
  })
  revisionId!: string;
}
