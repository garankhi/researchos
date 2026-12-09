import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, PrismaService } from '@researchos/database';
import { institutionLogoUrlFor } from '../reference/institution-logo-url.js';
import {
  educationCountries,
  type EducationLocationsDto,
  type EducationResponseDto,
  type SaveEducationDto,
} from './dto/education.dto.js';

const include = {
  institutions: { select: { name: true, logo_storage_key: true } },
} as const;
type Education = Prisma.researcher_educationGetPayload<{
  include: typeof include;
}>;

@Injectable()
export class EducationService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string): Promise<EducationResponseDto[]> {
    const records = await this.prisma.researcher_education.findMany({
      where: { user_id: userId },
      orderBy: [
        { is_current: 'desc' },
        { start_year: 'desc' },
        { start_month: 'desc' },
        { id: 'asc' },
      ],
      include,
    });
    return records.map(toResponse);
  }

  async locations(countryCode?: string): Promise<EducationLocationsDto> {
    const records = countryCode
      ? await this.prisma.institutions.findMany({
          where: { country_code: countryCode, city: { not: null } },
          distinct: ['city'],
          select: { city: true },
          orderBy: { city: 'asc' },
        })
      : [];
    return {
      countries: educationCountries,
      cities: records.flatMap(({ city }) => (city ? [city] : [])),
    };
  }

  async create(
    userId: string,
    values: SaveEducationDto,
  ): Promise<EducationResponseDto> {
    const data = await this.validate(values);
    const record = await this.prisma.researcher_education.create({
      data: { ...data, user_id: userId },
      include,
    });
    return toResponse(record);
  }

  async update(
    userId: string,
    id: string,
    values: SaveEducationDto,
  ): Promise<EducationResponseDto> {
    const data = await this.validate(values);
    try {
      const record = await this.prisma.researcher_education.update({
        where: { id, user_id: userId },
        data,
        include,
      });
      return toResponse(record);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException('Education entry not found.');
      }
      throw error;
    }
  }

  async remove(userId: string, id: string): Promise<void> {
    const { count } = await this.prisma.researcher_education.deleteMany({
      where: { id, user_id: userId },
    });
    if (count === 0) throw new NotFoundException('Education entry not found.');
  }

  private async validate(values: SaveEducationDto) {
    const { startYear, startMonth, isCurrent } = values;
    const endYear = isCurrent ? null : (values.endYear ?? null);
    const endMonth = isCurrent ? null : (values.endMonth ?? null);
    if (
      !isCurrent &&
      (endYear === null ||
        endMonth === null ||
        endYear * 12 + endMonth < startYear * 12 + startMonth)
    ) {
      throw new BadRequestException(
        'A completed education entry requires a valid end date.',
      );
    }
    const institution = await this.prisma.institutions.findUnique({
      where: { id: values.institutionId },
      select: { id: true },
    });
    if (!institution)
      throw new BadRequestException(
        'Select an institution from the catalogue.',
      );

    const countryCode = values.countryCode ?? null;
    const cityCode = values.cityCode ?? null;
    if (
      cityCode !== null &&
      (!countryCode ||
        !(await this.prisma.institutions.findFirst({
          where: { country_code: countryCode, city: cityCode },
          select: { id: true },
        })))
    ) {
      throw new BadRequestException('Select a city in the selected country.');
    }

    return {
      institution_id: institution.id,
      start_month: startMonth,
      start_year: startYear,
      end_month: endMonth,
      end_year: endYear,
      is_current: isCurrent,
      field_of_study: values.fieldOfStudy || null,
      degree_level: values.degreeLevel,
      study_mode: values.studyMode,
      country_code: countryCode,
      city_code: cityCode,
    };
  }
}

function toResponse(record: Education): EducationResponseDto {
  return {
    id: record.id,
    institutionId: record.institution_id,
    institutionName: record.institutions.name,
    logoUrl: institutionLogoUrlFor(
      record.institution_id,
      record.institutions.logo_storage_key,
    ),
    startMonth: record.start_month,
    startYear: record.start_year,
    endMonth: record.end_month,
    endYear: record.end_year,
    isCurrent: record.is_current,
    fieldOfStudy: record.field_of_study,
    degreeLevel: record.degree_level as EducationResponseDto['degreeLevel'],
    studyMode: record.study_mode,
    countryCode: record.country_code,
    cityCode: record.city_code,
  };
}
