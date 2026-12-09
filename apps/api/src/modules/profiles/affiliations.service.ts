import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, PrismaService } from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import { CodedHttpException } from '../../common/errors/error-codes.js';
import {
  affiliationKey,
  primaryAffiliationKey,
} from '../openalex/affiliation-primary.js';
import { institutionLogoUrlFor } from '../reference/institution-logo-url.js';
import { AffiliationLookups } from './affiliation-lookups.js';
import {
  CreateAffiliationDto,
  UpdateAffiliationDto,
} from './dto/affiliation.dto.js';
import { ProfileAffiliationResponseDto } from './dto/profile-affiliation-response.dto.js';

/**
 * The affiliation history of a researcher.
 *
 * ## What a row is
 *
 * A row is a **stint**: an institution, a department, a position, a
 * period, and whether it is still running. A researcher may hold
 * several stints at the same institution, so the row is not an
 * institution and is not keyed by one.
 *
 * ## Why the writes are whole records
 *
 * The add and the edit both take the whole stint. The form holds all
 * of it, so a patch would leave the caller to work out which half of
 * the form is authoritative.
 *
 * ## Why the months may be absent
 *
 * OpenAlex reports years only, so a prefilled row has no months. The
 * researcher fills them in when they edit the stint, and until then they
 * stay null.
 */
