/**
 * The affiliation the researcher is at now.
 *
 * ## Why the rule lives in its own module
 *
 * Two writers fill the affiliation timeline: the OpenAlex record
 * service, which stores what OpenAlex reports, and the onboarding
 * finalize, which stores what the researcher corrected. Both have to
 * agree on which row is the current one, or the same researcher would
 * be "at" two institutions depending on which write ran last.
 *
 * So the rule is written once, here, and both callers read it.
 *
 * ## The rule
 *
 * The most recent affiliation by its last year. OpenAlex's own "last
 * known institution" is deliberately not used: it is the institution of
 * the latest *authorship*, which for a researcher who has moved is the
 * one they left.
 *
 * A tie on the last year is broken by the *first* year: among the
 * affiliations that are still running, the one that started earliest is
 * the home institution, and the others are the co-affiliations of a
 * particular paper. A researcher who was at FPT University from 2020
 * and at another university for one year in 2026 is at FPT University;
 * both rows end in 2026, and the longer one is the one that says where
 * they work.
 *
 * An affiliation with no end year is still running, so it is the most
 * recent one by definition.
 *
 * ## Why the rule keys on the whole stint
 *
 * An affiliation is a stint — an institution, a position and a period —
 * and a researcher may hold several stints at the same institution. The
 * rule therefore compares the whole stint rather than the institution,
 * so the two stints of one institution stay distinguishable and the
 * primary row is the same one whichever writer wrote it.
 */

/**
 * The part of an affiliation the rule reads.
 *
 * Both the OpenAlex affiliation and the researcher's own edit carry
 * these three fields, so the rule can be written against the smallest
 * shape that answers the question.
 */
export interface AffiliationTimelineEntry {
  /** The key the row is stored under: the institution id of the stint. */
  institutionId: string;
  /** The position of the stint, when it has one. */
  positionId?: string | null;
  /** The first year the affiliation held, or null when unknown. */
  yearStart?: number | null;
  /** The last year the affiliation held, or null when still running. */
  yearEnd?: number | null;
}

/**
 * The prefix of an institution id the researcher made up.
 *
 * A stint the researcher adds by hand has no OpenAlex id, so the
 * frontend gives it a synthetic one. The prefix marks the id as
 * synthetic, so the server can tell a real OpenAlex id from a
 * generated one and leave the OpenAlex column empty.
 */
export const MANUAL_INSTITUTION_ID_PREFIX = 'manual-';

/**
 * Whether an institution id was generated rather than reported by
 * OpenAlex.
 */
export function isManualInstitutionId(institutionId: string): boolean {
  return institutionId.startsWith(MANUAL_INSTITUTION_ID_PREFIX);
}

/**
 * The key of the affiliation the researcher is at now.
 *
 * Null when there is no affiliation at all.
 */
export function primaryAffiliationId(
  affiliations: readonly AffiliationTimelineEntry[],
): string | null {
  let best: AffiliationTimelineEntry | null = null;

  for (const affiliation of affiliations) {
    if (best === null) {
      best = affiliation;
      continue;
    }

    const candidateEnd = affiliation.yearEnd ?? Number.MAX_SAFE_INTEGER;
    const bestEnd = best.yearEnd ?? Number.MAX_SAFE_INTEGER;

    if (candidateEnd > bestEnd) {
      best = affiliation;
      continue;
    }
    if (candidateEnd < bestEnd) {
      continue;
    }

    // A tie on the last year: the earlier start wins.
    const candidateStart = affiliation.yearStart ?? Number.MAX_SAFE_INTEGER;
    const bestStart = best.yearStart ?? Number.MAX_SAFE_INTEGER;

    if (candidateStart < bestStart) {
      best = affiliation;
    }
  }

  return best?.institutionId ?? null;
}

/**
 * The key of the stint the researcher is at now.
 *
 * A researcher may hold several stints at the same institution, so the
 * institution alone does not identify the primary row. The key is the
 * institution, the position and the start year — the same three the
 * unique constraint is built on.
 */
export function primaryAffiliationKey(
  affiliations: readonly AffiliationTimelineEntry[],
): string | null {
  let best: AffiliationTimelineEntry | null = null;

  for (const affiliation of affiliations) {
    if (best === null) {
      best = affiliation;
      continue;
    }

    const candidateEnd = affiliation.yearEnd ?? Number.MAX_SAFE_INTEGER;
    const bestEnd = best.yearEnd ?? Number.MAX_SAFE_INTEGER;

    if (candidateEnd > bestEnd) {
      best = affiliation;
      continue;
    }
    if (candidateEnd < bestEnd) {
      continue;
    }

    const candidateStart = affiliation.yearStart ?? Number.MAX_SAFE_INTEGER;
    const bestStart = best.yearStart ?? Number.MAX_SAFE_INTEGER;

    if (candidateStart < bestStart) {
      best = affiliation;
    }
  }

  if (best === null) {
    return null;
  }

  return affiliationKey(best);
}

/**
 * The key of a stint: the institution, the position and the start year.
 *
 * It is the same shape as the unique constraint, so the key of a row and
 * the key of the constraint agree.
 */
export function affiliationKey(affiliation: AffiliationTimelineEntry): string {
  return [
    affiliation.institutionId,
    affiliation.positionId ?? '',
    affiliation.yearStart?.toString() ?? '',
  ].join('|');
}
