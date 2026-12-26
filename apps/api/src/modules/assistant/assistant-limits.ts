import { pdfWindowChars, pdfWindowOverlap } from '@researchos/database';
// Resource budgets are independent of the user's language and the model provider.
// Publish the selection cap through /assistant/usage so the composer stays in sync.
export const limits = Object.freeze({
  searchConcurrency: 2,
  followUpQuestions: 3,
  followUpChars: 500,
  searchPerScope: 2,
  searchResults: 6,
  listRows: 25,
  // A list this short is shown whole when a keyword matches nothing.
  browseRows: 8,
  excerptChars: 400,
  authorChars: 300,
  groupChars: 180,
  titleChars: 240,
  analyticsRows: 25,
  analyticsSamples: 6,
  historyTurns: 10,
  historyChars: 24_000,
  routeHistoryChars: 4096,
  planningEntries: 256,
  planningMs: 120_000,
  quotaPauseMs: 30_000,
  // Calls that may wait for a gateway slot, for each slot, and how long.
  // Of 469 real calls, half ended within 2.5 s and 95% within 5.6 s, so the
  // last in the queue has its turn within 7 s in 95% of cases.
  gatewayQueue: 2,
  gatewayWaitMs: 8000,
  routeMs: 20_000,
  synthesisMs: 60_000,
  turnMs: 90_000,
  chatChars: 65_536,
  answerChars: 16_000,
  routeTokens: 256,
  chatTokens: 2048,
  synthesisTokens: 1200,
  detailAbstractChars: 2500,
  pdfWorks: 3,
  pdfPages: 4,
  pdfChars: pdfWindowChars,
  pdfOverlap: pdfWindowOverlap,
  pdfCandidates: 16,
  pdfTerms: 32,
  pdfQueryChars: 512,
  pdfAttempts: 2,
  pdfClaims: 12,
  verifyBatches: 3,
  pdfSynthesisTokens: 2048,
  claimChars: 800,
  claimPassageChars: 12_000,
  listExcerptChars: 160,
  labMembers: 30,
  draftNoteChars: 600,
  minQuoteChars: 12,
  verbatimWords: 12,
  verbatimChars: 50,
  sqlMs: 3000,
  txWaitMs: 2000,
  txMs: 5000,
  agentSteps: 8,
  calculations: 8,
  repairSteps: 4,
  partialCuts: 6,
  // Citations of labs in one answer. Beyond this they open the lab page.
  locatedCitations: 40,
  // The answer is ready and waits for it, so not longer than a usual call.
  locateMs: 8000,
  // Eleven papers and the people behind them have to fit in one answer.
  agentSources: 24,
  agentSubPlans: 12,
  // The limit of answers saved without one. Never change it.
  earlierSources: 16,
  // Alternatives or DOIs of one question, each with its own lookup.
  alternatives: 6,
  agentPdfReads: 4,
  agentPdfPassages: 16,
  agentTokens: 2400,
});

// The tabs of a lab page, and its header for anything else.
export const labTabs = [
  'overview',
  'outputs',
  'members',
  'directions',
  'opportunities',
  'projects',
] as const;
export type LabTab = (typeof labTabs)[number];
export function isLabTab(value: unknown): value is LabTab {
  return labTabs.some((tab) => tab === value);
}

// Stable keys for new findings. Existing snapshots have no criterion labels.
export const pdfAspects = [
  'method',
  'data',
  'results',
  'limitations',
  'other',
] as const;
export type PdfAspect = (typeof pdfAspects)[number];
export function isPdfAspect(value: unknown): value is PdfAspect {
  return pdfAspects.some((key) => key === value);
}
export function isAspectList(value: unknown): value is PdfAspect[] {
  return (
    Array.isArray(value) &&
    value.length <= pdfAspects.length &&
    new Set(value).size === value.length &&
    value.every(isPdfAspect)
  );
}
