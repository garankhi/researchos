import {
  htmlTagPattern,
  parseRecordDraft,
  type RecordDraftProposal,
} from './assistant-record-draft.js';
export {
  parseRecordDraft,
  type RecordDraftProposal,
} from './assistant-record-draft.js';
import type { DetailEvidence } from './assistant-details.js';
import { parseAnalytics } from './analytics-plan.js';
import {
  missingAnalyticsChecks,
  validAnalyticsChecks,
  type AnalyticsCheck,
} from './analytics-report.js';
import { parseSteps, type AssistantStep } from './assistant-steps.js';
import { parseStoredList } from './list-plan.js';
import { parseRanked } from './ranked-papers.js';
import {
  limits,
  isAspectList,
  isLabTab,
  isPdfAspect,
  type LabTab,
  type PdfAspect,
} from './assistant-limits.js';
import { createHash } from 'node:crypto';
import {
  metadataPlan,
  parsePlan,
  type AgentPlan,
  type AgentSubPlan,
  type Plan,
  type SearchSource,
} from './assistant-search.js';
import {
  passagesDigest,
  validPassagePositions,
  type PassagePosition,
  type PdfPassage,
  type AssistantPdf,
} from './assistant-pdf.js';
import type { AssistantEvidenceDto } from './assistant.dto.js';

// Kept outside model text and legacy Phase 2 plan JSON. No raw evidence in history.
export const EVIDENCE_PREFIX = '\u001eResearchOS:1:';
const notices = [
  'quota',
  'unavailable',
  'invalid',
  'changed',
  'empty',
  'local',
  'pdfUnavailable',
  'pdfInsufficient',
  'draftIncomplete',
  'pdfDisabled',
  // Statements that failed a check were left out of the answer.
  'partial',
] as const;
export type Notice = (typeof notices)[number];
export type AgentPdfSnapshot = {
  indices: number[];
  passageDigest: string;
  passageHashes: string[];
  passagePositions?: PassagePosition[];
};

export type Snapshot = {
  plan: Plan;
  digest: string;
  answer: string;
  notice?: Notice;
  steps?: AssistantStep[];
  agentPdf?: AgentPdfSnapshot;
  // In order of OUTPUT references, including those with no readable PDF.
  agentAvailability?: boolean[];
  agentDetails?: DetailEvidence;
  analyticsChecks?: AnalyticsCheck[];
  // One for each “[N]” in the answer, in order. Only links depend on it.
  citationTabs?: LabTab[];
  recordDraft?: RecordDraftProposal;
  pdf?: {
    indices: number[];
    question: string;
    retrieval?: string;
    partialAnswer?: boolean;
    requested?: PdfAspect[];
    aspects?: PdfAspect[];
    checks?: { accepted: number; rejected: string[]; missing: number }[];
    passageDigest?: string;
    passageHashes?: string[];
    // One-based passage, offset and length in the normalized, redacted text.
    anchors?: [number, number, number][];
  };
};

export function fingerprint(sources: SearchSource[]) {
  // Order matters: [1] must never be silently attached to a different item.
  return createHash('sha256')
    .update(
      JSON.stringify(
        sources.map((s) => [
          s.kind,
          s.id,
          s.revision,
          s.title,
          s.excerpt,
          s.authors,
          s.year,
          s.outputGroup,
          ...(s.doi ? [s.doi] : []),
        ]),
      ),
    )
    .digest('hex');
}

function parseSubPlan(raw: unknown): AgentSubPlan | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const candidate = raw as { scope?: unknown; q?: unknown; listing?: unknown };
  if (candidate.scope === 'ranked') return parseRanked(raw);
  if (candidate.scope === 'list') {
    const listing = parseStoredList(candidate.listing);
    if (!listing || candidate.q !== '' || Object.keys(raw).length !== 3)
      return undefined;
    return { scope: 'list', q: '', listing };
  }
  if ('metadataOnly' in raw) {
    const { metadataOnly, ...keyword } = raw;
    if (metadataOnly !== true) return;
    const parsed = parsePlan(JSON.stringify(keyword));
    if (!parsed || (parsed.scope !== 'research' && parsed.scope !== 'all'))
      return;
    return metadataPlan(parsed);
  }
  return parsePlan(JSON.stringify(raw));
}

