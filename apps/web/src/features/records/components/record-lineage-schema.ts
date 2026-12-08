import { z } from 'zod';

/**
 * The inheritance types the platform suggests.
 *
 * A lineage edge names what the successor inherits from the predecessor.
 * Three phrasings cover the common cases — a method refined, a result
 * replicated, a dataset extended — but the backend accepts any word, so
 * the suggestions are a starting point rather than a closed list.
 */
export const INHERITANCE_TYPE_SUGGESTIONS = [
  'refined_method',
  'replicated_result',
  'extended_dataset',
] as const;

export type InheritanceTypeSuggestion =
  (typeof INHERITANCE_TYPE_SUGGESTIONS)[number];

/**
 * The value the picker carries when the researcher writes their own.
 *
 * It is not an inheritance type — it is the choice "none of these three",
 * which is what opens the free-text field.
 */
export const CUSTOM_INHERITANCE_TYPE = '__custom__';

/**
 * What the lineage form collects.
 *
 * The predecessor is a choice, not a fact: a record may stand on
 * nothing, and saying so is the `isRoot` tick. The inheritance type is
 * either one of the suggestions or something the researcher writes.
 */
export const recordLineageSchema = z
  .object({
    /**
     * Whether the record is declared a root of the lineage — it stands
     * on nothing.
     */
    isRoot: z.boolean(),
    /** The record this one stands on. Empty when the record is a root. */
    predecessorRecordId: z.string(),
    /** The suggestion the researcher picked, or the custom marker. */
    inheritanceTypeChoice: z.string(),
    /** What the researcher wrote, when they wrote their own. */
    customInheritanceType: z
      .string()
      .trim()
      .max(100, 'record_inheritance_type_too_long'),
  })
  .superRefine((values, ctx) => {
    if (!values.isRoot && !values.predecessorRecordId) {
      ctx.addIssue({
        code: 'custom',
        path: ['predecessorRecordId'],
        message: 'record_predecessor_required',
      });
    }

    if (
      values.inheritanceTypeChoice === CUSTOM_INHERITANCE_TYPE &&
      !values.customInheritanceType.trim()
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['customInheritanceType'],
        message: 'record_inheritance_type_required',
      });
    }
  });

export type RecordLineageValues = z.infer<typeof recordLineageSchema>;

export const emptyRecordLineage: RecordLineageValues = {
  isRoot: false,
  predecessorRecordId: '',
  inheritanceTypeChoice: INHERITANCE_TYPE_SUGGESTIONS[0],
  customInheritanceType: '',
};

/**
 * The payload the create mutation sends.
 *
 * A root of the lineage has no predecessor, so the field is sent as
 * `null` — the backend reads a missing predecessor as a root, and an
 * explicit null says the same thing.
 */
export function toRecordLineagePayload(values: RecordLineageValues) {
  const inheritanceType =
    values.inheritanceTypeChoice === CUSTOM_INHERITANCE_TYPE
      ? values.customInheritanceType.trim()
      : values.inheritanceTypeChoice;

  return {
    predecessorRecordId: values.isRoot ? null : values.predecessorRecordId,
    inheritanceType,
  };
}
