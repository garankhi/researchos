/**
 * The output types the platform knows by name.
 *
 * This list mirrors the platform vocabulary in
 * `packages/database/src/output-type.ts` — the same values the API writes
 * into `output_revisions.output_type` and returns as `outputType`.
 *
 * The web app cannot import that package directly (the API owns the
 * schema), so the list is mirrored here. When the vocabulary changes,
 * both sides change together.
 *
 * The list has two kinds of value, and the difference is in the source,
 * not here: the OpenAlex work types (the import path writes them) and
 * the manual-entry kinds OpenAlex does not model (`POSTER`,
 * `PRESENTATION`, `PATENT`). `OTHER` is the fallback for an OpenAlex
 * type the platform could not classify.
 */
export const KNOWN_OUTPUT_TYPES = [
  'ARTICLE',
  'PREPRINT',
  'REVIEW',
  'EDITORIAL',
  'BOOK_CHAPTER',
  'BOOK',
  'DATASET',
  'DISSERTATION',
  'CONFERENCE_PAPER',
  'DATA_PAPER',
  'SOFTWARE',
  'SOFTWARE_PAPER',
  'REPORT',
  'LETTER',
  'PARATEXT',
  'PEER_REVIEW',
  'REFERENCE_ENTRY',
  'CONFERENCE_ABSTRACT',
  'SUPPLEMENTARY_MATERIALS',
  'BOOK_REVIEW',
  'STANDARD',
  'STUDY_REGISTRATION',
  'ERRATUM',
  'RETRACTION',
  'OTHER',
  'POSTER',
  'PRESENTATION',
  'PATENT',
] as const;

export type KnownOutputType = (typeof KNOWN_OUTPUT_TYPES)[number];

/**
 * Types the platform used to write, mapped onto the current vocabulary.
 *
 * Rows created before the rename still carry the old value in the
 * database, and the API returns `output_type` verbatim — no read-path
 * normalization. Without this map those works would show a raw enum in
 * the pill instead of a name.
 */
const LEGACY_OUTPUT_TYPE_ALIASES: Record<string, KnownOutputType> = {
  PAPER: 'ARTICLE',
};

/**
 * The canonical form of a raw output type.
 *
 * Trims and upper-cases the value, then resolves a legacy type onto the
 * current vocabulary. Returns `null` for a type the platform has never
 * heard of — the caller decides what to show for one.
 */
export function normalizeOutputType(raw: string): KnownOutputType | null {
  const normalized = raw.trim().toUpperCase();

  const aliased = LEGACY_OUTPUT_TYPE_ALIASES[normalized];
  if (aliased) return aliased;

  return (KNOWN_OUTPUT_TYPES as readonly string[]).includes(normalized)
    ? (normalized as KnownOutputType)
    : null;
}

/**
 * Whether the platform knows this work type by name.
 *
 * A legacy type counts as known — it has a name, just an older one.
 */
export function isKnownOutputType(raw: string): boolean {
  return normalizeOutputType(raw) !== null;
}

/**
 * Turns an unknown type into something a reader can read.
 *
 * `CONFERENCE_PAPER` becomes `Conference paper`. The type is left as it
 * arrived apart from its underscores, so a reader still sees something
 * meaningful rather than an empty pill.
 */
export function humanizeOutputType(raw: string): string {
  const spaced = raw.trim().toLowerCase().replace(/_/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
