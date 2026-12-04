/**
 * The output types the platform writes into `output_revisions.output_type`.
 *
 * The vocabulary has two sources, and the difference matters:
 *
 * - **Import-only** — the 25 work types OpenAlex models. The import path
 *   maps a raw OpenAlex `type` onto one of these; an OpenAlex type the
 *   map does not know becomes `OTHER` rather than being flattened into
 *   `ARTICLE`.
 * - **Manual-only** — the kinds the product design requires that OpenAlex
 *   does not model at all. `POSTER`, `PRESENTATION` and `PATENT` are
 *   entered by hand (ResearchGate and similar platforms carry them;
 *   OpenAlex has no patent concept). The import path will never produce
 *   them; they exist so the platform can store and display them.
 *
 * `OTHER` is the fallback for an OpenAlex type outside the 25 — the
 * honest label for a work whose kind we could not classify.
 *
 * The column itself is a plain string (`VarChar(50)`), not a database
 * enum, so adding a value here does not need a schema migration.
 */
export const OutputType = {
  // OpenAlex import path.
  ARTICLE: 'ARTICLE',
  PREPRINT: 'PREPRINT',
  REVIEW: 'REVIEW',
  EDITORIAL: 'EDITORIAL',
  BOOK_CHAPTER: 'BOOK_CHAPTER',
  BOOK: 'BOOK',
  DATASET: 'DATASET',
  DISSERTATION: 'DISSERTATION',
  CONFERENCE_PAPER: 'CONFERENCE_PAPER',
  DATA_PAPER: 'DATA_PAPER',
  SOFTWARE: 'SOFTWARE',
  SOFTWARE_PAPER: 'SOFTWARE_PAPER',
  REPORT: 'REPORT',
  LETTER: 'LETTER',
  PARATEXT: 'PARATEXT',
  PEER_REVIEW: 'PEER_REVIEW',
  REFERENCE_ENTRY: 'REFERENCE_ENTRY',
  CONFERENCE_ABSTRACT: 'CONFERENCE_ABSTRACT',
  SUPPLEMENTARY_MATERIALS: 'SUPPLEMENTARY_MATERIALS',
  BOOK_REVIEW: 'BOOK_REVIEW',
  STANDARD: 'STANDARD',
  STUDY_REGISTRATION: 'STUDY_REGISTRATION',
  ERRATUM: 'ERRATUM',
  RETRACTION: 'RETRACTION',
  OTHER: 'OTHER',

  // Manual entry only — OpenAlex has no such work type.
  POSTER: 'POSTER',
  PRESENTATION: 'PRESENTATION',
  PATENT: 'PATENT',
} as const;

export type OutputType = (typeof OutputType)[keyof typeof OutputType];

/** Every value of the vocabulary, in declaration order. */
export const OUTPUT_TYPES = Object.values(OutputType);

/**
 * Whether a value is one of the platform's output types.
 *
 * The stored column is a plain string, so this is the only guard between
 * a caller and a value the platform does not know.
 */
export function isOutputType(value: unknown): value is OutputType {
  return (
    typeof value === 'string' &&
    (OUTPUT_TYPES as readonly string[]).includes(value)
  );
}
