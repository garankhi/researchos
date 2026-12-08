import { z } from 'zod';

/**
 * The kinds of check a validation may be.
 *
 * The list mirrors the API's vocabulary, so the screen offers exactly
 * what the backend accepts. The kind says who may perform it:
 *
 * - `SUPERVISOR` — the group's lead, the project's lead, or an admin.
 * - the other four — any researcher who may read the record.
 *
 * The backend decides who may perform which kind, and refuses the rest;
 * the list here is what a researcher may pick, not what they may do.
 */
export const VALIDATION_TYPES = [
  'SUPERVISOR',
  'PEER_REVIEW',
  'REPLICATION',
  'DATA_CHECK',
  'METHOD_REVIEW',
] as const;

export type ValidationTypeChoice = (typeof VALIDATION_TYPES)[number];

/**
 * The kinds that may not be performed without evidence.
 *
 * `SUPERVISOR` and `REPLICATION` are the two that stand on the record's
 * own claim: a supervisor attests that the work is sound, and a
 * replication attests that the result holds. Both need to say what was
 * actually done.
 */
export const VALIDATION_TYPES_REQUIRING_EVIDENCE: readonly ValidationTypeChoice[] =
  ['SUPERVISOR', 'REPLICATION'];

/**
 * Whether a kind of check needs the evidence field.
 */
export function requiresValidationEvidence(
  validationType: string,
): boolean {
  return VALIDATION_TYPES_REQUIRING_EVIDENCE.includes(
    validationType as ValidationTypeChoice,
  );
}

export const recordValidationSchema = z.object({
  validationType: z.enum(VALIDATION_TYPES),
  evidence: z.string().max(4000, 'record_validation_evidence_too_long'),
  note: z.string().max(2000, 'record_validation_note_too_long'),
});

export type RecordValidationValues = z.infer<typeof recordValidationSchema>;

export const emptyRecordValidation: RecordValidationValues = {
  validationType: 'PEER_REVIEW',
  evidence: '',
  note: '',
};

/**
 * The payload the API expects.
 *
 * The empty strings are dropped rather than sent: a validation with no
 * note is a validation with no note, and the database refuses to store
 * an empty one.
 */
export function toRecordValidationPayload(values: RecordValidationValues) {
  return {
    validationType: values.validationType,
    ...(values.evidence.trim() ? { evidence: values.evidence.trim() } : {}),
    ...(values.note.trim() ? { note: values.note.trim() } : {}),
  };
}