@Injectable()
export class AffiliationsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The affiliation history of a researcher.
   *
   * The primary affiliation comes first, then the rest by the end of
   * the stint, so the card shows where the researcher works now at the
   * top.
   */
  async findByUserId(userId: string): Promise<ProfileAffiliationResponseDto[]> {
    const rows = await this.prisma.researcher_affiliations.findMany({
      where: { user_id: userId },
      select: {
        id: true,
        institution_ref_id: true,
        ror: true,
        openalex_institution_id: true,
        name: true,
        country_code: true,
        institution_type: true,
        department_id: true,
        position_id: true,
        start_month: true,
        year_start: true,
        end_month: true,
        year_end: true,
        is_current: true,
        is_primary: true,
        description: true,
        institutions: { select: { city: true, logo_storage_key: true } },
        departments: { select: { name: true } },
        positions: { select: { name: true } },
      },
      orderBy: [{ is_primary: 'desc' }, { year_end: 'desc' }],
    });

    return rows.map((row) => this.toResponse(row));
  }

  /**
   * Adds a stint to the history.
   */
  async create(
    userId: string,
    dto: CreateAffiliationDto,
  ): Promise<ProfileAffiliationResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const institution = await AffiliationLookups.institution(
        tx,
        dto.institutionRefId,
      );

      if (!institution) {
        throw new CodedHttpException(
          domainErrorCodes.profiles.affiliationInstitutionInvalid,
          HttpStatus.BAD_REQUEST,
        );
      }

      const departmentId = await AffiliationLookups.department(
        tx,
        institution.id,
        dto.departmentId ?? null,
        dto.departmentName ?? null,
      );

      const positionId = await AffiliationLookups.position(
        tx,
        dto.positionId ?? null,
        dto.positionName ?? null,
      );

      this.requireConsistentPeriod(dto);

      const row = await tx.researcher_affiliations.create({
        data: {
          user_id: userId,
          institution_id: institution.ror,
          openalex_institution_id: dto.openalexInstitutionId ?? null,
          institution_ref_id: institution.id,
          ror: institution.ror,
          name: institution.name,
          country_code: institution.country_code,
          department_id: departmentId,
          position_id: positionId,
          start_month: dto.startMonth ?? null,
          year_start: dto.yearStart ?? null,
          end_month: dto.endMonth ?? null,
          year_end: dto.yearEnd ?? null,
          is_current: dto.isCurrent ?? false,
          description: dto.description ?? null,
        },
        select: this.affiliationSelect(),
      });

      await this.refreshPrimary(tx, userId);

      return this.toResponse(
        (await tx.researcher_affiliations.findUnique({
          where: { id: row.id },
          select: this.affiliationSelect(),
        }))!,
      );
    });
  }

  /**
   * Edits a stint of the history.
   *
   * The row has to belong to the caller: the id alone is not enough,
   * because another researcher's id would otherwise be editable.
   */
  async update(
    userId: string,
    affiliationId: string,
    dto: UpdateAffiliationDto,
  ): Promise<ProfileAffiliationResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.researcher_affiliations.findFirst({
        where: { id: affiliationId, user_id: userId },
        select: { id: true },
      });

      if (!existing) {
        throw new CodedHttpException(
          domainErrorCodes.profiles.affiliationNotFound,
          HttpStatus.NOT_FOUND,
        );
      }

      const institution = await AffiliationLookups.institution(
        tx,
        dto.institutionRefId,
      );

      if (!institution) {
        throw new CodedHttpException(
          domainErrorCodes.profiles.affiliationInstitutionInvalid,
          HttpStatus.BAD_REQUEST,
        );
      }

      const departmentId = await AffiliationLookups.department(
        tx,
        institution.id,
        dto.departmentId ?? null,
        dto.departmentName ?? null,
      );

      const positionId = await AffiliationLookups.position(
        tx,
        dto.positionId ?? null,
        dto.positionName ?? null,
      );

      this.requireConsistentPeriod(dto);

      await tx.researcher_affiliations.update({
        where: { id: affiliationId },
        data: {
          institution_id: institution.ror,
          institution_ref_id: institution.id,
          ror: institution.ror,
          name: institution.name,
          country_code: institution.country_code,
          department_id: departmentId,
          position_id: positionId,
          start_month: dto.startMonth ?? null,
          year_start: dto.yearStart ?? null,
          end_month: dto.endMonth ?? null,
          year_end: dto.yearEnd ?? null,
          is_current: dto.isCurrent ?? false,
          description: dto.description ?? null,
        },
      });

      await this.refreshPrimary(tx, userId);

      const row = await tx.researcher_affiliations.findUnique({
        where: { id: affiliationId },
        select: this.affiliationSelect(),
      });

      return this.toResponse(row!);
    });
  }

  /**
   * Removes a stint from the history.
   */
  async remove(userId: string, affiliationId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.researcher_affiliations.findFirst({
        where: { id: affiliationId, user_id: userId },
        select: { id: true },
      });

      if (!existing) {
        throw new CodedHttpException(
          domainErrorCodes.profiles.affiliationNotFound,
          HttpStatus.NOT_FOUND,
        );
      }

      await tx.researcher_affiliations.delete({ where: { id: affiliationId } });

      await this.refreshPrimary(tx, userId);
    });
  }

  /**
   * Refuses a stint whose end precedes its start.
   *
   * The *order* of the two dates is a relation between them, and a
   * relation is checked by the service rather than by the DTO.
   */
  private requireConsistentPeriod(
    dto: UpdateAffiliationDto | CreateAffiliationDto,
  ): void {
    const { yearStart, yearEnd, isCurrent } = dto;

    if (isCurrent === true) {
      if (yearEnd !== null && yearEnd !== undefined) {
        throw new CodedHttpException(
          domainErrorCodes.profiles.affiliationCurrentNeedsEnd,
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    if (
      yearStart !== null &&
      yearStart !== undefined &&
      yearEnd !== null &&
      yearEnd !== undefined &&
      yearEnd < yearStart
    ) {
      throw new CodedHttpException(
        domainErrorCodes.profiles.affiliationEndBeforeStart,
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  /**
   * Marks the stint the researcher is at now.
   *
   * The rule lives in `affiliation-primary.ts`, so the onboarding and
   * the OpenAlex sync cannot disagree about where the researcher works.
   */
  private async refreshPrimary(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<void> {
    const rows = await tx.researcher_affiliations.findMany({
      where: { user_id: userId },
      select: {
        id: true,
        institution_id: true,
        position_id: true,
        year_start: true,
        year_end: true,
      },
    });

    const primary = primaryAffiliationKey(
      rows.map((row) => ({
        institutionId: row.institution_id,
        positionId: row.position_id,
        yearStart: row.year_start,
        yearEnd: row.year_end,
      })),
    );

    await tx.researcher_affiliations.updateMany({
      where: { user_id: userId },
      data: { is_primary: false },
    });

    if (primary === null) {
      return;
    }

    const winner = rows.find(
      (row) =>
        affiliationKey({
          institutionId: row.institution_id,
          positionId: row.position_id,
          yearStart: row.year_start,
          yearEnd: row.year_end,
        }) === primary,
    );

    if (winner) {
      await tx.researcher_affiliations.update({
        where: { id: winner.id },
        data: { is_primary: true },
      });
    }
  }

  private affiliationSelect() {
    return {
      id: true,
      institution_ref_id: true,
      ror: true,
      openalex_institution_id: true,
      name: true,
      country_code: true,
      institution_type: true,
      department_id: true,
      position_id: true,
      start_month: true,
      year_start: true,
      end_month: true,
      year_end: true,
      is_current: true,
      is_primary: true,
      description: true,
      institutions: { select: { city: true, logo_storage_key: true } },
      departments: { select: { name: true } },
      positions: { select: { name: true } },
    } as const;
  }

  private toResponse(row: {
    id: string;
    institution_ref_id: string | null;
    ror: string | null;
    openalex_institution_id: string | null;
    name: string;
    country_code: string | null;
    institution_type: string | null;
    department_id: string | null;
    position_id: string | null;
    start_month: number | null;
    year_start: number | null;
    end_month: number | null;
    year_end: number | null;
    is_current: boolean;
    is_primary: boolean;
    description: string | null;
    institutions: {
      city: string | null;
      logo_storage_key: string | null;
    } | null;
    departments: { name: string } | null;
    positions: { name: string } | null;
  }): ProfileAffiliationResponseDto {
    return {
      id: row.id,
      institutionRefId: row.institution_ref_id,
      ror: row.ror,
      openalexInstitutionId: row.openalex_institution_id,
      name: row.name,
      logoUrl: institutionLogoUrlFor(
        row.institution_ref_id,
        row.institutions?.logo_storage_key,
      ),
      countryCode: row.country_code,
      city: row.institutions?.city ?? null,
      institutionType: row.institution_type,
      departmentId: row.department_id,
      departmentName: row.departments?.name ?? null,
      positionId: row.position_id,
      positionName: row.positions?.name ?? null,
      startMonth: row.start_month,
      yearStart: row.year_start,
      endMonth: row.end_month,
      yearEnd: row.year_end,
      isCurrent: row.is_current,
      isPrimary: row.is_primary,
      description: row.description,
    };
  }
}
