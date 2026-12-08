/**
 * The vocabulary of a research record.
 *
 * A record is what was learned — and it has two independent axes:
 *
 * - `record_status` says where the record is in its lifecycle. It only
 *   moves forward: DRAFT → RESEARCHER_CONFIRMED → VALIDATED, and ARCHIVED
 *   from anywhere.
 * - `visibility` says who may read it. It may change at any time, because
 *   "how far along is this" and "who may see this" are different questions.
 *
 * The two enums are declared here rather than imported from the generated
 * Prisma client, because the generated client exposes them under their raw
 * database names (`record_status`, `visibility_level`) and the API should
 * not leak those names into its own contract. The values are the ones the
 * migration `20261205000000_research_record_output_link` installed, so the
 * literals below and the database agree.
 */

/** The lifecycle of a record. */
export const RecordStatus = {
  DRAFT: 'DRAFT',
  RESEARCHER_CONFIRMED: 'RESEARCHER_CONFIRMED',
  VALIDATED: 'VALIDATED',
  ARCHIVED: 'ARCHIVED',
} as const;

export type RecordStatus = (typeof RecordStatus)[keyof typeof RecordStatus];

/**
 * Who may read a record.
 *
 * There is no `PUBLIC` level: ResearchOS is an FPTU-internal platform, and
 * `FPTU_COMMUNITY` is the top tier.
 */
export const RecordVisibility = {
  PRIVATE: 'PRIVATE',
  RESEARCH_GROUP: 'RESEARCH_GROUP',
  FPTU_COMMUNITY: 'FPTU_COMMUNITY',
} as const;

export type RecordVisibility =
  (typeof RecordVisibility)[keyof typeof RecordVisibility];

/**
 * The kind of check a validation is.
 *
 * The vocabulary is about the human ACTION, not about the record: it
 * names who looked at what.
 *
 *   SUPERVISOR       the supervisor checked it — an authority claim
 *   PEER_REVIEW      a peer researcher checked it
 *   REPLICATION      somebody re-ran the method and got the same result
 *   DATA_CHECK       the data behind the claim was checked
 *   METHOD_REVIEW    the method was checked for soundness
 *
 * There is deliberately no AI-scored value. A machine-proposed relation
 * is not a validation: it lives in `knowledge_graph_edges`, where it
 * carries a confidence score and waits for a human to confirm it. Two
 * competing ways to trust a machine would be worse than one.
 *
 * The values are the ones the migration
 * `20261208150000_record_validations` installed, so they and the
 * `validation_type` column agree.
 */
export const ValidationType = {
  SUPERVISOR: 'SUPERVISOR',
  PEER_REVIEW: 'PEER_REVIEW',
  REPLICATION: 'REPLICATION',
  DATA_CHECK: 'DATA_CHECK',
  METHOD_REVIEW: 'METHOD_REVIEW',
} as const;

export type ValidationType =
  (typeof ValidationType)[keyof typeof ValidationType];

/**
 * The kinds of check that may NOT be performed without evidence.
 *
 * `SUPERVISOR` and `REPLICATION` are the two that stand on the record's
 * own claim: a supervisor attests that the work is sound, and a
 * replication attests that the result holds. Both are claims about
 * something that was actually done, so both need to say what.
 *
 * The other three are weaker attestations — a peer looked at it, the data
 * was checked, the method was read — and may stand on the validation
 * itself.
 */
export const VALIDATION_TYPES_REQUIRING_EVIDENCE: readonly ValidationType[] = [
  ValidationType.SUPERVISOR,
  ValidationType.REPLICATION,
];
