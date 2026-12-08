import { z } from 'zod';

/**
 * The knowledge a record carries.
 *
 * Only the title is required: a record starts as a draft, and the gates
 * live in the transitions — a confirm refuses a record without a claim
 * and a method, a validate refuses one without evidence. So the form
 * asks for the rest but never refuses to let a researcher save a draft.
 *
 * The limits mirror the API's own, so the browser refuses the same
 * values the server would.
 */
export const recordDetailsSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'record_title_required')
    .max(500, 'record_title_too_long'),
  problemStatement: z
    .string()
    .trim()
    .max(20_000, 'record_problem_statement_too_long'),
  researchQuestions: z
    .array(z.string().trim().max(1_000, 'record_research_questions_too_long'))
    .max(20, 'record_research_questions_invalid'),
  claim: z.string().trim().max(20_000, 'record_claim_too_long'),
  evidence: z.string().trim().max(20_000, 'record_evidence_too_long'),
  methodology: z.string().trim().max(20_000, 'record_methodology_too_long'),
  finding: z.string().trim().max(20_000, 'record_finding_too_long'),
  evidenceOfAiUse: z.boolean(),
  aiTaskDescription: z
    .string()
    .trim()
    .max(5_000, 'record_ai_task_description_too_long'),
  aiContributionSummary: z
    .string()
    .trim()
    .max(5_000, 'record_ai_contribution_summary_too_long'),
  humanDecisionPoints: z
    .string()
    .trim()
    .max(5_000, 'record_human_decision_points_too_long'),
});

export type RecordDetailsValues = z.infer<typeof recordDetailsSchema>;

export const emptyRecordDetails: RecordDetailsValues = {
  title: '',
  problemStatement: '',
  researchQuestions: [],
  claim: '',
  evidence: '',
  methodology: '',
  finding: '',
  evidenceOfAiUse: false,
  aiTaskDescription: '',
  aiContributionSummary: '',
  humanDecisionPoints: '',
};

/**
 * The payload the create mutation sends.
 *
 * The optional fields are dropped when they are empty: the API stores
 * `null` for an absent value, and an empty string is not the same thing
 * as "the researcher wrote nothing here".
 */
export function toRecordPayload(values: RecordDetailsValues) {
  // A field the researcher only typed spaces into is a field they did
  // not write, so it is dropped rather than sent as an empty sentence.
  const written = (value: string) => value.trim().length > 0;

  return {
    title: values.title.trim(),
    ...(written(values.problemStatement) && {
      problemStatement: values.problemStatement.trim(),
    }),
    ...(values.researchQuestions.length > 0 && {
      researchQuestions: values.researchQuestions.map((question) =>
        question.trim(),
      ),
    }),
    ...(written(values.claim) && { claim: values.claim.trim() }),
    ...(written(values.evidence) && { evidence: values.evidence.trim() }),
    ...(written(values.methodology) && {
      methodology: values.methodology.trim(),
    }),
    ...(written(values.finding) && { finding: values.finding.trim() }),
    evidenceOfAiUse: values.evidenceOfAiUse,
    // The disclosure fields only exist while the tick is given, so what
    // was typed before it was unchecked is not part of the disclosure.
    ...(values.evidenceOfAiUse &&
      written(values.aiTaskDescription) && {
        aiTaskDescription: values.aiTaskDescription.trim(),
      }),
    ...(values.evidenceOfAiUse &&
      written(values.aiContributionSummary) && {
        aiContributionSummary: values.aiContributionSummary.trim(),
      }),
    ...(values.evidenceOfAiUse &&
      written(values.humanDecisionPoints) && {
        humanDecisionPoints: values.humanDecisionPoints.trim(),
      }),
  };
}
