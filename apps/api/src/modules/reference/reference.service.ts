import { pipeline } from 'node:stream/promises';
import {
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Response } from 'express';
import { PrismaService } from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import { StorageObjectNotFoundError } from '@researchos/storage';
import { CodedHttpException } from '../../common/errors/error-codes.js';
import { ObjectStorageService } from '../storage/object-storage.service.js';
import { DepartmentResponseDto } from './dto/department-response.dto.js';
import { InstitutionResponseDto } from './dto/institution-response.dto.js';
import { ListDepartmentsQueryDto } from './dto/list-departments.query.dto.js';
import { ListInstitutionsQueryDto } from './dto/list-institutions.query.dto.js';
import { PositionResponseDto } from './dto/position-response.dto.js';
import { institutionLogoUrlFor } from './institution-logo-url.js';

/**
 * The number of institutions one page holds.
 *
 * The dropdown shows a page at a time, and the search narrows the list
 * to a handful of rows, so a small page is enough.
 */
const DEFAULT_LIMIT = 20;

/**
 * The similarity above which two search texts count as the same.
 *
 * The trigram similarity is between zero and one, and a term that shares
 * almost nothing with the row scores below a third. The threshold is
 * low on purpose: a false positive costs the researcher a glance, while
 * a false negative costs them the institution they are looking for.
 */
const SIMILARITY_THRESHOLD = 0.3;

/**
 * The read side of the reference data.
 *
 * The institutions, the departments and the positions are shared by every
 * researcher, so they are read from the database and never typed. The
 * endpoints exist for the dropdowns: the affiliation form and the
 * education form both pick from them.
 */
@Injectable()
export class ReferenceService {
  private readonly logger = new Logger(ReferenceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorageService,
  ) {}

  /**
   * Searches the institutions.
   *
   * ## Why the search runs against a separate table
   *
   * The name of an institution and the names it is known by are folded
   * into one lowercased, diacritic-free column, and the trigram index
   * over that column is what makes the search fast. Folding the term on
   * the server as well would be wasted work: the column is already
   * folded, so the term is folded the same way here.
   *
   * ## Why the match is two-pronged
   *
   * The containment match finds the institution the term spells out, and
   * the similarity match finds the ones the term is a fuzzy version of.
   * The containment match alone misses "truong dai hoc fpt" for an
   * institution whose folded name does not contain it; the similarity
   * alone is too loose on its own and is slow without the index.
   */
  async findInstitutions(
    query: ListInstitutionsQueryDto,
  ): Promise<InstitutionResponseDto[]> {
    const limit = query.limit ?? DEFAULT_LIMIT;
    const offset = query.offset ?? 0;
    const term = query.q?.trim() ?? '';

    if (term === '') {
      const institutions = await this.prisma.institutions.findMany({
        where: {
          is_active: true,
          ...(query.countryCode ? { country_code: query.countryCode } : {}),
        },
        orderBy: { name: 'asc' },
        skip: offset,
        take: limit,
      });

      return institutions.map((institution) => this.toInstitution(institution));
    }

    /*
     * The term is folded the way the stored search text was folded, so
     * the two are comparable.
     */
    const folded = foldSearchText(term);

    const rows = await this.prisma.$queryRaw<
      Array<{
        id: string;
        ror: string;
        name: string;
        name_vi: string | null;
        country_code: string | null;
        country_subdivision_code: string | null;
        city: string | null;
        types: string[];
        logo_storage_key: string | null;
        rank: number;
      }>
    >`
      SELECT i.id,
             i.ror,
             i.name,
             i.name_vi,
             i.country_code,
             i.country_subdivision_code,
             i.city,
             i.types,
             i.logo_storage_key,
             similarity(s.search_text, ${folded}) AS rank
        FROM institutions i
        JOIN institution_search s ON s.institution_id = i.id
       WHERE i.is_active = true
         AND (
           s.search_text ILIKE ${`%${escapeLike(folded)}%`}
           OR similarity(s.search_text, ${folded}) > ${SIMILARITY_THRESHOLD}
         )
         AND (${query.countryCode ?? null}::text IS NULL
              OR i.country_code = ${query.countryCode ?? null}::text)
       ORDER BY rank DESC, i.name ASC
       LIMIT ${limit} OFFSET ${offset}
    `;

    return rows.map((row) => ({
      id: row.id,
      ror: row.ror,
      name: row.name,
      nameVi: row.name_vi ?? null,
      countryCode: row.country_code ?? null,
      countrySubdivisionCode: row.country_subdivision_code ?? null,
      city: row.city ?? null,
      types: row.types ?? [],
      logoUrl: institutionLogoUrlFor(row.id, row.logo_storage_key),
    }));
  }

