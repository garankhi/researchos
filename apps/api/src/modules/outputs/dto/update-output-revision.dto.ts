import { ApiPropertyOptional } from '@nestjs/swagger';
import { OUTPUT_TYPES, OutputType } from '@researchos/database';
import { Transform, type TransformFnParams } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { trimText } from '../../../common/dto/submitted-value.js';

/**
 * Trims and upper-cases a submitted output type.
 *
 * The vocabulary is upper-case (`DATASET`), but a person may type
 * `Dataset`. The value is normalised **before** the enum check, so the
 * check sees the canonical form and the stored value is canonical too.
 */
function normalizeOutputType({ value }: TransformFnParams): unknown {
  return typeof value === 'string' ? value.trim().toUpperCase() : value;
}

/**
 * The editable metadata of a work's draft revision.
 *
 * Every field is optional: a partial update sends only what changed, and
 * an absent field keeps its stored value. A nullable field sent as
 * `null` clears the stored value.
 *
 * `authorsSnapshot` is deliberately absent. The snapshot is shared with
 * `output_authors` and with the accept path's authorship resolution
 * (`resolveAuthorId` matches the caller's ORCID against it), so editing
 * it here would break the authorship mapping for co-authors.
 */
export class UpdateOutputRevisionDto {
  @ApiPropertyOptional({
    description: 'Title of the work. Must not be blank once released.',
    type: String,
    maxLength: 500,
    example: 'Deep Learning for Medical Image Classification',
  })
  @IsOptional()
  @IsString({ message: 'title_invalid' })
  @MaxLength(500, { message: 'revision_title_too_long' })
  title?: string;

  @ApiPropertyOptional({
    description:
      'Abstract or summary of the work. Send null to clear the stored abstract.',
    type: String,
    nullable: true,
  })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsString({ message: 'abstract_invalid' })
  @MaxLength(20000, { message: 'abstract_too_long' })
  abstract?: string | null;

  @ApiPropertyOptional({
    description:
      'Publication venue or journal name. Send null to clear the stored venue.',
    type: String,
    nullable: true,
    maxLength: 255,
  })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsString({ message: 'venue_invalid' })
  @MaxLength(255, { message: 'venue_too_long' })
  venue?: string | null;

  @ApiPropertyOptional({
    description:
      'Year-only metadata for drafts without a stored publication date. If sent with publicationDate, it must match the year in that date.',
    type: Number,
    nullable: true,
    minimum: 1000,
    maximum: 9999,
    example: 2026,
  })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsInt({ message: 'publication_year_invalid' })
  @Min(1000, { message: 'publication_year_invalid' })
  @Max(9999, { message: 'publication_year_invalid' })
  publicationYear?: number | null;

  @ApiPropertyOptional({
    description:
      'Publication date as YYYY, YYYY-MM, YYYY-MM-DD or DD-MM-YYYY. The supplied precision is preserved and the year is derived from the date.',
    type: String,
    maxLength: 10,
    example: '28-02-2025',
  })
  @Transform(trimText)
  @ValidateIf((_object, value) => value !== undefined)
  @IsString({ message: 'publication_date_invalid' })
  @MaxLength(10, { message: 'publication_date_invalid' })
  publicationDate?: string;

  @ApiPropertyOptional({
    description:
      'External URL pointing to the publication source. Send null to clear the stored link.',
    type: String,
    nullable: true,
  })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsUrl({}, { message: 'external_url_invalid' })
  @MaxLength(2000, { message: 'external_url_too_long' })
  externalUrl?: string | null;

  @ApiPropertyOptional({
    description:
      'Type classification of the work. Must be one of the platform ' +
      'output types (e.g. ARTICLE, DATASET, SOFTWARE, POSTER).',
    enum: OUTPUT_TYPES,
    maxLength: 50,
    example: 'ARTICLE',
  })
  // `null` is not a value the field can hold — the column is not
  // nullable — so it is validated rather than skipped. `undefined`
  // (the field absent) is the only thing that means "leave it alone".
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(normalizeOutputType)
  @IsEnum(OutputType, { message: 'output_type_invalid' })
  @MaxLength(50, { message: 'output_type_too_long' })
  outputType?: OutputType;
}
