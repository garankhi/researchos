import type {
  OnboardingAffiliationDto,
  OnboardingAffiliationDtoInstitutionType,
} from '@/lib/api/models';
import {
  AFFILIATION_MAX_YEAR,
  AFFILIATION_MIN_YEAR,
  toYear,
} from './affiliation-form.schema';

/**
 * The affiliation timeline's rules.
 *
 * They live here rather than in the component, because they are rules
 * rather than a view.
 */

export {
  AFFILIATION_MAX_YEAR,
  AFFILIATION_MIN_YEAR,
  toYear as affiliationYear,
};

/**
 * The institution types OpenAlex reports.
 *
 * An unknown kind becomes `OTHER`, exactly as the backend maps it.
 */
const INSTITUTION_TYPES: Record<
  string,
  OnboardingAffiliationDtoInstitutionType
> = {
  education: 'EDUCATION',
  company: 'COMPANY',
  healthcare: 'HEALTHCARE',
  nonprofit: 'NONPROFIT',
  government: 'GOVERNMENT',
  facility: 'FACILITY',
  archive: 'ARCHIVE',
  other: 'OTHER',
};

/**
 * The institution kind of an OpenAlex affiliation, in the platform's
 * vocabulary.
 */
export function openAlexInstitutionType(
  value: string | null | undefined,
): OnboardingAffiliationDtoInstitutionType {
  if (!value) {
    return null;
  }
  return INSTITUTION_TYPES[value.trim().toLowerCase()] ?? 'OTHER';
}

/**
 * Whether a year is one the backend would accept.
 */
export function isPlausibleAffiliationYear(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed === '') {
    return true;
  }
  if (!/^\d{1,4}$/.test(trimmed)) {
    return false;
  }
  const year = Number(trimmed);
  return year >= AFFILIATION_MIN_YEAR && year <= AFFILIATION_MAX_YEAR;
}

/**
 * The fields of an affiliation row the researcher edits.
 */
export interface AffiliationEditableRow {
  /** The institution name, as the researcher spells it. */
  name: string;
  /** The first year, as typed. Empty means unknown. */
  yearStart: string;
  /** The last year, as typed. Empty means still running. */
  yearEnd: string;
}

/**
 * Why a row cannot be stored, or null when it can.
 *
 * The code is the reason, not the sentence: the sentence is the
 * catalog's.
 */
export type AffiliationProblem =
  | 'affiliation_name_required'
  | 'affiliation_year_start_invalid'
  | 'affiliation_year_end_invalid'
  | 'onboarding_affiliation_years_invalid';

/**
 * The problem with a row, or null when the row can be stored.
 *
 * The year *order* is a relation between two fields, so it is checked
 * on the row rather than on either field.
 */
export function affiliationRowProblem(
  row: AffiliationEditableRow,
): AffiliationProblem | null {
  if (row.name.trim() === '') {
    return 'affiliation_name_required';
  }
  if (!isPlausibleAffiliationYear(row.yearStart)) {
    return 'affiliation_year_start_invalid';
  }
  if (!isPlausibleAffiliationYear(row.yearEnd)) {
    return 'affiliation_year_end_invalid';
  }

  const start = toYear(row.yearStart);
  const end = toYear(row.yearEnd);
  if (start !== null && end !== null && end < start) {
    return 'onboarding_affiliation_years_invalid';
  }

  return null;
}

/**
 * Whether a row can be stored.
 */
export function isStorableAffiliation(row: AffiliationEditableRow): boolean {
  return affiliationRowProblem(row) === null;
}

/**
 * Whether two timelines hold the same rows, in the same order.
 *
 * The comparison is on the values the payload carries, so a change that
 * does not reach the server is not a change at all.
 */
export function sameAffiliationValues(
  left: OnboardingAffiliationDto[],
  right: OnboardingAffiliationDto[],
): boolean {
  if (left.length !== right.length) {
    return false;
  }
  return left.every((row, index) => {
    const other = right[index];
    return (
      row.institutionId === other.institutionId &&
      row.name === other.name &&
      (row.ror ?? null) === (other.ror ?? null) &&
      (row.countryCode ?? null) === (other.countryCode ?? null) &&
      (row.institutionType ?? null) === (other.institutionType ?? null) &&
      (row.institutionRefId ?? null) === (other.institutionRefId ?? null) &&
      (row.departmentId ?? null) === (other.departmentId ?? null) &&
      (row.departmentName ?? null) === (other.departmentName ?? null) &&
      (row.positionId ?? null) === (other.positionId ?? null) &&
      (row.positionName ?? null) === (other.positionName ?? null) &&
      (row.startMonth ?? null) === (other.startMonth ?? null) &&
      (row.yearStart ?? null) === (other.yearStart ?? null) &&
      (row.endMonth ?? null) === (other.endMonth ?? null) &&
      (row.yearEnd ?? null) === (other.yearEnd ?? null) &&
      (row.isCurrent ?? false) === (other.isCurrent ?? false) &&
      (row.description ?? null) === (other.description ?? null)
    );
  });
}