export function parseAgentPlan(
  raw: unknown,
  allowEmpty = false,
): AgentPlan | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const candidate = raw as Record<string, unknown>;
  const keys = Object.keys(candidate);
  const allowedKeys = ['scope', 'q', 'subPlans', 'room', 'analytics'];
  if (!keys.every((key) => allowedKeys.includes(key))) return undefined;
  if (
    candidate.scope !== 'agent' ||
    typeof candidate.q !== 'string' ||
    candidate.q.length > 1000 ||
    !Array.isArray(candidate.subPlans) ||
    candidate.subPlans.length > limits.agentSubPlans
  )
    return undefined;
  const { room } = candidate;
  if (
    room !== undefined &&
    (typeof room !== 'number' ||
      !Number.isSafeInteger(room) ||
      room < 1 ||
      room > limits.agentSources)
  )
    return undefined;
  const subPlans: AgentSubPlan[] = [];
  for (const sub of candidate.subPlans) {
    const parsed = parseSubPlan(sub);
    if (!parsed) return undefined;
    subPlans.push(parsed);
  }
  let analytics: AgentPlan['analytics'];
  if (candidate.analytics !== undefined) {
    const parsed = parseAnalytics(candidate.analytics);
    if (!parsed) return undefined;
    analytics = parsed;
  }
  if (!subPlans.length && !analytics && !allowEmpty) return undefined;
  return {
    scope: 'agent',
    q: candidate.q,
    subPlans,
    ...(room !== undefined && { room }),
    ...(analytics ? { analytics } : {}),
  };
}

