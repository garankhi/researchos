import {
  parseRecordDraft,
  type RecordDraftProposal,
} from './assistant-record-draft.js';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { AssistantEvidenceDto } from './assistant.dto.js';
import { limits } from './assistant-limits.js';
import { parseSteps, type AssistantStep } from './assistant-steps.js';
import {
  parseAnalytics,
  type AnalyticsPlan,
  type AnalyticsResult,
} from './analytics-plan.js';

export const REPORT_PREFIX = '\u001eResearchOS:analytics:1:';
type Fallback = 'local' | 'unavailable' | 'invalid' | 'quota';
export type Report = {
  question: string;
  analytics: AnalyticsPlan | null;
  analyticsChecks?: AnalyticsCheck[];
  notice?: Fallback | 'noPrevious';
  answer?: string;
  recordDraft?: RecordDraftProposal;
  steps?: AssistantStep[];
};

export type AnalyticsCheck = { plan: AnalyticsPlan; digest: string };
type Execute = (plan: AnalyticsPlan) => Promise<AnalyticsResult>;

export function analyticsDigest(result: AnalyticsResult) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        result.total,
        result.groupCount,
        result.rows.map(({ label, count, kind, id }) => [
          label,
          count,
          kind,
          id,
        ]),
        result.sources.map(({ kind, id, title }) => [kind, id, title]),
        ...(result.ungrouped ? [result.ungrouped] : []),
      ]),
    )
    .digest('hex');
}

export function validAnalyticsChecks(
  raw: unknown,
  last: AnalyticsPlan | null | undefined,
): raw is AnalyticsCheck[] {
  return (
    !!last &&
    Array.isArray(raw) &&
    raw.length > 0 &&
    raw.length <= limits.agentSteps &&
    raw.every(
      (entry: AnalyticsCheck) =>
        entry &&
        typeof entry === 'object' &&
        Object.keys(entry).length === 2 &&
        parseAnalytics(entry.plan) &&
        typeof entry.digest === 'string' &&
        /^[a-f0-9]{64}$/.test(entry.digest),
    ) &&
    isDeepStrictEqual(raw.at(-1).plan, last)
  );
}

// The step log is capped. It provides a lower bound on completed analyses,
// including zero totals, but direct reports have no counts until first read.
export function missingAnalyticsChecks({
  steps,
  analyticsChecks,
}: Pick<Report, 'steps' | 'analyticsChecks'>) {
  const completed = steps?.filter(
    (step) =>
      step.kind === 'analyzing' &&
      step.status === 'done' &&
      step.detail?.resultCount !== undefined,
  );
  return (completed?.length ?? 0) > (analyticsChecks?.length ?? 0);
}

// Each analysis may have contributed to the prose. Return the last result for
// presentation only after all earlier samples and groups have been verified.
export async function replayAnalytics(
  checks: AnalyticsCheck[],
  execute: Execute,
) {
  let result: AnalyticsResult | undefined;
  for (const { plan, digest } of checks) {
    result = await execute(plan);
    if (analyticsDigest(result) !== digest) return;
  }
  return result;
}

export function encodeReport(report: Report) {
  return REPORT_PREFIX + JSON.stringify(report);
}
export function missingSourcesReport(question: string, steps: AssistantStep[]) {
  return encodeReport({
    question,
    analytics: null,
    notice: 'noPrevious',
    steps,
  });
}

export function decodeReport(content: string): Report | undefined {
  if (!content.startsWith(REPORT_PREFIX)) return;
  try {
    const data = JSON.parse(content.slice(REPORT_PREFIX.length)) as Report;
    if (typeof data.question !== 'string' || data.question.length > 8000)
      return;
    const analytics =
      data.analytics === null ? null : parseAnalytics(data.analytics);
    if (analytics === undefined) return;
    if (
      data.analyticsChecks !== undefined &&
      !validAnalyticsChecks(data.analyticsChecks, analytics)
    )
      return;
    if (
      data.notice !== undefined &&
      !['local', 'unavailable', 'invalid', 'quota', 'noPrevious'].includes(
        data.notice,
      )
    )
      return;
    let answer: string | undefined;
    if (data.answer !== undefined) {
      if (
        typeof data.answer !== 'string' ||
        data.answer.length > limits.answerChars
      )
        return;
      answer = data.answer;
    }
    const recordDraft = parseRecordDraft(data.recordDraft);
    if (data.recordDraft !== undefined && !recordDraft) return;
    let steps: AssistantStep[] | undefined;
    if (data.steps !== undefined) {
      steps = parseSteps(data.steps);
      if (!steps) return;
    }
    return {
      question: data.question,
      analytics,
      ...(data.analyticsChecks
        ? { analyticsChecks: data.analyticsChecks }
        : {}),
      notice: data.notice,
      ...(recordDraft ? { recordDraft } : {}),
      ...(answer !== undefined ? { answer } : {}),
      ...(steps ? { steps } : {}),
    };
  } catch {
    return;
  }
}

export async function reportEvidence(
  report: Report,
  execute: Execute,
): Promise<AssistantEvidenceDto> {
  if (
    missingAnalyticsChecks(report) ||
    (report.analytics &&
      (report.answer || report.recordDraft) &&
      !report.analyticsChecks)
  )
    return { answer: '', sources: [], notice: 'changed' };
  if (report.notice === 'noPrevious')
    return {
      answer: '',
      sources: [],
      notice: report.notice,
      steps: report.steps,
    };
  if (!report.analytics)
    return {
      answer: report.answer ?? '',
      ...(report.recordDraft ? { recordDraft: report.recordDraft } : {}),
      sources: [],
      notice: 'unsupported',
      ...(report.steps?.length ? { steps: report.steps } : {}),
    };
  const plan = report.analytics;
  const checked = report.analyticsChecks
    ? await replayAnalytics(report.analyticsChecks, execute)
    : await execute(plan);
  if (!checked) return { answer: '', sources: [], notice: 'changed' };
  const { sources, ...result } = checked;
  return {
    answer: report.answer ?? '',
    ...(report.recordDraft ? { recordDraft: report.recordDraft } : {}),
    sources,
    notice: report.notice,
    ...(report.steps?.length ? { steps: report.steps } : {}),
    analytics: {
      ...plan,
      ...result,
      keyword: plan.keyword ?? undefined,
      authorName: plan.authorName ?? undefined,
      groupName: plan.groupName ?? undefined,
      fromYear: plan.fromYear ?? undefined,
      toYear: plan.toYear ?? undefined,
    },
  };
}
