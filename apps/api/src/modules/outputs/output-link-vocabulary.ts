/**
 * The vocabulary of a relation between two artifacts.
 *
 * A link is a fact about the **physical life** of a work, not about the
 * knowledge it carries:
 *
 *   PREPRINT_OF / PUBLISHED_VERSION_OF   the same work in two versions
 *   SUPPLEMENTS / SUPPLEMENTED_BY        a dataset shipped with a paper
 *   DERIVED_FROM                         a work built on an earlier one
 *   CONCURRENT_WITH                      two works that appeared at once
 *
 * A finding that stands on another finding is NOT a link — that lives in
 * `record_lineage`. A work that cites another work is not a link either —
 * that lives in `knowledge_graph_edges`. Mixing them would make "is the
 * preprint of" indistinguishable from "is cited by".
 *
 * The values are the ones the migration
 * `20261205000000_research_record_output_link` installed, so they and the
 * `output_link_type` column agree.
 */
export const OutputLinkType = {
  PREPRINT_OF: 'PREPRINT_OF',
  PUBLISHED_VERSION_OF: 'PUBLISHED_VERSION_OF',
  SUPPLEMENTS: 'SUPPLEMENTS',
  SUPPLEMENTED_BY: 'SUPPLEMENTED_BY',
  DERIVED_FROM: 'DERIVED_FROM',
  CONCURRENT_WITH: 'CONCURRENT_WITH',
} as const;

export type OutputLinkType =
  (typeof OutputLinkType)[keyof typeof OutputLinkType];

export const OUTPUT_LINK_TYPES = Object.values(OutputLinkType);

/**
 * The inverse of a link type, when there is one.
 *
 * `PREPRINT_OF` and `PUBLISHED_VERSION_OF` are the two ends of one
 * version chain, and `SUPPLEMENTS` and `SUPPLEMENTED_BY` are the two ends
 * of the other one. `DERIVED_FROM` and `CONCURRENT_WITH` have no inverse:
 * a work derived from another is not the same statement as the other
 * being derived from it.
 *
 * The inverse is used to LABEL a link from the point of view of the work
 * it is read from. It is never used to CREATE a row: the two directions
 * are separate assertions, and asserting one does not assert the other.
 */
const INVERSE_LINK_TYPES: Record<string, OutputLinkType | undefined> = {
  [OutputLinkType.PREPRINT_OF]: OutputLinkType.PUBLISHED_VERSION_OF,
  [OutputLinkType.PUBLISHED_VERSION_OF]: OutputLinkType.PREPRINT_OF,
  [OutputLinkType.SUPPLEMENTS]: OutputLinkType.SUPPLEMENTED_BY,
  [OutputLinkType.SUPPLEMENTED_BY]: OutputLinkType.SUPPLEMENTS,
};

/**
 * The link type read from the other end of a link.
 *
 * Returns the same type when the relation has no inverse.
 */
export function inverseOutputLinkType(
  linkType: OutputLinkType,
): OutputLinkType {
  return INVERSE_LINK_TYPES[linkType] ?? linkType;
}
