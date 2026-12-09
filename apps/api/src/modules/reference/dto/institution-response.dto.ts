import { ApiProperty } from '@nestjs/swagger';

/**
 * One institution of the reference table.
 *
 * The country and the city come from the registry, so the affiliation
 * form shows where the institution is without asking the researcher.
 */
export class InstitutionResponseDto {
  @ApiProperty({
    description: 'The internal id of the institution.',
    format: 'uuid',
  })
  id: string;

  @ApiProperty({
    description: 'The ROR id of the institution.',
    example: '03esj4g97',
  })
  ror: string;

  @ApiProperty({
    description: 'The display name of the institution.',
    example: 'FPT University',
  })
  name: string;

  @ApiProperty({
    description: 'The Vietnamese name of the institution, when it has one.',
    example: 'Trường Đại học FPT',
    type: 'string',
    nullable: true,
  })
  nameVi: string | null;

  @ApiProperty({
    description: 'The ISO 3166-1 alpha-2 country code.',
    example: 'VN',
    type: 'string',
    nullable: true,
  })
  countryCode: string | null;

  @ApiProperty({
    description: 'The country subdivision code: the state, province or region.',
    example: 'HN',
    type: 'string',
    nullable: true,
  })
  countrySubdivisionCode: string | null;

  @ApiProperty({
    description: 'The city of the institution.',
    example: 'Hanoi',
    type: 'string',
    nullable: true,
  })
  city: string | null;

  @ApiProperty({
    description:
      'The kinds of organisation the institution is, as the registry types them.',
    type: [String],
    example: ['education'],
  })
  types: string[];

  @ApiProperty({
    description:
      'API path serving the cached logo of the institution, or null when none is stored.',
    example:
      '/reference/institutions/11bd9e99-7c25-4711-bcc7-b28f0a9c500d/logo',
    type: 'string',
    nullable: true,
  })
  logoUrl: string | null;
}