export function decodeSnapshot(content: string): Snapshot | undefined {
  if (!content.startsWith(EVIDENCE_PREFIX)) return;
  try {
    const value = JSON.parse(content.slice(EVIDENCE_PREFIX.length)) as Snapshot;
    let recordDraft: RecordDraftProposal | undefined;
    if (value.recordDraft !== undefined) {
      recordDraft = parseRecordDraft(value.recordDraft);
      if (!recordDraft) return;
    }
    const plan: Plan | undefined =
      value.plan.scope === 'agent'
        ? parseAgentPlan(
            value.plan,
            Boolean(recordDraft) || value.notice === 'draftIncomplete',
          )
        : parseSubPlan(value.plan);
    let steps: AssistantStep[] | undefined;
    if (value.steps !== undefined) {
      steps = parseSteps(value.steps);
      if (!steps) return;
    }
    if (
      value.analyticsChecks !== undefined &&
      (plan?.scope !== 'agent' ||
        value.pdf !== undefined ||
        !validAnalyticsChecks(value.analyticsChecks, plan.analytics))
    )
      return;
    if (
      value.agentAvailability !== undefined &&
      (value.pdf !== undefined ||
        !Array.isArray(value.agentAvailability) ||
        !value.agentAvailability.length ||
        value.agentAvailability.length > limits.agentSources ||
        !value.agentAvailability.every((flag) => typeof flag === 'boolean'))
    )
      return;
    if (
      value.citationTabs !== undefined &&
      (value.pdf !== undefined ||
        !Array.isArray(value.citationTabs) ||
        !value.citationTabs.every(isLabTab) ||
        value.citationTabs.length !==
          String(value.answer).match(/\[\d+\]/g)?.length)
    )
      return;
    if (value.agentDetails !== undefined) {
      const details = value.agentDetails;
      if (
        value.pdf !== undefined ||
        !details ||
        typeof details !== 'object' ||
        Object.keys(details).length !== 2 ||
        typeof details.digest !== 'string' ||
        !/^[a-f0-9]{64}$/.test(details.digest) ||
        !Array.isArray(details.indices) ||
        !details.indices.length ||
        details.indices.length > limits.agentSources ||
        new Set(details.indices).size !== details.indices.length ||
        !details.indices.every(
          (i) => Number.isSafeInteger(i) && i > 0 && i <= limits.agentSources,
        )
      )
        return;
    }
    if (value.agentPdf !== undefined) {
      if (value.pdf !== undefined) return;
      const raw = value.agentPdf as Record<string, unknown>;
      if (
        !raw ||
        typeof raw !== 'object' ||
        Array.isArray(raw) ||
        Object.keys(raw).some(
          (k) =>
            k !== 'indices' &&
            k !== 'passageDigest' &&
            k !== 'passageHashes' &&
            k !== 'passagePositions',
        )
      )
        return;
      const { indices, passageDigest, passageHashes } = raw;
      if (
        !Array.isArray(indices) ||
        indices.length < 1 ||
        indices.length > limits.agentSources ||
        new Set(indices).size !== indices.length ||
        !indices.every(
          (i) =>
            typeof i === 'number' &&
            Number.isSafeInteger(i) &&
            i > 0 &&
            i <= limits.agentSources,
        ) ||
        typeof passageDigest !== 'string' ||
        !/^[a-f0-9]{64}$/.test(passageDigest) ||
        !Array.isArray(passageHashes) ||
        passageHashes.length < 1 ||
        passageHashes.length > limits.agentPdfPassages ||
        (raw.passagePositions !== undefined &&
          !validPassagePositions(raw.passagePositions, passageHashes.length)) ||
        new Set(passageHashes).size !== passageHashes.length ||
        !passageHashes.every(
          (h) => typeof h === 'string' && /^[0-9a-f]{64}$/.test(h),
        )
      )
        return;
    }
    if (value.pdf !== undefined) {
      const { indices, question, passageDigest, passageHashes } = value.pdf;
      const { anchors } = value.pdf;
      const { requested, aspects } = value.pdf;
      if (requested !== undefined && !isAspectList(requested)) return;
      if (
        aspects !== undefined &&
        (!Array.isArray(aspects) ||
          !aspects.length ||
          aspects.length > limits.pdfClaims ||
          !aspects.every(isPdfAspect) ||
          typeof value.answer !== 'string' ||
          aspects.length !== value.answer.split('\n').length)
      )
        return;
      const passages = limits.pdfPages * limits.pdfWorks;
      if (
        anchors !== undefined &&
        (!Array.isArray(anchors) ||
          anchors.length > limits.pdfClaims * passages ||
          !anchors.every(
            (a) =>
              Array.isArray(a) &&
              a.length === 3 &&
              a.every(Number.isSafeInteger) &&
              a[0] > 0 &&
              a[0] <= passages &&
              a[1] >= 0 &&
              a[2] >= limits.minQuoteChars,
          ))
      )
        return;
      if (
        passageHashes !== undefined &&
        (!Array.isArray(passageHashes) ||
          !passageHashes.length ||
          passageHashes.length > limits.pdfPages * limits.pdfWorks ||
          new Set(passageHashes).size !== passageHashes.length ||
          !passageHashes.every(
            (h) => typeof h === 'string' && /^[0-9a-f]{64}$/.test(h),
          ))
      )
        return;
      if (
        !Array.isArray(indices) ||
        indices.length < 1 ||
        indices.length > limits.pdfWorks ||
        new Set(indices).size !== indices.length ||
        !indices.every((i) => Number.isSafeInteger(i) && i > 0) ||
        typeof question !== 'string' ||
        !question.trim() ||
        question.length > 8000 ||
        (value.pdf.retrieval !== undefined &&
          (typeof value.pdf.retrieval !== 'string' ||
            value.pdf.retrieval.length > limits.pdfQueryChars)) ||
        (value.pdf.partialAnswer !== undefined &&
          typeof value.pdf.partialAnswer !== 'boolean') ||
        (passageDigest !== undefined && !/^[a-f0-9]{64}$/.test(passageDigest))
      )
        return;
    }
    if (
      plan &&
      (value.notice === undefined || notices.includes(value.notice)) &&
      typeof value.answer === 'string' &&
      /^[a-f0-9]{64}$/.test(value.digest)
    )
      return {
        ...value,
        plan,
        ...(steps ? { steps } : {}),
        ...(recordDraft ? { recordDraft } : {}),
      };
  } catch {
    // Corrupt or unsupported stored responses must stay hidden.
  }
}

export function displaySources(rows: SearchSource[]) {
  return rows.map(
    ({ id, kind, title, excerpt, authors, year, outputGroup }) => ({
      id,
      kind,
      title,
      excerpt: [year, outputGroup, authors, excerpt]
        .filter(Boolean)
        .join(' · ')
        .slice(0, limits.excerptChars),
    }),
  );
}

