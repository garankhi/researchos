/**
 * The vocabulary of a research record.
 *
 * A record is a FINDING — what was learned — and it has two independent
 * axes:
 *
 * - `record_status` says where the finding is in its lifecycle. It only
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

/** The lifecycle of a finding. */
export const RecordStatus = {
  DRAFT: 'DRAFT',
  RESEARCHER_CONFIRMED: 'RESEARCHER_CONFIRMED',
  VALIDATED: 'VALIDATED',
  ARCHIVED: 'ARCHIVED',
} as const;

export type RecordStatus = (typeof RecordStatus)[keyof typeof RecordStatus];

/**
 * Who may read a finding.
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
