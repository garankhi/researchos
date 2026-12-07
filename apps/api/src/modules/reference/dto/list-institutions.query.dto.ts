import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/**
 * The query of the institution search.
 *
 * The search runs against the pre-folded search text of an institution,
 * so it is accent-insensitive: "truong dai hoc fpt" finds "Trường Đại học
 * FPT". The term is not folded again on the server.
 */
export class ListInstitutionsQueryDto {
  @ApiPropertyOptional({
    description:
      'The term to search for. It is matched against the name and the aliases of the institution, without regard for accents and case. Omit it to list the institutions by name.',
    example: 'truong dai hoc fpt',
    maxLength: 255,
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsOptional()
  @IsString({ message: 'institution_search_invalid' })
  @MaxLength(255, { message: 'institution_search_too_long' })
  q?: string;

  @ApiPropertyOptional({
    description: 'The ISO 3166-1 alpha-2 country code to narrow the search to.',
    example: 'VN',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsOptional()
  @IsString({ message: 'institution_country_code_invalid' })
  @Matches(/^[A-Z]{2}$/, { message: 'institution_country_code_invalid' })
  countryCode?: string;

  @ApiPropertyOptional({
    description: 'How many institutions to return.',
    example: 20,
    minimum: 1,
    maximum: 100,
    default: 20,
  })
  @Type(() => Number)
  @IsOptional()
  @IsInt({ message: 'institution_limit_invalid' })
  @Min(1, { message: 'institution_limit_invalid' })
  @Max(100, { message: 'institution_limit_invalid' })
  limit?: number;

  @ApiPropertyOptional({
    description: 'How many institutions to skip.',
    example: 0,
    minimum: 0,
    default: 0,
  })
  @Type(() => Number)
  @IsOptional()
  @IsInt({ message: 'institution_offset_invalid' })
  @Min(0, { message: 'institution_offset_invalid' })
  offset?: number;
}