export function viewEvidence(
  snapshot: Snapshot,
  rows: SearchSource[],
): AssistantEvidenceDto {
  // A source card cannot verify a completed read of related data or a PDF.
  if (
    snapshot.notice === 'changed' ||
    snapshot.digest !== fingerprint(rows) ||
    missingAnalyticsChecks(snapshot) ||
    snapshot.steps?.some((step) => {
      if (step.kind !== 'reading' || step.status !== 'done') return false;
      if (step.detail?.resultCount === 0) return false;
      if (step.detail?.scope === 'metadata') return !snapshot.agentDetails;
      if (step.detail?.scope === 'pdf') return !snapshot.agentPdf;
      return true;
    })
  )
    return { answer: '', sources: [], notice: 'changed' };
  const list =
    snapshot.plan.scope === 'list' &&
    // The list header has no text for records, which only the agent lists.
    snapshot.plan.listing.entity !== 'records'
      ? snapshot.plan.listing
      : undefined;
  return {
    ...(list && {
      listing: {
        entity: list.entity,
        order: list.order,
        limit: list.limit,
        offset: list.offset,
        keyword: list.keyword ?? undefined,
        status: list.status ?? undefined,
        hasPdf: list.hasPdf ?? undefined,
        fromYear: list.fromYear ?? undefined,
        toYear: list.toYear ?? undefined,
      },
    }),
    answer: snapshot.answer,
    sources: displaySources(rows),
    notice: snapshot.notice,
    ...(snapshot.citationTabs && { citationTabs: snapshot.citationTabs }),
    ...(snapshot.steps?.length ? { steps: snapshot.steps } : {}),
    ...(snapshot.recordDraft ? { recordDraft: snapshot.recordDraft } : {}),
  };
}

/**
 * Re-authorizes and verifies every PDF passage captured during a multi-step
 * agent investigation so revoked or edited PDFs fail closed on reload.
 */
export async function verifiedPdfPassages(
  actor: string,
  agentPdf: AgentPdfSnapshot,
  rows: SearchSource[],
  pdf: Pick<AssistantPdf, 'replay'>,
): Promise<PdfPassage[] | undefined> {
  const readWorks = agentPdf.indices.map((i) => rows[i - 1]);
  if (readWorks.some((work) => work?.kind !== 'OUTPUT' || !work.revision))
    return;
  const replayed = await pdf.replay(
    actor,
    readWorks,
    agentPdf.passageHashes,
    limits.agentPdfPassages,
    agentPdf.passagePositions,
  );
  if (
    replayed.length !== agentPdf.passageHashes.length ||
    passagesDigest(replayed) !== agentPdf.passageDigest
  )
    return;
  return replayed;
}

function stripCodeSpans(text: string): string {
  return text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\r\n]+`/g, ' ');
}

export function validReferences(text: string, count: number) {
  if (/\]\s*\(|https?:\/\/|!\[/.test(text) || htmlTagPattern.test(text)) {
    return false;
  }
  const prose = stripCodeSpans(text);
  const refs = [...prose.matchAll(/\[([^\]]*)\]/g)];
  return (
    refs.length > 0 &&
    refs.every(([, ref]) => /^[1-9]\d*$/.test(ref) && Number(ref) <= count)
  );
}

/**
 * Validates answers produced without retrieved item sources (for example pure
 * analytics insights or empty-catalogue explanations) so fabricated citations,
 * links, images, or HTML are never emitted.
 */
export function validUngroundedText(text: string) {
  return (
    text.trim().length > 0 &&
    text.length <= limits.answerChars &&
    !/\[\d+\]|\]\s*\(|https?:\/\/|!\[/.test(text) &&
    !htmlTagPattern.test(text)
  );
}

// The refs that the previous answer cites tell the agent what “it” means. The
// text of that answer is never sent again.
export type Prior = Pick<Snapshot, 'plan' | 'digest'> & { cited?: number[] };
export function priorOf({ plan, digest, answer }: Snapshot): Prior {
  const cited = [...answer.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
  return { plan, digest, ...(cited.length && { cited: [...new Set(cited)] }) };
}

export function modelSources(rows: SearchSource[]) {
  const redact = (s: string) =>
    s.replace(
      /https?:\/\/\S+|[\w.+-]+@[\w.-]+\.\w+|\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi,
      '[redacted]',
    );
  return rows.map((s, i) => ({
    ref: i + 1,
    kind: s.kind,
    title: redact(s.title.slice(0, limits.titleChars)),
    ...(s.doi ? { doi: s.doi } : {}),
    excerpt: redact(s.excerpt),
    authors: s.authors ? redact(s.authors) : undefined,
    year: s.year,
    outputGroup: s.outputGroup ? redact(s.outputGroup) : undefined,
  }));
}
