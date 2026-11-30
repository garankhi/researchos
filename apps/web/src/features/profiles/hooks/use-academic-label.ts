'use client';

import { useTranslations } from 'next-intl';
import {
  AcademicDegree,
  AcademicRank,
  academicDegreeLabelsEn,
  academicRankLabelsEn,
  isAcademicDegree,
  isAcademicRank,
} from '@researchos/academic';

/**
 * The label of an academic rank or degree, in the reader's language.
 *
 * ## Why the labels live in the message catalog
 *
 * The codes are the stored contract and they travel through the
 * database, the API and the search index unchanged. The *labels* are
 * the display contract, and the display contract belongs to the
 * interface — so the Vietnamese interface says "Phó Giáo sư" and the
 * English one says "Associate Professor", and neither is derived from
 * the other's wording.
 *
 * The catalog carries the labels the interface uses. The English
 * labels from the shared package are the fallback for the codes the
 * catalog does not carry yet, so a newly added rank is still readable
 * rather than shown as a raw code.
 *
 * ## Why `NONE` has no label
 *
 * `NONE` is the stored way of saying "holds none", and it is a fact
 * about the researcher rather than a title. A screen that writes
 * "None" next to a name reads as if the platform had failed to find
 * the rank; it is far better to leave the rank out and let the
 * absence speak for itself.
 *
 * So `NONE` resolves to the empty string, and the caller leaves the
 * title out of the line. The *select* that picks a rank still offers
 * a `NONE` option, because a researcher has to be able to say "I
 * hold none" — that select asks for the catalog directly rather than
 * through this hook.
 *
 * @param kind Whether the code is a rank or a degree.
 * @param code The stored code.
 */
export function useAcademicLabel(
  kind: 'rank' | 'degree',
  code: string | null | undefined,
): string {
  const t = useTranslations('academic');

  if (!code) return '';

  if (kind === 'rank') {
    if (!isAcademicRank(code) || code === AcademicRank.NONE) return '';
    return t.has(`rank.${code}`)
      ? t(`rank.${code}`)
      : academicRankLabelsEn[code as AcademicRank];
  }

  if (!isAcademicDegree(code) || code === AcademicDegree.NONE) return '';
  return t.has(`degree.${code}`)
    ? t(`degree.${code}`)
    : academicDegreeLabelsEn[code as AcademicDegree];
}
