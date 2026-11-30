import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { AcademicDegreeEnum } from './academic-degree.enum.js';
import { AcademicRankEnum } from './academic-rank.enum.js';

/**
 * The account fields a researcher may correct on their own profile.
 *
 * These columns live on `users`, not on `researcher_profiles`: the name and
 * the academic rank and degree are institutional account attributes, so a
 * researcher has to be able to fix a typo in them without an administrator.
 * They were previously writable only through `PATCH /users/:id`, which is
 * ADMIN-only.
 *
 * The rank and the degree are **closed sets**. They used to be free text,
 * which let anybody write "PGS", "GS" or "PhD" into the same column and
 * left every consumer — the profile header, the CV export, the search
 * index — to guess what it meant. They are codes now, and the labels are
 * resolved per locale when the name is displayed.
 *
 * `orcidId` is deliberately **not** here. It drives the OpenAlex ORCID
 * path, so it has to be verified rather than self-asserted — a researcher
 * who claims an ORCID that belongs to somebody else would pull another
 * person's bibliography.
 *
 * `email` and `userType` stay ADMIN-only: they are the account's identity
 * and its privilege level, not the researcher's own description.
 */
export class UpdateProfileAccountDto {
  @ApiPropertyOptional({
    description:
      'Full display name of the researcher. Required to be non-blank when sent.',
    example: 'Nguyễn Văn A',
    maxLength: 255,
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsOptional()
  @IsString({ message: 'full_name_invalid' })
  @IsNotEmpty({ message: 'full_name_required' })
  @MaxLength(255, { message: 'full_name_too_long' })
  fullName?: string;

  @ApiPropertyOptional({
    description:
      'Department or administrative unit. Required to be non-blank when sent.',
    example: 'Software Engineering',
    maxLength: 255,
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsOptional()
  @IsString({ message: 'department_unit_invalid' })
  @IsNotEmpty({ message: 'department_unit_required' })
  @MaxLength(255, { message: 'department_unit_too_long' })
  departmentUnit?: string;

  @ApiPropertyOptional({
    description:
      'The academic rank (học hàm). Omit to leave it unchanged; NONE clears it.',
    enum: AcademicRankEnum,
    example: AcademicRankEnum.ASSOC_PROF,
  })
  @IsOptional()
  @IsEnum(AcademicRankEnum, { message: 'academic_rank_invalid' })
  academicRank?: AcademicRankEnum;

  @ApiPropertyOptional({
    description:
      'The academic degree (học vị). Omit to leave it unchanged; NONE clears it.',
    enum: AcademicDegreeEnum,
    example: AcademicDegreeEnum.PHD,
  })
  @IsOptional()
  @IsEnum(AcademicDegreeEnum, { message: 'academic_degree_invalid' })
  academicDegree?: AcademicDegreeEnum;

  @ApiPropertyOptional({
    description:
      'The identifiers of the research subfields the researcher specializes in. ' +
      'These are the "lĩnh vực chuyên môn" — the fields they are qualified ' +
      'in, not the topics they are currently curious about. Send the full ' +
      'set to replace the stored one.',
    type: [String],
    format: 'uuid',
    example: ['b0000000-0000-0000-0000-000000000001'],
  })
  @IsOptional()
  @IsArray({ message: 'major_ids_invalid' })
  @ArrayMaxSize(20, { message: 'major_ids_too_many' })
  @IsUUID('4', { each: true, message: 'major_ids_invalid' })
  majorIds?: string[];
}
