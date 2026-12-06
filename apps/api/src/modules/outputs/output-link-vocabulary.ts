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
 * The link type the creation flow uses to name the article a work belongs
 * to.
 *
 * It is deliberately NOT part of `OutputLinkType`: the relation is
 * asserted by the creation of the work, not by a person linking two
 * works by hand. A hand-made link may point at a work of somebody else,
 * whereas the linked article must be an article the caller owns — a
 * rule the generic link endpoint does not enforce.
 *
 * The relation has no inverse: the article does not claim the dataset,
 * it simply names it.
 */
export const LINKED_ARTICLE_LINK_TYPE = 'LINKED_ARTICLE' as const;

/**
 * Every link type a link of a work may carry.
 *
 * The hand-made vocabulary plus the one the creation flow writes. The
 * creation endpoint of a link does NOT offer `LINKED_ARTICLE`: that
 * relation is asserted by creating the work, and it carries rules the
 * hand-made endpoint does not enforce.
 */
export const OUTPUT_LINK_RESPONSE_TYPES: readonly string[] = [
  ...Object.values(OutputLinkType),
  LINKED_ARTICLE_LINK_TYPE,
];

/** The link type read off a link of a work. */
export type OutputLinkResponseType =
  OutputLinkType | typeof LINKED_ARTICLE_LINK_TYPE;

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
  linkType: OutputLinkResponseType,
): OutputLinkResponseType {
  return INVERSE_LINK_TYPES[linkType] ?? linkType;
}
