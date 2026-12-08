/**
 * The output types a work created inside the platform may carry.
 *
 * The platform has two vocabularies, and they must not be mixed:
 *
 * - The **import vocabulary** — the work types OpenAlex models, plus the
 *   few the product adds by hand (`POSTER`, `PRESENTATION`, `PATENT`).
 *   It exists so an imported work can be categorised faithfully, and it
 *   is what `updateRevision` accepts.
 * - The **creation vocabulary** — the five kinds the FPTU design names
 *   for a work made in ResearchOS: Paper, Dataset, Software, Report and
 *   Patent. It is what the creation menu offers and what
 *   `CreateArticleDto.outputType` accepts.
 *
 * The wider vocabulary exists to categorise OpenAlex imports; it must
 * NOT become the on-platform creation menu. A researcher creating a work
 * picks one of five kinds, and the API holds the line on that.
 *
 * The column itself is a plain `varchar(50)`, not a database enum, so
 * the service checks the value itself before it reaches the column.
 */
import { OutputType } from '@researchos/database';

/**
 * The five kinds a work created inside the platform may be.
 *
 * `ARTICLE` is the Paper of the design vocabulary: the platform's
 * historical name for a paper.
 */
export const MANUAL_OUTPUT_TYPES = {
  ARTICLE: OutputType.ARTICLE,
  DATASET: OutputType.DATASET,
  SOFTWARE: OutputType.SOFTWARE,
  REPORT: OutputType.REPORT,
  PATENT: OutputType.PATENT,
} as const;

/**
 * The kinds of work that may name the article they belong to.
 *
 * A Dataset, a Software or a Report can accompany an article — the code
 * and the data of a paper, the technical report that goes with it. An
 * Article is the article itself, and a Patent stands on its own, so
 * neither of them names one.
 */
export const LINKED_ARTICLE_OUTPUT_TYPES: readonly string[] = [
  MANUAL_OUTPUT_TYPES.DATASET,
  MANUAL_OUTPUT_TYPES.SOFTWARE,
  MANUAL_OUTPUT_TYPES.REPORT,
];

export type ManualOutputType =
  (typeof MANUAL_OUTPUT_TYPES)[keyof typeof MANUAL_OUTPUT_TYPES];

/** Every value of the creation vocabulary, in declaration order. */
export const MANUAL_OUTPUT_TYPE_VALUES: readonly string[] =
  Object.values(MANUAL_OUTPUT_TYPES);

/**
 * Whether a value is one of the five creation types.
 *
 * The stored column is a plain string, so this is the guard between a
 * caller and a value the creation menu does not offer — `BOOK_CHAPTER`
 * and `RETRACTION` are legitimate output types elsewhere, but they are
 * not something a person may create here.
 */
export function isManualOutputType(value: unknown): value is ManualOutputType {
  return typeof value === 'string' && MANUAL_OUTPUT_TYPE_VALUES.includes(value);
}
