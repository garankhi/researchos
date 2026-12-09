import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AcademicDegree, StudyMode } from '@researchos/database';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const degrees = [
  AcademicDegree.BACHELOR,
  AcademicDegree.MASTER,
  AcademicDegree.PHD,
  AcademicDegree.DSC,
];

export const educationCountries = (
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ ' +
  'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR ' +
  'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT ' +
  'JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN ' +
  'MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT ' +
  'PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL ' +
  'TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'
).split(' ');

export class EducationLocationQueryDto {
  @ApiPropertyOptional({ description: 'ISO 3166-1 alpha-2 country code.' })
  @IsOptional()
  @IsIn(educationCountries)
  countryCode?: string;
}

export class EducationLocationsDto {
  @ApiProperty({
    type: [String],
    description: 'ISO 3166-1 alpha-2 country codes.',
  })
  countries!: string[];

  @ApiProperty({
    type: [String],
    description:
      'Cities in the requested country, from the institution catalogue.',
  })
  cities!: string[];
}

export class SaveEducationDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Institution selected from the reference catalogue.',
  })
  @IsUUID()
  institutionId!: string;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    maximum: 12,
    description: 'Month the programme started.',
  })
  @IsInt()
  @Min(1)
  @Max(12)
  startMonth!: number;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    maximum: 9999,
    description: 'Year the programme started.',
  })
  @IsInt()
  @Min(1)
  @Max(9999)
  startYear!: number;

  @ApiPropertyOptional({
    type: 'integer',
    nullable: true,
    minimum: 1,
    maximum: 12,
    description: 'Required for completed programmes.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  endMonth?: number | null;

  @ApiPropertyOptional({
    type: 'integer',
    nullable: true,
    minimum: 1,
    maximum: 9999,
    description: 'Graduation year for completed programmes.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(9999)
  endYear?: number | null;

  @ApiProperty({
    type: Boolean,
    description: 'Whether the researcher is currently enrolled.',
  })
  @IsBoolean()
  isCurrent!: boolean;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: 255,
    description: 'Field of study or specialisation.',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(255)
  fieldOfStudy?: string | null;

  @ApiProperty({
    enum: degrees,
    enumName: 'EducationDegreeLevel',
    description: 'Degree level of the programme.',
  })
  @IsIn(degrees)
  degreeLevel!: (typeof degrees)[number];

  @ApiProperty({
    enum: StudyMode,
    enumName: 'EducationStudyMode',
    description: 'Mode in which the programme is or was taught.',
  })
  @IsIn(Object.values(StudyMode))
  studyMode!: StudyMode;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'ISO 3166-1 alpha-2 country code.',
  })
  @IsOptional()
  @IsIn(educationCountries)
  countryCode?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: 255,
    description: 'City reference value for the selected country.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  cityCode?: string | null;
}

export class EducationResponseDto extends SaveEducationDto {
  @ApiProperty({ format: 'uuid', description: 'Education entry ID.' })
  id!: string;

  @ApiProperty({
    type: String,
    description: 'Display name of the selected institution.',
  })
  institutionName!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'API path serving the cached logo of the selected institution, or null when none is stored.',
  })
  logoUrl!: string | null;
}
