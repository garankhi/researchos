import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * One affiliation of a researcher.
 *
 * The country and the city are carried alongside the institution because
 * the form shows them read-only: they are a property of the institution,
 * and the researcher does not get to state them.
 */
export class ProfileAffiliationResponseDto {
  @ApiProperty({
    description: 'Unique identifier of the affiliation.',
    format: 'uuid',
  })
  id: string;

  @ApiProperty({
    description: 'The internal id of the institution in the reference table.',
    format: 'uuid',
    nullable: true,
  })
  institutionRefId: string | null;

  @ApiProperty({
    description: 'The ROR id of the institution.',
    example: '05dxps055',
    nullable: true,
  })
  ror: string | null;

  @ApiProperty({
    description: 'The OpenAlex institution id the row was prefilled from.',
    example: 'I109689652',
    nullable: true,
  })
  openalexInstitutionId: string | null;

  @ApiProperty({
    description: 'The display name of the institution.',
    example: 'FPT University',
  })
  name: string;

  @ApiProperty({
    description: 'The ISO 3166-1 alpha-2 country code of the institution.',
    example: 'VN',
    nullable: true,
  })
  countryCode: string | null;

  @ApiProperty({
    description: 'The city of the institution.',
    example: 'Ha Noi',
    nullable: true,
  })
  city: string | null;

  @ApiProperty({
    description: 'The kind of institution.',
    example: 'EDUCATION',
    nullable: true,
  })
  institutionType: string | null;

  @ApiProperty({
    description: 'The internal id of the department.',
    format: 'uuid',
    nullable: true,
  })
  departmentId: string | null;

  @ApiProperty({
    description: 'The name of the department.',
    example: 'Faculty of Information Technology',
    nullable: true,
  })
  departmentName: string | null;

  @ApiProperty({
    description: 'The internal id of the position.',
    format: 'uuid',
    nullable: true,
  })
  positionId: string | null;

  @ApiProperty({
    description: 'The name of the position.',
    example: 'Lecturer',
    nullable: true,
  })
  positionName: string | null;

  @ApiProperty({
    description: 'The month the affiliation started, 1 to 12.',
    example: 9,
    nullable: true,
  })
  startMonth: number | null;

  @ApiProperty({
    description: 'The first year the affiliation held.',
    example: 2020,
    nullable: true,
  })
  yearStart: number | null;

  @ApiProperty({
    description: 'The month the affiliation ended, 1 to 12.',
    example: 6,
    nullable: true,
  })
  endMonth: number | null;

  @ApiProperty({
    description: 'The last year the affiliation held.',
    example: 2026,
    nullable: true,
  })
  yearEnd: number | null;

  @ApiProperty({
    description: 'Whether the researcher is still at this institution.',
  })
  isCurrent: boolean;

  @ApiProperty({
    description: 'Whether this is the affiliation the researcher is at now.',
  })
  isPrimary: boolean;

  @ApiPropertyOptional({
    description: 'What the researcher did there.',
    example: 'Taught the distributed systems course.',
    nullable: true,
  })
  description: string | null;
}
