import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  AFFILIATION_MAX_YEAR,
  AFFILIATION_MIN_YEAR,
} from './onboarding-affiliation.dto.js';

/**
 * The payload of one affiliation the researcher adds or edits.
 *
 * ## What a stint is
 *
 * An affiliation is a **stint**: the institution, the department, the
 * position, the period, and whether it is still running. A researcher
 * may hold several stints at the same institution — the same place in
 * two different years, or two different positions in the same year — so
 * the payload describes a whole stint rather than an institution.
 *
 * ## Why the institution comes from the reference table
 *
 * The institution is picked from the seeded list rather than typed, so
 * the history stays joinable with the reference data. The id is the
 * internal one; the OpenAlex id is kept alongside it so a row the
 * platform prefilled stays traceable.
 *
 * ## Why a department and a position may be free text
 *
 * The lists are not exhaustive, and a researcher who worked in a
 * department the list does not have still has to be able to say so. A
 * free-text value creates the row, so the column is never null and the
 * history stays queryable.
 *
 * ## Why the months may be absent
 *
 * OpenAlex reports years only, so a row the platform prefilled has no
 * months. The researcher fills them in when they edit the stint, and
 * until then they stay null.
 */
export class UpsertAffiliationDto {
  @ApiProperty({
    description: 'The internal id of the institution in the reference table.',
    format: 'uuid',
    type: 'string',
  })
  @IsUUID('4', { message: 'affiliation_institution_ref_id_invalid' })
  institutionRefId: string;

  @ApiPropertyOptional({
    description:
      'The internal id of the department, when the researcher picked one from the list.',
    format: 'uuid',
    type: 'string',
    nullable: true,
  })
  @IsOptional()
  @IsUUID('4', { message: 'affiliation_department_id_invalid' })
  departmentId?: string | null;

  @ApiPropertyOptional({
    description:
      'The name of the department, when it is not in the list. It creates the department.',
    example: 'Faculty of Information Technology',
    maxLength: 255,
    nullable: true,
    type: 'string',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsOptional()
  @IsString({ message: 'affiliation_department_name_invalid' })
  @MaxLength(255, { message: 'affiliation_department_name_too_long' })
  departmentName?: string | null;

  @ApiPropertyOptional({
    description:
      'The internal id of the position, when the researcher picked one from the list.',
    format: 'uuid',
    type: 'string',
    nullable: true,
  })
  @IsOptional()
  @IsUUID('4', { message: 'affiliation_position_id_invalid' })
  positionId?: string | null;

  @ApiPropertyOptional({
    description:
      'The name of the position, when it is not in the list. It creates the position.',
    example: 'Lecturer',
    maxLength: 255,
    nullable: true,
    type: 'string',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsOptional()
  @IsString({ message: 'affiliation_position_name_invalid' })
  @MaxLength(255, { message: 'affiliation_position_name_too_long' })
  positionName?: string | null;

  @ApiPropertyOptional({
    description: 'The month the affiliation started, 1 to 12.',
    example: 9,
    type: Number,
    nullable: true,
  })
  @Type(() => Number)
  @IsOptional()
  @IsInt({ message: 'affiliation_start_month_invalid' })
  @Min(1, { message: 'affiliation_start_month_invalid' })
  @Max(12, { message: 'affiliation_start_month_invalid' })
  startMonth?: number | null;

  @ApiPropertyOptional({
    description: 'The first year the affiliation held.',
    example: 2020,
    type: Number,
    nullable: true,
  })
  @Type(() => Number)
  @IsOptional()
  @IsInt({ message: 'affiliation_year_start_invalid' })
  @Min(AFFILIATION_MIN_YEAR, { message: 'affiliation_year_start_invalid' })
  @Max(AFFILIATION_MAX_YEAR, { message: 'affiliation_year_start_invalid' })
  yearStart?: number | null;

  @ApiPropertyOptional({
    description:
      'The month the affiliation ended, 1 to 12. It is null while the affiliation is running.',
    example: 6,
    type: Number,
    nullable: true,
  })
  @Type(() => Number)
  @IsOptional()
  @IsInt({ message: 'affiliation_end_month_invalid' })
  @Min(1, { message: 'affiliation_end_month_invalid' })
  @Max(12, { message: 'affiliation_end_month_invalid' })
  endMonth?: number | null;

  @ApiPropertyOptional({
    description:
      'The last year the affiliation held. It is null while the affiliation is running.',
    example: 2026,
    type: Number,
    nullable: true,
  })
  @Type(() => Number)
  @IsOptional()
  @IsInt({ message: 'affiliation_year_end_invalid' })
  @Min(AFFILIATION_MIN_YEAR, { message: 'affiliation_year_end_invalid' })
  @Max(AFFILIATION_MAX_YEAR, { message: 'affiliation_year_end_invalid' })
  yearEnd?: number | null;

  @ApiPropertyOptional({
    description:
      'Whether the researcher is still at this institution. When it is true, there is no end date.',
    example: true,
    type: Boolean,
  })
  @IsOptional()
  @IsBoolean({ message: 'affiliation_is_current_invalid' })
  isCurrent?: boolean;

  @ApiPropertyOptional({
    description: 'What the researcher did there.',
    example: 'Taught the distributed systems course.',
    maxLength: 500,
    nullable: true,
    type: 'string',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsOptional()
  @IsString({ message: 'affiliation_description_invalid' })
  @MaxLength(500, { message: 'affiliation_description_too_long' })
  description?: string | null;
}

/**
 * The payload of an affiliation the researcher adds.
 *
 * The add is a full record: a stint that is added is stated in one go.
 */
export class CreateAffiliationDto extends UpsertAffiliationDto {
  @ApiPropertyOptional({
    description:
      'The OpenAlex institution id of the row, when the stint came from the prefilled timeline.',
    example: 'I109689652',
    maxLength: 255,
    nullable: true,
    type: 'string',
  })
  @IsOptional()
  @IsString({ message: 'affiliation_openalex_institution_id_invalid' })
  @MaxLength(255, { message: 'affiliation_openalex_institution_id_too_long' })
  openalexInstitutionId?: string | null;
}

/**
 * The payload of an affiliation the researcher edits.
 *
 * The edit is a full record too, for the same reason the add is: the
 * form holds the whole stint, and a patch would leave the caller to
 * work out which half of the form is authoritative.
 */
export class UpdateAffiliationDto extends UpsertAffiliationDto {}