  /**
   * One institution by its id.
   *
   * An inactive institution is not found: the dropdown does not offer it,
   * so a link to one is a link to nothing.
   */
  async findInstitution(id: string): Promise<InstitutionResponseDto> {
    const institution = await this.prisma.institutions.findFirst({
      where: { id, is_active: true },
    });

    if (!institution) {
      throw new CodedHttpException(
        domainErrorCodes.reference.institutionNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    return this.toInstitution(institution);
  }

  /**
   * The departments, optionally narrowed to one institution.
   *
   * The departments of the chosen institution and the platform-wide ones
   * are both offered, because a department that belongs to no institution
   * is still a department a researcher may work in.
   */
  async findDepartments(
    query: ListDepartmentsQueryDto,
  ): Promise<DepartmentResponseDto[]> {
    const departments = await this.prisma.departments.findMany({
      where: {
        is_active: true,
        ...(query.institutionId
          ? {
              OR: [
                { institution_id: query.institutionId },
                { institution_id: null },
              ],
            }
          : {}),
      },
      orderBy: { name: 'asc' },
    });

    return departments.map((department) => ({
      id: department.id,
      internalCode: department.internal_code ?? null,
      name: department.name,
      nameVi: department.name_vi ?? null,
      institutionId: department.institution_id ?? null,
    }));
  }

  /**
   * The positions.
   */
  async findPositions(): Promise<PositionResponseDto[]> {
    const positions = await this.prisma.positions.findMany({
      where: { is_active: true },
      orderBy: { name: 'asc' },
    });

    return positions.map((position) => ({
      id: position.id,
      internalCode: position.internal_code ?? null,
      name: position.name,
      nameVi: position.name_vi ?? null,
    }));
  }

  async openInstitutionLogo(
    id: string,
  ): Promise<{ key: string; mimeType: string }> {
    const institution = await this.prisma.institutions.findFirst({
      where: { id, is_active: true },
      select: { logo_storage_key: true, logo_mime_type: true },
    });

    if (!institution?.logo_storage_key) {
      throw new NotFoundException('Institution logo not found.');
    }

    return {
      key: institution.logo_storage_key,
      mimeType: institution.logo_mime_type ?? 'image/png',
    };
  }

  async streamInstitutionLogo(
    logo: { key: string; mimeType: string },
    response: Response,
  ): Promise<void> {
    response.set({
      'Content-Type': logo.mimeType,
      'Content-Disposition': 'inline',
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    });

    try {
      const source = await this.storage.adapter.getObject(logo.key);
      await pipeline(source, response);
    } catch (error) {
      if (error instanceof StorageObjectNotFoundError) {
        throw new NotFoundException('Institution logo not found.');
      }
      this.logger.warn(
        `Could not stream institution logo object: ${error instanceof Error ? error.name : 'unknown error'}`,
      );
      throw new ServiceUnavailableException();
    }
  }

  private toInstitution(institution: {
    id: string;
    ror: string;
    name: string;
    name_vi: string | null;
    country_code: string | null;
    country_subdivision_code: string | null;
    city: string | null;
    types: string[];
    logo_storage_key: string | null;
  }): InstitutionResponseDto {
    return {
      id: institution.id,
      ror: institution.ror,
      name: institution.name,
      nameVi: institution.name_vi ?? null,
      countryCode: institution.country_code ?? null,
      countrySubdivisionCode: institution.country_subdivision_code ?? null,
      city: institution.city ?? null,
      types: institution.types ?? [],
      logoUrl: institutionLogoUrlFor(
        institution.id,
        institution.logo_storage_key,
      ),
    };
  }
}

/**
 * The diacritic-free, lowercased form of a term.
 *
 * The stored search text was folded this way when the institution was
 * written, so the term has to be folded the same way to match it. The
 * `đ` is mapped by hand: Unicode treats it as a letter of its own
 * rather than as a base letter with a mark, so the normalisation leaves
 * it alone.
 */
function foldSearchText(value: string): string {
  return value
    .replace(/[đĐ]/g, (character) => (character === 'đ' ? 'd' : 'D'))
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Escapes the wildcards of a LIKE pattern.
 *
 * A term with a `%` in it would otherwise match everything, and a term
 * with a `_` would match any character.
 */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}
