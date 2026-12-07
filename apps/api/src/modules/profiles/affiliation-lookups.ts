import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import { CodedHttpException } from '../../common/errors/error-codes.js';

/**
 * The institution a stint is held at.
 */
export interface ResolvedInstitution {
  id: string;
  ror: string;
  name: string;
  name_vi: string | null;
  country_code: string | null;
  city: string | null;
}

/**
 * The lookups the affiliation writers share.
 *
 * ## Why a lookup creates a row
 *
 * The department and the position are dropdowns, and the lists are not
 * exhaustive. A researcher who worked in a department the list does not
 * have still has to be able to say so, so a free-text value creates the
 * row. The column then holds an id like any other, and the history
 * stays joinable and queryable.
 */
export class AffiliationLookups {
  /**
   * The department of a stint.
   *
   * A department that belongs to an institution is only valid for that
   * institution, so a mismatch is refused rather than silently
   * reattached.
   */
  static async department(
    tx: Prisma.TransactionClient,
    institutionId: string | null,
    departmentId: string | null,
    departmentName: string | null,
  ): Promise<string | null> {
    if (departmentId !== null) {
      const department = await tx.departments.findUnique({
        where: { id: departmentId },
        select: { id: true, institution_id: true, is_active: true },
      });

      if (!department || !department.is_active) {
        throw new CodedHttpException(
          domainErrorCodes.profiles.affiliationDepartmentInvalid,
          HttpStatus.BAD_REQUEST,
        );
      }

      if (
        department.institution_id !== null &&
        department.institution_id !== institutionId
      ) {
        throw new CodedHttpException(
          domainErrorCodes.profiles.affiliationDepartmentInvalid,
          HttpStatus.BAD_REQUEST,
        );
      }

      return department.id;
    }

    if (departmentName === null || departmentName === '') {
      return null;
    }

    return AffiliationLookups.findOrCreateDepartment(
      tx,
      institutionId,
      departmentName,
    );
  }

  /**
   * The position of a stint.
   *
   * A position belongs to no institution: it is the job title, and the
   * same title is the same title wherever it is held.
   */
  static async position(
    tx: Prisma.TransactionClient,
    positionId: string | null,
    positionName: string | null,
  ): Promise<string | null> {
    if (positionId !== null) {
      const position = await tx.positions.findUnique({
        where: { id: positionId },
        select: { id: true, is_active: true },
      });

      if (!position || !position.is_active) {
        throw new CodedHttpException(
          domainErrorCodes.profiles.affiliationPositionInvalid,
          HttpStatus.BAD_REQUEST,
        );
      }

      return position.id;
    }

    if (positionName === null || positionName === '') {
      return null;
    }

    const existing = await tx.positions.findFirst({
      where: { name: { equals: positionName, mode: 'insensitive' } },
      select: { id: true },
    });

    if (existing) {
      return existing.id;
    }

    const created = await tx.positions.create({
      data: { name: positionName },
      select: { id: true },
    });

    return created.id;
  }

  /**
   * The institution of a stint.
   *
   * The institution is picked from the reference table, so it has to be
   * one of the rows the table holds.
   */
  static async institution(
    tx: Prisma.TransactionClient,
    institutionId: string | null,
  ): Promise<ResolvedInstitution | null> {
    if (institutionId === null) {
      return null;
    }

    const institution = await tx.institutions.findFirst({
      where: { id: institutionId, is_active: true },
      select: {
        id: true,
        ror: true,
        name: true,
        name_vi: true,
        country_code: true,
        city: true,
      },
    });

    if (!institution) {
      throw new CodedHttpException(
        domainErrorCodes.profiles.affiliationInstitutionInvalid,
        HttpStatus.BAD_REQUEST,
      );
    }

    return institution;
  }

  /**
   * The department of a stint, by name.
   *
   * The name is compared folded, so the same department typed two ways
   * is one row rather than two.
   */
  private static async findOrCreateDepartment(
    tx: Prisma.TransactionClient,
    institutionId: string | null,
    name: string,
  ): Promise<string> {
    const existing = await tx.departments.findFirst({
      where: {
        name: { equals: name, mode: 'insensitive' },
        ...(institutionId === null
          ? { institution_id: null }
          : {
              OR: [
                { institution_id: institutionId },
                { institution_id: null },
              ],
            }),
      },
      select: { id: true },
    });

    if (existing) {
      return existing.id;
    }

    const created = await tx.departments.create({
      data: { name, institution_id: institutionId },
      select: { id: true },
    });

    return created.id;
  }
}
