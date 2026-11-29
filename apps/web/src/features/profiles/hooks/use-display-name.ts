'use client';

import { useLocale } from 'next-intl';
import {
  AcademicDegree,
  AcademicRank,
  formatDisplayName,
} from '@researchos/academic';

/**
 * The display name of a researcher, in the reader's language.
 *
 * The name, the rank and the degree are stored separately, and the
 * display name is composed from them at the moment it is shown. That is
 * what lets the Vietnamese interface write "PGS.TS. Nguyễn Văn A" and
 * the English one write "Assoc. Prof. Nguyen Van A, PhD" from the same
 * stored row.
 *
 * The composition itself lives in `@researchos/academic`, so the API, the
 * worker and the web app cannot disagree about how a name is written.
 *
 * @example
 * ```tsx
 * const displayName = useDisplayName(
 *   profile.fullName,
 *   profile.academicRank,
 *   profile.academicDegree,
 * );
 * <Heading>{displayName}</Heading>
 * ```
 */
export function useDisplayName(
  fullName: string | null | undefined,
  rank?: AcademicRank | string | null,
  degree?: AcademicDegree | string | null,
): string {
  const locale = useLocale();

  return formatDisplayName(
    fullName,
    rank as AcademicRank | null,
    degree as AcademicDegree | null,
    locale,
  );
}
