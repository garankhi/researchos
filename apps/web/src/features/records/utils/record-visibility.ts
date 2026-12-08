import type { RecordVisibility } from '../types';

/**
 * The order of the visibility tiers.
 *
 * `PRIVATE` is the narrowest and `FPTU_COMMUNITY` the widest; there is
 * no level beyond the community, because ResearchOS is an FPTU-internal
 * platform. The order mirrors the backend's own
 * (`record-creation-upload.service.ts`).
 */
export const VISIBILITY_ORDER: readonly RecordVisibility[] = [
  'PRIVATE',
  'RESEARCH_GROUP',
  'FPTU_COMMUNITY',
];

/**
 * Whether one audience reaches further than another.
 */
export function isBroaderThan(
  candidate: RecordVisibility,
  reference: RecordVisibility,
): boolean {
  return (
    VISIBILITY_ORDER.indexOf(candidate) > VISIBILITY_ORDER.indexOf(reference)
  );
}

/**
 * The audiences a file attached to a record may carry.
 *
 * The rule the backend enforces is that a file may never be more widely
 * visible than the record that carries it, so the options are the tiers
 * at or below the record's own audience.
 *
 * A record is created `PRIVATE` — the audience is a separate concern the
 * owner changes later — so a file attached at creation time may only be
 * `PRIVATE` as well.
 */
export function allowedFileVisibilities(
  recordVisibility: RecordVisibility,
): RecordVisibility[] {
  return VISIBILITY_ORDER.filter(
    (visibility) => !isBroaderThan(visibility, recordVisibility),
  );
}
