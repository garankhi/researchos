import { randomUUID } from 'node:crypto';
import { jsonSchema, tool, type ToolSet } from 'ai';
import { analyticsSchema, parseAnalyticsCall } from './analytics-plan.js';
import { analyticsDigest, type AnalyticsCheck } from './analytics-report.js';
import { unknownName, type AssistantAnalytics } from './assistant-analytics.js';
import {
  fingerprint,
  modelSources,
  parseRecordDraft,
  type RecordDraftProposal,
  type Prior,
} from './assistant-evidence.js';
import {
  type CatalogueTotal,
  citationConflict,
  citationIssue,
  claimsToVerify,
  type ShownList,
  fullyCited,
  noteExcerpt,
  numbersIn,
  quotesNotes,
  sourceFields,
  supportedStart,
  withReferences,
} from './assistant-citations.js';
import {
  calculate,
  type Calculation,
  type CalculationRequest,
  sameCalculation,
} from './assistant-calculator.js';
import { presentedAs, unsupportedClaims } from './assistant-verification.js';
import type { AnalyticsPlan } from './analytics-plan.js';
import { draftResults, type DraftResult } from './assistant-record-draft.js';
import { readDetails } from './assistant-details.js';
import { limits } from './assistant-limits.js';
import {
  passageHash,
  type AssistantPdf,
  type PdfPassage,
} from './assistant-pdf.js';
import { passagesForModel } from './pdf-evidence.js';
import {
  GatewayFailure,
  type AssistantModel,
  type Turn,
  type ClaimToCheck,
} from './assistant-provider.js';
import { articleDois, type EvidenceNeed } from './assistant-requirements.js';
import {
  anyWord,
  metadataPlan,
  parsePlan,
  scopes,
  type AgentSubPlan,
  type AssistantSearch,
  type KeywordPlan,
  type SearchSource,
} from './assistant-search.js';
import { redactSensitiveText, type StepTracker } from './assistant-steps.js';
import { discoveryInstructions, planSchema } from './discovery-schema.js';
import {
  listSchema,
  listStatuses,
  opportunityListStatuses,
  parseListCall,
} from './list-plan.js';
import type { ResearchDiscovery } from './research-discovery.js';
import type { RankedPlan } from './ranked-papers.js';
import { SearchTab } from '../discovery/dto/search-query.dto.js';
import { researchGateway } from './research-model.js';

export type UsageAccumulator = (step: {
  inputTokens?: number;
  outputTokens?: number;
}) => void;

export type AgentContext = {
  actor: string;
  question: string;
  restrictToMetadata: boolean;
  history: Turn[];
  previous?: Prior;
  search: AssistantSearch;
  discovery?: ResearchDiscovery;
  analytics: AssistantAnalytics;
  pdf?: AssistantPdf;
  model: AssistantModel;
  signal: AbortSignal;
  steps: StepTracker;
  onUsage: UsageAccumulator;
  // Mutable turn state accumulated across tool calls.
  sources: SearchSource[];
  sourceRefs: Map<string, number>;
  // Redacted tool results only. Never persisted in the snapshot.
  details: Map<number, object>;
  // Refs whose details came along with a list. The model did not choose them.
  listed?: Set<number>;
  // Rechecks access to everything collected so far.
  recheck?: () => Promise<boolean>;
  draftAttempted?: boolean;
  draftCorrected?: boolean;
  draftMismatch?: boolean;
  // The model was told that figures in the notes contradict each other.
  draftInconsistent?: boolean;
  // A remark for the user about their notes, and those notes.
  draftNote?: string;
  draftSource?: string;
  subPlans: AgentSubPlan[];
  // How many sources the answer can hold.
  room: number;
  needsMergedReplay?: boolean;
  attemptedSubPlan?: AgentSubPlan;
  analyticsChecks: AnalyticsCheck[];
  catalogueTotals?: CatalogueTotal[];
  lists?: ShownList[];
  calculations?: Calculation[];
  sampleTitles?: string[];
  needs?: readonly EvidenceNeed[];
  analyticsCalls: number;
  unsupported: boolean;
  reuseFailure?: 'changed' | 'noPrevious';
  pdfReadCalls: number;
  pdfAvailability: Map<string, boolean>;
  pdfPassages: Map<string, { ref: number; passage: PdfPassage; hash: string }>;
  recordDraft?: RecordDraftProposal;
  fatalError?: GatewayFailure;
};

function recordedPdfPassages(ctx: AgentContext) {
  const entries = [...ctx.pdfPassages.values()];
  if (!entries.length) return undefined;
  const rows = entries.map((e) => e.passage);
  const formatted = passagesForModel(rows).map((item, i) => ({
    ref: entries[i].ref,
    page: item.page,
    title: item.title,
    ocr: item.ocr,
    partial: item.partial,
    text: item.text,
  }));
  return formatted;
}

const readsPdfs = (ctx: AgentContext) =>
  !!ctx.pdf &&
  !ctx.restrictToMetadata &&
  (ctx.pdfPassages.size > 0 ||
    !!ctx.needs?.some(
      (need) => need === 'paperContent' || need === 'itemContent',
    ));

// Another PDF can still be read for this answer.
export const canReadMore = (ctx: AgentContext) =>
  readsPdfs(ctx) && ctx.pdfReadCalls < limits.agentPdfReads;

export function agentEvidence(ctx: AgentContext) {
  return {
    // Independent of the reads left. A rejected claim stays rejected.
    readsPdfs: readsPdfs(ctx),
    sources: modelSources(ctx.sources).map((source, i) => ({
      ...source,
      ...(source.kind === 'OUTPUT' &&
        ctx.pdf && {
          pdfAvailable: ctx.pdfAvailability.get(ctx.sources[i].id),
        }),
    })),
    details: ctx.details,
    catalogueTotals: ctx.catalogueTotals,
    lists: ctx.lists,
    sampleTitles: ctx.sampleTitles,
    calculations: ctx.calculations,
    pdfPassages: recordedPdfPassages(ctx),
    draft: ctx.recordDraft,
  };
}

// Model-written history is never a source for a number or a claim.
function userMessages({ history, question }: AgentContext) {
  return [
    ...new Set([
      ...history
        .filter((turn) => turn.role === 'user')
        .map((turn) => turn.content),
      question,
    ]),
  ];
}

type AgentModelSource = ReturnType<typeof modelSources>[number] & {
  citation: string;
  pdfAvailable?: boolean;
};

const searchInputSchema = jsonSchema<KeywordPlan>({
  type: 'object',
  additionalProperties: false,
  properties: {
    scope: { type: 'string', enum: [...scopes] },
    q: {
      type: 'string',
      description:
        'Concise 1–3 word subject, title, or name verbatim (2–200 characters). Omit institution names (e.g. FPTU) and generic wrapper words (dataset, researcher, paper, project).',
    },
  },
  required: ['scope', 'q'],
});

const calculateInputSchema = jsonSchema<{ items: CalculationRequest[] }>({
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      minItems: 1,
      maxItems: limits.calculations,
      description:
        'In order. A later item may use the result of an earlier one.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['expression', 'measures', 'refs', 'constants'],
        properties: {
          expression: {
            type: 'string',
            description:
              'Digits with a decimal point and no thousands separator, + - * / ^ ( ), sqrt() and % directly after a number, e.g. 150 * (1 - 0.82), 9 / 30, sqrt(52), 1000 / 18. For a time of day: 03:50 + 26min or 16:10 - 14:55. No other units or words.',
          },
          measures: {
            type: 'string',
            description:
              'What the result is, with its unit, e.g. corals missed.',
          },
          refs: {
            type: 'array',
            items: { type: 'integer' },
            description:
              'Global refs of the sources that the numbers come from. [] if all come from the user or from catalogue totals.',
          },
          constants: {
            type: 'array',
            description:
              'Only unit conversions and definitions that are in no source, e.g. 1000 ms in a second. Otherwise [].',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['value', 'meaning'],
              properties: {
                value: { type: 'string', description: 'As in the expression.' },
                meaning: { type: 'string' },
              },
            },
          },
        },
      },
    },
  },
});

const emptyInputSchema = jsonSchema<Record<string, never>>({
  type: 'object',
  properties: {},
  required: [],
  additionalProperties: false,
});

const detailsInputSchema = jsonSchema<{ refs: number[] }>({
  type: 'object',
  additionalProperties: false,
  properties: {
    refs: {
      type: 'array',
      items: { type: 'integer', minimum: 1 },
      minItems: 1,
      maxItems: limits.pdfWorks,
      description:
        '1-based numeric refs of OUTPUT papers returned earlier in this turn.',
    },
  },
  required: ['refs'],
});

const readPdfInputSchema = jsonSchema<{ refs: number[]; query: string }>({
  type: 'object',
  additionalProperties: false,
  properties: {
    refs: {
      type: 'array',
      items: { type: 'integer', minimum: 1 },
      minItems: 1,
      maxItems: limits.pdfWorks,
      description:
        '1-based numeric refs of OUTPUT papers with pdfAvailable=true.',
    },
    query: {
      type: 'string',
      description:
        'Focused technical search terms describing the section or question to extract (2–200 characters; include English terms for English PDFs).',
    },
  },
  required: ['refs', 'query'],
});

const recordDraftInputSchema = jsonSchema<{
  title: string;
  problemStatement: string;
  researchQuestions: string[];
  claim: string;
  methodology: string;
  evidence: string;
  finding: string;
  userNote: string;
}>({
  type: 'object',
  additionalProperties: false,
  properties: {
    title: {
      type: 'string',
      description: 'Concise record title (required, max 500 chars).',
    },
    problemStatement: {
      type: 'string',
      description: 'Describe the research problem or knowledge gap.',
    },
    researchQuestions: {
      type: 'array',
      items: { type: 'string' },
      maxItems: 10,
      description:
        'Propose at least one concrete, testable question for a new study.',
    },
    claim: {
      type: 'string',
      description:
        'Supported claim only. Empty for a proposed study without results.',
    },
    methodology: {
      type: 'string',
      description:
        'Propose a method or evaluation plan. Distinguish proposals from completed experiments.',
    },
    evidence: {
      type: 'string',
      description:
        'Supporting evidence summary without raw URLs or HTML, or empty string if unknown.',
    },
    finding: {
      type: 'string',
      description:
        'Supported result only. Without sources, copy a finding from the user verbatim or leave empty.',
    },
    userNote: {
      type: 'string',
      description:
        'Shown to the user next to the draft. If something in their notes disagrees with a source or with its own numbers, or a named item is not visible, say so in one or two sentences, with the calculation or the citation. Otherwise an empty string.',
    },
  },
  required: [
    'title',
    'problemStatement',
    'researchQuestions',
    'claim',
    'methodology',
    'evidence',
    'finding',
    'userNote',
  ],
});

function resolveKindRefs(
  ctx: AgentContext,
  rawRefs: number[],
  kind: 'GROUP' | 'PROJECT' | 'RESEARCH_RECORD',
): { ref: number; row: SearchSource }[] | undefined {
  if (
    !Array.isArray(rawRefs) ||
    rawRefs.length < 1 ||
    rawRefs.length > limits.pdfWorks
  )
    return undefined;
  const unique = [...new Set(rawRefs)];
  const resolved: { ref: number; row: SearchSource }[] = [];
  for (const ref of unique) {
    if (!Number.isSafeInteger(ref) || ref < 1 || ref > ctx.sources.length)
      return undefined;
    const row = ctx.sources[ref - 1];
    if (row.kind !== kind) return undefined;
    resolved.push({ ref, row });
  }
  return resolved;
}

const groupRefsSchema = jsonSchema<{ refs: number[] }>({
  type: 'object',
  additionalProperties: false,
  properties: {
    refs: {
      type: 'array',
      items: { type: 'integer', minimum: 1 },
      minItems: 1,
      maxItems: limits.pdfWorks,
      description:
        '1-based numeric refs of GROUP items returned earlier in this turn.',
    },
  },
  required: ['refs'],
});

const projectRefsSchema = jsonSchema<{ refs: number[] }>({
  type: 'object',
  additionalProperties: false,
  properties: {
    refs: {
      type: 'array',
      items: { type: 'integer', minimum: 1 },
      minItems: 1,
      maxItems: limits.pdfWorks,
      description:
        '1-based numeric refs of PROJECT items returned earlier in this turn.',
    },
  },
  required: ['refs'],
});

const recordRefsSchema = jsonSchema<{ refs: number[] }>({
  type: 'object',
  additionalProperties: false,
  properties: {
    refs: {
      type: 'array',
      items: { type: 'integer', minimum: 1 },
      minItems: 1,
      maxItems: limits.pdfWorks,
      description:
        '1-based numeric refs of RESEARCH_RECORD items returned earlier in this turn.',
    },
  },
  required: ['refs'],
});

function resolveOutputRefs(
  ctx: AgentContext,
  rawRefs: number[],
): { ref: number; row: SearchSource }[] | undefined {
  if (
    !Array.isArray(rawRefs) ||
    rawRefs.length < 1 ||
    rawRefs.length > limits.pdfWorks
  )
    return undefined;
  const unique = [...new Set(rawRefs)];
  const resolved: { ref: number; row: SearchSource }[] = [];
  for (const ref of unique) {
    if (!Number.isSafeInteger(ref) || ref < 1 || ref > ctx.sources.length)
      return undefined;
    const row = ctx.sources[ref - 1];
    if (row.kind !== 'OUTPUT' || !row.revision) return undefined;
    resolved.push({ ref, row });
  }
  return resolved;
}

function formatFilters(
  values: Record<string, string | number | boolean | null | undefined>,
): string[] {
  return Object.entries(values)
    .filter(([, v]) => v !== null && v !== undefined && v !== false && v !== '')
    .map(([k, v]) => (v === true ? k : `${k}=${v}`));
}

/**
 * Registers newly retrieved sources under stable global 1-based refs so the
 * model can cite items across multiple tool calls without ID collisions.
 * Only redacted metadata leaves the server; raw database IDs never do.
 */
function mentions(text: string, q: string) {
  const words = (value: string) =>
    value
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const found = new Set(words(text));
  return words(q).every((word) => found.has(word));
}

/**
 * A title and an abstract cannot show a fact that is only inside the paper, so
 * the ranking drops it. Offer the papers whose text has the words instead.
 */
async function unconfirmedPapers(ctx: AgentContext, ranked: RankedPlan) {
  if (
    ctx.restrictToMetadata ||
    ranked.order === 'unsupported' ||
    ranked.hasPdf === false ||
    // Without stated needs, the fact may still be inside a paper.
    (ctx.needs &&
      !ctx.needs.some(
        (need) => need === 'paperContent' || need === 'itemContent',
      ))
  )
    return;
  const phrases = ranked.q
    .split(' · ')
    .map((q) => q.trim())
    .filter((q) => q.length > 1);
  // A paper found by a whole phrase or by several searches comes first.
  const scores = new Map<string, number>();
  const find = async (q: string, weight: number) => {
    const found = await ctx.search.sources(ctx.actor, {
      scope: SearchTab.RESEARCH,
      q,
    });
    ctx.signal.throwIfAborted();
    found
      .filter(({ kind }) => kind === 'OUTPUT')
      .forEach(({ id }, i) =>
        scores.set(id, (scores.get(id) ?? 0) + weight / (i + 1)),
      );
  };
  for (const q of phrases) {
    await find(q, 4);
    const looser = anyWord(q);
    if (looser) await find(looser, 1);
  }
  // The search has no filters. This lookup applies those of the request.
  const rows = (
    await ctx.search.rankedSources(
      ctx.actor,
      [...scores].sort((a, b) => b[1] - a[1]).map(([id]) => id),
      ranked,
    )
  ).slice(0, limits.searchResults);
  ctx.signal.throwIfAborted();
  if (!rows.length) return;
  const plan = { ...ranked, ids: rows.map(({ id }) => id), anchors: [] };
  const items = await registerSources(ctx, [plan], rows);
  const first = items
    .filter(({ pdfAvailable }) => pdfAvailable)
    .slice(0, limits.pdfWorks)
    .map(({ ref }) => ({ ref, row: ctx.sources[ref - 1] }));
  const read =
    first.length && ctx.pdf && ctx.pdfReadCalls < limits.agentPdfReads
      ? await readPassages(ctx, first, phrases.join(' ').slice(0, 200))
      : undefined;
  return {
    items,
    unconfirmed: true,
    ...(read && 'passages' in read && { passages: read.passages }),
    note: 'No title or abstract shows what was asked. The words of a search occur in these papers, most relevant first. Passages of the first ones are included. Use only a paper whose passages show what was asked. If these do not, read the others with readPaperPdf. If none does, say that the passages you read do not report it and cite them.',
  };
}

// Counts of these items ignore their status. This says which ones they cover.
const countedStatus: Partial<Record<AnalyticsPlan['metric'], string>> = {
  opportunities: 'any published, open or not',
  projects: 'any except cancelled or archived',
  records: 'any',
};

const NOTHING_FOUND =
  'Nothing contains these words. If the user named an exact item, say that it is not visible. If the user described it, list groups, projects, opportunities or records without a keyword and choose the item whose meaning fits, in any language. For papers use discoverPapers.';

// Every word first, then any of them.
// Without this, an item that was found looks like one that does not exist.
const NO_ROOM =
  'These matches exist, but this answer has no room for more items. Say that they were not checked. Never say that they were not found or are not confirmed.';

async function lookUp(ctx: AgentContext, parsed: KeywordPlan) {
  let plan = ctx.restrictToMetadata ? metadataPlan(parsed) : parsed;
  let rows = await ctx.search.sources(ctx.actor, plan);
  ctx.signal.throwIfAborted();
  const looser = rows.length ? undefined : anyWord(plan.q);
  if (looser) {
    plan = { ...plan, q: looser };
    rows = await ctx.search.sources(ctx.actor, plan);
    ctx.signal.throwIfAborted();
  }
  const items = await registerSources(ctx, [plan], rows);
  const left = rows.length - items.length;
  // Search also covers PDF text. Without this hint, a paper that uses
  // the name only inside its PDF looks like an unrelated result.
  const hidden = items.filter(
    ({ title, excerpt, authors, pdfAvailable }) =>
      pdfAvailable &&
      !ctx.restrictToMetadata &&
      !looser &&
      !mentions([title, excerpt, authors].join(' '), plan.q),
  );
  return {
    count: rows.length,
    scope: plan.scope,
    items: await withDetails(ctx, items),
    ...(rows.length || articleDois(plan.q).length
      ? {}
      : { note: NOTHING_FOUND }),
    ...(looser && rows.length
      ? {
          partialMatch: true,
          note: 'No item matches every word of q. These items match only some words. Use an item only if it fits what the user described. Otherwise say that nothing matches.',
        }
      : {}),
    ...(hidden.length
      ? {
          matchedInPdf: hidden.map(({ ref }) => ref),
          note: 'The refs in matchedInPdf do not show q in their catalogue entry, so the match is probably inside the PDF. Read it with readPaperPdf before you say that something is missing.',
        }
      : {}),
    ...(left > 0 && { leftOut: left, leftOutNote: NO_ROOM }),
  };
}

const searchScopes = {
  papers: SearchTab.RESEARCH,
  projects: SearchTab.PROJECT,
  groups: SearchTab.GROUP,
  opportunities: SearchTab.OPPORTUNITY,
  records: 'record',
} as const;

// Everything of one kind, if it is little. The model then compares meanings.
async function browse(
  ctx: AgentContext,
  entity: Exclude<keyof typeof searchScopes, 'papers'>,
): Promise<AgentModelSource[] | undefined> {
  const listing = parseListCall(
    { entity, order: 'newest', limit: limits.browseRows + 1, filters: [] },
    [],
  );
  if (!listing) return;
  const plan: AgentSubPlan = {
    scope: 'list',
    q: '',
    listing: { ...listing, offset: 0, seed: randomUUID() },
  };
  const rows = await ctx.search.sources(ctx.actor, plan);
  ctx.signal.throwIfAborted();
  if (!rows.length || rows.length > limits.browseRows) return;
  const items = await registerSources(ctx, [plan], rows);
  if (items.length !== rows.length) return;
  (ctx.lists ??= []).push({
    refs: items.map(({ ref }) => ref),
    complete: true,
    filters: { entity },
  });
  return withDetails(ctx, items);
}

export async function registerSources(
  ctx: AgentContext,
  subPlansToRecord: AgentSubPlan[],
  rows: SearchSource[],
): Promise<AgentModelSource[]> {
  if (subPlansToRecord.length > 0) {
    ctx.attemptedSubPlan = subPlansToRecord.at(-1);
  }
  const canRecordAll =
    subPlansToRecord.length > 0 &&
    ctx.subPlans.length + subPlansToRecord.length <= limits.agentSubPlans;
  const refs = new Set<number>();
  let addedNew = false;
  for (const row of rows) {
    const key = `${row.kind}:${row.id}`;
    const existingRef = ctx.sourceRefs.get(key);
    if (existingRef !== undefined) {
      refs.add(existingRef);
      continue;
    }
    // Never register a new row unless all replayable sub-plans fit.
    if (!canRecordAll || ctx.sources.length >= ctx.room) continue;
    ctx.sources.push(row);
    const ref = ctx.sources.length;
    ctx.sourceRefs.set(key, ref);
    refs.add(ref);
    addedNew = true;
  }
  // Only persist sub-plans that actually contributed a new source so 0-result
  // exploratory calls never pollute replay or trigger false `changed` notices.
  if (canRecordAll && addedNew) {
    ctx.subPlans.push(...subPlansToRecord);
    if (refs.size !== rows.length) ctx.needsMergedReplay = true;
  }
  // A second lookup may return a different projection or revision. Only the
  // first row is fingerprinted and replayed for a given global reference.
  const entries = [...refs].map((ref) => ({ ref, row: ctx.sources[ref - 1] }));
  const outputRows = entries
    .map(({ row }) => row)
    .filter((row) => row.kind === 'OUTPUT');
  const available =
    outputRows.length && ctx.pdf
      ? await ctx.pdf.available(ctx.actor, outputRows)
      : new Set<string>();
  // Earlier results remain in the prompt, even after another lookup.
  for (const row of outputRows)
    if (!ctx.pdfAvailability.has(row.id))
      ctx.pdfAvailability.set(row.id, available.has(row.id));
  const redacted = modelSources(entries.map((entry) => entry.row));
  return entries.map(({ ref, row }, index) => ({
    ...redacted[index],
    ref,
    citation: `[${ref}]`,
    ...(row.kind === 'OUTPUT' ? { pdfAvailable: available.has(row.id) } : {}),
  }));
}

async function registerDetails(
  ctx: AgentContext,
  selected: { ref: number; row: SearchSource }[],
) {
  const items = await readDetails(ctx, selected);
  ctx.signal.throwIfAborted();
  // Older tool results remain in the prompt. A refresh must not replace
  // their dependency with a different projection under the same reference.
  return items.map((item) => {
    ctx.listed?.delete(item.ref);
    const previous = ctx.details.get(item.ref);
    if (previous) return previous;
    ctx.details.set(item.ref, item);
    return item;
  });
}

// What a list item already shows, or what is too long next to many others.
export function listFields(detail: object, full: boolean): object {
  const leftOut: string[] = [];
  const fields: object = Object.fromEntries(
    Object.entries(detail).flatMap(([key, value]: [string, unknown]) => {
      if (['ref', 'citation', 'title', 'name', 'pdfAvailable'].includes(key))
        return [];
      if (full) return [[key, value]];
      if (typeof value === 'string' && value.length > limits.listExcerptChars) {
        leftOut.push(key);
        return [];
      }
      return [
        [
          key,
          Array.isArray(value)
            ? value.map((item: unknown) =>
                item && typeof item === 'object'
                  ? { ...item, description: undefined }
                  : item,
              )
            : value,
        ],
      ];
    }),
  );
  return leftOut.length ? { ...fields, leftOut } : fields;
}

/**
 * Adds the catalogue fields of each item, such as the journal, the status or
 * the size of a lab. Without them the model reports these facts as missing.
 */
async function withDetails(ctx: AgentContext, items: AgentModelSource[]) {
  const full = items.length <= limits.pdfWorks;
  const shown = new Map<number, object>();
  for (const kind of new Set(items.map((item) => item.kind))) {
    const selected = items.flatMap(({ ref, kind: own }) =>
      own === kind ? [{ ref, row: ctx.sources[ref - 1] }] : [],
    );
    // Records are read one by one.
    if (kind === 'RESEARCH_RECORD' && selected.length > limits.browseRows)
      continue;
    try {
      const details = await readDetails(ctx, selected);
      ctx.signal.throwIfAborted();
      for (const item of details) {
        if (!ctx.details.has(item.ref)) {
          ctx.details.set(item.ref, item);
          (ctx.listed ??= new Set()).add(item.ref);
        }
        shown.set(item.ref, listFields(ctx.details.get(item.ref)!, full));
      }
    } catch (error) {
      // The items themselves are still useful.
      rethrowFatal(ctx, error);
    }
  }
  return items.map((item) => {
    const details = shown.get(item.ref);
    return details ? { ...item, details } : item;
  });
}

// Reads the passages that fit the query and records them as evidence.
async function readPassages(
  ctx: AgentContext,
  selected: { ref: number; row: SearchSource }[],
  query: string,
) {
  const { pdf } = ctx;
  if (!pdf) return { error: 'pdf_unavailable' };
  ctx.pdfReadCalls += 1;
  const stepId = ctx.steps.start('reading', {
    scope: 'pdf',
    queries: [query],
  });
  try {
    const available = await pdf.available(
      ctx.actor,
      selected.map((s) => s.row),
    );
    ctx.signal.throwIfAborted();
    const readable = selected.filter((s) => available.has(s.row.id));
    const unavailableRefs = selected
      .filter((s) => !available.has(s.row.id))
      .map((s) => s.ref);
    if (!readable.length) {
      ctx.steps.finish(
        stepId,
        { note: 'no_accessible_pdf', resultCount: 0 },
        'skipped',
      );
      return {
        count: 0,
        unavailableRefs,
        passages: [],
      };
    }
    const readableWorks = readable.map((s) => s.row);
    const readResult =
      typeof pdf.readPassages === 'function'
        ? await pdf.readPassages(ctx.actor, readableWorks, query, ctx.signal)
        : await pdf.passages(ctx.actor, readableWorks, query).then((rows) => ({
            rows,
            hashes: rows.map(passageHash),
            mode: 'lexical' as const,
          }));
    ctx.signal.throwIfAborted();
    const refById = new Map(readable.map((s) => [s.row.id, s.ref]));
    const acceptedRows: PdfPassage[] = [];
    for (let i = 0; i < readResult.rows.length; i += 1) {
      const passage = readResult.rows[i];
      const hash = readResult.hashes[i] ?? passageHash(passage);
      const paperRef = refById.get(passage.id);
      if (
        paperRef === undefined ||
        ctx.sources[paperRef - 1].revision !== passage.revision
      )
        continue;
      if (!ctx.pdfPassages.has(hash)) {
        if (ctx.pdfPassages.size >= limits.agentPdfPassages) continue;
        ctx.pdfPassages.set(hash, { ref: paperRef, passage, hash });
      }
      acceptedRows.push(passage);
    }
    const formatted = passagesForModel(acceptedRows).map((item, i) => ({
      ref: refById.get(acceptedRows[i].id)!,
      citation: `[${refById.get(acceptedRows[i].id)!}]`,
      page: item.page,
      title: item.title,
      ocr: item.ocr,
      partial: item.partial,
      text: item.text,
    }));
    ctx.steps.finish(stepId, {
      semantic: readResult.mode === 'hybrid' || undefined,
      resultCount: formatted.length,
    });
    return {
      count: formatted.length,
      mode: readResult.mode,
      unavailableRefs,
      passages: formatted,
    };
  } catch (error) {
    rethrowFatal(ctx, error);
    ctx.steps.fail(stepId, 'pdf_read_failed');
    return { error: 'pdf_read_failed' };
  }
}

// Retrieve literal titles in parallel but commit references in request order.
// Leave ambiguous or incomplete matches to the normal tool loop. Registering
// a filtered subset would make its snapshot disagree with permission replay.
export async function namedPapers(
  ctx: AgentContext,
  titles: readonly string[],
) {
  if (!titles.length || titles.length > limits.pdfWorks) return;
  const plans: KeywordPlan[] = [];
  for (const q of titles) {
    const plan = parsePlan(JSON.stringify({ scope: 'research', q }));
    if (!plan || !ctx.question.toLowerCase().includes(plan.q.toLowerCase()))
      return;
    plans.push(ctx.restrictToMetadata ? metadataPlan(plan) : plan);
  }
  const step = ctx.steps.start('searching', {
    scope: 'research',
    queries: plans.map((p) => p.q),
  });
  const rows: SearchSource[] = [];
  try {
    for (let i = 0; i < plans.length; i += limits.searchConcurrency) {
      ctx.signal.throwIfAborted();
      const batch = plans.slice(i, i + limits.searchConcurrency);
      const results = await Promise.all(
        batch.map((p) => ctx.search.sources(ctx.actor, p)),
      );
      ctx.signal.throwIfAborted();
      for (const [idx, hits] of results.entries()) {
        if (
          hits.length !== 1 ||
          hits[0].kind !== 'OUTPUT' ||
          !hits[0].title.toLowerCase().includes(batch[idx].q.toLowerCase()) ||
          rows.some((row) => row.id === hits[0].id)
        ) {
          ctx.steps.finish(step, { resultCount: 0 });
          return;
        }
        rows.push(hits[0]);
      }
    }
  } catch (error) {
    rethrowFatal(ctx, error);
    ctx.steps.fail(step, 'lookup_failed');
    return;
  }
  const items = await registerSources(ctx, plans, rows);
  ctx.signal.throwIfAborted();
  ctx.steps.finish(step, { resultCount: items.length });
  return { count: items.length, items };
}

// A lab names its members. Their own subjects are in the profiles that this
// user can see.
async function labProfiles(ctx: AgentContext, labs: { row: SearchSource }[]) {
  const people: { lab: string; profiles: AgentModelSource[]; more: boolean }[] =
    [];
  try {
    for (const { row } of labs) {
      const plan = parsePlan(JSON.stringify({ scope: 'people', q: row.title }));
      if (!plan) continue;
      const rows = await ctx.search.sources(
        ctx.actor,
        ctx.restrictToMetadata ? metadataPlan(plan) : plan,
      );
      ctx.signal.throwIfAborted();
      const found = rows.filter(
        ({ kind }) => kind === 'RESEARCHER' || kind === 'PROFILE',
      );
      const profiles = found.length
        ? await registerSources(
            ctx,
            [ctx.restrictToMetadata ? metadataPlan(plan) : plan],
            found,
          )
        : [];
      people.push({
        lab: redactSensitiveText(row.title),
        profiles,
        more:
          rows.length >= limits.searchResults || profiles.length < rows.length,
      });
    }
  } catch (error) {
    rethrowFatal(ctx, error);
  }
  return {
    people,
    note: 'activeMemberCount covers every member and members names them. If there are fewer names than members, say that the list is not complete. people holds the visible profiles that name the lab, with the subject of each person. A member can be missing in people. If more is true, there can be others: use searchResearchOS with scope people and only the lab name.',
  };
}

function rethrowFatal(ctx: AgentContext, error: unknown): void {
  ctx.signal.throwIfAborted();
  if (error instanceof GatewayFailure) {
    ctx.fatalError = error;
    throw error;
  }
}

/**
 * Composable, permission-enforced tool suite for multi-step ResearchOS
 * investigation. Every tool validates its parameters, redacts outputs, and
 * emits privacy-safe structured step events.
 */
export function createAgentTools(ctx: AgentContext): ToolSet {
  return {
    discoverPapers: tool({
      description: discoveryInstructions(),
      strict: true,
      inputSchema: jsonSchema<Record<string, unknown>>(planSchema),
      execute: async (input) => {
        ctx.signal.throwIfAborted();
        if (!ctx.discovery || !ctx.model.language) {
          return { error: 'discovery_unavailable' };
        }
        const stepId = ctx.steps.start('discovering', { scope: 'papers' });
        try {
          const gateway = researchGateway(
            ctx.model.language,
            3,
            async () => {
              ctx.signal.throwIfAborted();
            },
            ctx.onUsage,
          );
          const ranked = await ctx.discovery.ranked(
            ctx.actor,
            ctx.question,
            gateway,
            ctx.signal,
            {
              routed: input,
              history: ctx.history,
              metadataOnly: ctx.restrictToMetadata,
            },
          );
          ctx.signal.throwIfAborted();
          if (ranked.plan.order === 'unsupported') ctx.unsupported = true;
          const items = await registerSources(ctx, [ranked.plan], ranked.rows);
          const semantic = ranked.plan.steps.some((line) =>
            /semantic|ngữ nghĩa/i.test(line),
          );
          ctx.steps.finish(stepId, {
            queries: ranked.plan.q
              ? ranked.plan.q
                  .split(' · ')
                  .map((q) => q.trim())
                  .filter(Boolean)
              : undefined,
            filters: formatFilters({
              order: ranked.plan.order,
              fromYear: ranked.plan.fromYear,
              toYear: ranked.plan.toYear,
              hasPdf: ranked.plan.hasPdf,
            }),
            semantic: semantic || undefined,
            resultCount: ranked.rows.length,
          });
          const leads = ranked.rows.length
            ? undefined
            : await unconfirmedPapers(ctx, ranked.plan);
          return {
            count: ranked.rows.length,
            order: ranked.plan.order,
            items,
            ...leads,
          };
        } catch (error) {
          rethrowFatal(ctx, error);
          ctx.steps.fail(stepId, 'invalid_parameters');
          return { error: 'invalid_parameters' };
        }
      },
    }),

    searchResearchOS: tool({
      description:
        'Look up exact titles, identifiers, people, groups, projects, opportunities, or research records. Every word of q must match, so use only the one or two most distinctive words. If nothing matches, retry with a single word or its translation. For thematic paper searches prefer discoverPapers.',
      strict: true,
      inputSchema: searchInputSchema,
      execute: async (input) => {
        ctx.signal.throwIfAborted();
        const parsed = parsePlan(JSON.stringify(input));
        if (!parsed) return { error: 'invalid_parameters' };
        const stepId = ctx.steps.start('searching', {
          scope: parsed.scope,
          queries: [parsed.q],
        });
        try {
          const found = await lookUp(ctx, parsed);
          ctx.steps.finish(stepId, { resultCount: found.count });
          return found;
        } catch (error) {
          rethrowFatal(ctx, error);
          ctx.steps.fail(stepId, 'lookup_failed');
          return { error: 'lookup_failed' };
        }
      },
    }),

    listResearchOS: tool({
      description: [
        'Browse papers (published articles), projects (member workspaces), groups (active labs), opportunities (open/closed calls for researchers and collaborators), or records (Research Records). Default newest. Omitted quantity MUST be 0. No filters = [].',
        'keyword matches one exact phrase in the title, description, author, lab, journal or topic, or a part of a DOI such as “.2024”. It may be a translation or a name from an earlier result.',
        `Papers only: hasPdf=true/false for accessible indexed PDFs. Projects only: status=${listStatuses.join('|')}. Opportunities only: status=${opportunityListStatuses.join('|')}.`,
      ].join(' '),
      strict: true,
      inputSchema: jsonSchema<Record<string, unknown>>(listSchema),
      execute: async (input) => {
        ctx.signal.throwIfAborted();
        const parsed = parseListCall(input, ctx.history);
        if (!parsed) return { error: 'invalid_parameters' };
        const subPlan: AgentSubPlan = {
          scope: 'list',
          q: '',
          listing: { ...parsed, offset: 0, seed: randomUUID() },
        };
        const stepId = ctx.steps.start('listing', {
          scope: parsed.entity,
          queries: parsed.keyword ? [parsed.keyword] : undefined,
          filters: formatFilters({
            order: parsed.order,
            fromYear: parsed.fromYear,
            toYear: parsed.toYear,
            hasPdf: parsed.hasPdf,
            status: parsed.status,
          }),
        });
        try {
          const rows = await ctx.search.sources(ctx.actor, subPlan);
          ctx.signal.throwIfAborted();
          const items = await withDetails(
            ctx,
            await registerSources(ctx, [subPlan], rows),
          );
          const hasMore = rows.length >= parsed.limit;
          const { entity, order, fromYear, toYear, hasPdf, status, keyword } =
            parsed;
          (ctx.lists ??= []).push({
            refs: items.map(({ ref }) => ref),
            complete: !hasMore && items.length === rows.length,
            skipped: items.length !== rows.length,
            filters: {
              entity,
              order,
              fromYear,
              toYear,
              hasPdf,
              status,
              keyword,
            },
          });
          ctx.steps.finish(stepId, { resultCount: rows.length });
          // The words of the phrase may stand apart in the text. The search has
          // no filters, so it cannot replace a list that uses them.
          if (
            !rows.length &&
            keyword &&
            !articleDois(keyword).length &&
            [fromYear, toYear, hasPdf, status].every((value) => value === null)
          ) {
            // One shared word says little about the meaning. A short list is
            // better shown whole.
            const whole =
              entity === 'papers' ? undefined : await browse(ctx, entity);
            if (whole) {
              // A person can work on a subject that no lab names.
              const people =
                entity === 'groups'
                  ? await lookUp(ctx, { scope: SearchTab.PEOPLE, q: keyword })
                  : undefined;
              return {
                entity,
                count: 0,
                hasMore: false,
                items: whole,
                ...(people?.items.length && {
                  people: people.items,
                  peopleNote:
                    'partialMatch' in people
                      ? 'The profiles of these people have only some of the words. Check that their subject fits.'
                      : 'These people have the keyword in their own profile, which also names their lab.',
                }),
                note: `Nothing has the keyword. These are all ${entity} that the user can see. Compare their meaning with the question, in any language. If none fits, say so for all of them and do not present one as a match.`,
              };
            }
            const found = await lookUp(ctx, {
              scope: searchScopes[entity],
              q: keyword,
            });
            if (found.items.length)
              return {
                entity,
                hasMore: false,
                ...found,
                count: 0,
                note:
                  'No item has the keyword as an exact phrase. These come from a search for its words. ' +
                  (found.note ?? 'Check that an item fits.'),
              };
          }
          // “Not open” covers more than one status, so show the rest as well.
          const every =
            status &&
            !keyword &&
            entity !== 'papers' &&
            fromYear === null &&
            toYear === null &&
            // A cut list would leave items of the same status for the rest.
            !hasMore &&
            items.length === rows.length
              ? await browse(ctx, entity)
              : undefined;
          const others = every?.filter(
            ({ ref }) => !items.some((item) => item.ref === ref),
          );
          return {
            entity,
            count: rows.length,
            hasMore,
            items,
            ...(!rows.length && keyword ? { note: NOTHING_FOUND } : {}),
            ...(status &&
              entity !== 'papers' && {
                statusNote: `Only items with status ${status}. A question about all that are open, not open, finished or running can cover several of these: ${(entity ===
                'projects'
                  ? listStatuses
                  : opportunityListStatuses
                ).join(
                  ', ',
                )}. ${every ? 'otherItems has all with another status.' : 'For those, list without a status filter.'}`,
                ...(others?.length && { otherItems: others }),
              }),
            // The turn keeps a limited number of items.
            ...((hasMore || items.length < rows.length) && {
              note: `Only the first ${items.length} items. More may match. For a count or a statement about all of them, ${
                parsed.limit < limits.agentSources
                  ? `call again with limit ${limits.agentSources}`
                  : 'use analyzeResearchOS or narrow the filters'
              }.`,
            }),
          };
        } catch (error) {
          rethrowFatal(ctx, error);
          ctx.steps.fail(stepId, 'list_failed');
          return { error: 'list_failed' };
        }
      },
    }),

    analyzeResearchOS: tool({
      description: [
        'Count distinct visible items and rank groups by count. Totals: groupBy none. Only requested filters as strings, otherwise [].',
        'papers=published articles, outputs=released works. Both allow year/type/group/author, authorName, groupName, keyword, and inclusive publication years.',
        'projects allow group or researcher. Projects and opportunities cannot be counted by status, only listed. keyword matches one phrase in a title, description, topic, author, lab, journal or publisher. One value per filter. For either of several values, list the items of each value and count each item once.',
      ].join(' '),
      strict: true,
      inputSchema: jsonSchema<Record<string, unknown>>(analyticsSchema),
      execute: async (input) => {
        ctx.signal.throwIfAborted();
        const plan = parseAnalyticsCall(input, ctx.history, {
          authorName: ctx.sources.flatMap((s) =>
            s.kind === 'RESEARCHER' || s.kind === 'PROFILE'
              ? [s.title]
              : (s.authors?.split(',') ?? []),
          ),
          groupName: ctx.sources.flatMap((s) =>
            s.kind === 'GROUP' ? [s.title] : (s.outputGroup ?? []),
          ),
        });
        if (!plan) return { error: 'invalid_parameters' };
        if (ctx.analyticsCalls >= limits.agentSteps)
          return { error: 'analytics_limit_reached' };
        ctx.analyticsCalls += 1;
        const stepId = ctx.steps.start('analyzing', {
          metric: plan.metric,
          groupBy: plan.groupBy,
          filters: formatFilters({
            keyword: plan.keyword,
            fromYear: plan.fromYear,
            toYear: plan.toYear,
            groupName: plan.groupName,
            authorName: plan.authorName,
            activeProject: plan.activeProject,
            minimum: plan.minimum > 1 ? plan.minimum : undefined,
          }),
        });
        try {
          const result = await ctx.analytics.run(ctx.actor, plan);
          const unknown = await unknownName(
            ctx.analytics,
            ctx.actor,
            plan,
            result.total,
          );
          ctx.signal.throwIfAborted();
          ctx.analyticsChecks.push({ plan, digest: analyticsDigest(result) });
          // Totals have separate provenance from each example paper. They
          // stay in this turn only. Replay already checks the analytics digest.
          const sampleTitles = result.sources
            .slice(0, limits.analyticsSamples)
            .map((source) =>
              redactSensitiveText(source.title.slice(0, limits.titleChars)),
            );
          (ctx.sampleTitles ??= []).push(...sampleTitles);
          const totals = (ctx.catalogueTotals ??= []);
          const scope = {
            unit: plan.metric,
            keyword: plan.keyword?.toLowerCase(),
            fromYear: plan.fromYear ?? undefined,
            toYear: plan.toYear ?? undefined,
            author: plan.authorName ?? undefined,
            group: plan.groupName ?? undefined,
            activeProject: plan.activeProject || undefined,
            status: countedStatus[plan.metric],
          };
          // Zero says nothing about an unknown name.
          if (!unknown)
            totals.push({
              ...scope,
              value: result.total,
              year:
                plan.fromYear && plan.fromYear === plan.toYear
                  ? String(plan.fromYear)
                  : undefined,
            });
          if (plan.groupBy !== 'none') {
            totals.push({
              ...scope,
              unit: `distinct ${plan.groupBy} values`,
              value: result.groupCount,
              // Shows that a name is not among them.
              ...(result.rows.length === result.groupCount && {
                all: result.rows
                  .map(({ label }) => redactSensitiveText(label))
                  .join('; '),
              }),
            });
            if (result.ungrouped)
              for (const [covered, value] of [
                ['none', result.ungrouped],
                ['any', result.total - result.ungrouped],
              ] as const)
                totals.push({
                  ...scope,
                  [plan.groupBy]: `${covered} that this user can see`,
                  value,
                });
            for (const row of result.rows)
              totals.push({
                ...scope,
                [plan.groupBy]: redactSensitiveText(row.label),
                value: row.count,
              });
          }
          ctx.steps.finish(stepId, { resultCount: result.total });
          return {
            metric: plan.metric,
            groupBy: plan.groupBy,
            total: result.total,
            ...(result.ungrouped && {
              ungrouped: result.ungrouped,
              ungroupedMeans: `part of the total, but without any ${plan.groupBy} that this user can see, so in none of the rows. Say so if the answer gives the total next to the rows.`,
            }),
            groupCount: result.groupCount,
            ...(plan.groupBy !== 'none' && {
              groupCountMeans: `number of distinct ${plan.groupBy}s, including any not listed in rows`,
            }),
            rows: result.rows.map(({ label, count }) => ({
              label: redactSensitiveText(label),
              count,
            })),
            sampleTitles,
            ...(countedStatus[plan.metric] && {
              status: `${countedStatus[plan.metric]}. This does not say how many have one certain status.${
                plan.metric === 'records'
                  ? ''
                  : ' For that, use listResearchOS with a status filter and count its items.'
              }`,
            }),
            ...(unknown
              ? {
                  note: 'No visible lab or researcher of this name has any match, even without the other filters. Do not report zero before checking the name. It may be a journal, a publisher, a topic or an author without a profile, so try it as a keyword, also with listResearchOS.',
                }
              : {}),
          };
        } catch (error) {
          rethrowFatal(ctx, error);
          ctx.steps.fail(stepId, 'analytics_failed');
          return { error: 'analytics_failed' };
        }
      },
    }),

    calculate: tool({
      description:
        'Do arithmetic with numbers that you have already read in sources, in catalogue totals or in the messages of the user. The answer may only state computed numbers that this tool returned. Read the sources first, in an earlier step.',
      strict: true,
      inputSchema: calculateInputSchema,
      execute: ({ items }) => {
        ctx.signal.throwIfAborted();
        const evidence = agentEvidence(ctx);
        const sources = new Map(
          evidence.sources.map(({ ref }) => [ref, sourceFields(evidence, ref)]),
        );
        const done = (ctx.calculations ??= []);
        return {
          items: items.slice(0, limits.calculations).map((item) => {
            // The origin of its numbers is already known.
            const same = done.find((other) => sameCalculation(other, item));
            if (same)
              return {
                calculation: same.text,
                citeAll: [...new Set(same.basis.flat())],
              };
            const result = calculate(item, {
              sources,
              totals: (ctx.catalogueTotals ?? []).map(
                ({ value, ...scope }) => ({
                  value,
                  scope: JSON.stringify(scope),
                }),
              ),
              userText: userMessages(ctx)
                .join('\n\n')
                .slice(-limits.historyChars),
              earlier: done,
            });
            if ('error' in result)
              return { expression: item.expression, ...result };
            done.push(result);
            return {
              calculation: result.text,
              citeAll: [...new Set(result.basis.flat())],
            };
          }),
        };
      },
    }),

    reuseSources: tool({
      description:
        'Recheck and reuse the most recent search results from earlier in this conversation.',
      strict: true,
      inputSchema: emptyInputSchema,
      execute: async () => {
        ctx.signal.throwIfAborted();
        if (!ctx.previous) {
          ctx.reuseFailure = 'noPrevious';
          return {
            error: 'no_previous_sources',
            note: 'No earlier message of this conversation showed any result. If the question names or describes something, or asks about what is listed here, look it up in ResearchOS now. Ask which item is meant only if there is nothing to look up.',
          };
        }
        const stepId = ctx.steps.start('searching', { note: 'reuse_sources' });
        try {
          const plan = ctx.restrictToMetadata
            ? metadataPlan(ctx.previous.plan)
            : ctx.previous.plan;
          const rows = await ctx.search.sources(ctx.actor, plan);
          ctx.signal.throwIfAborted();
          if (fingerprint(rows) !== ctx.previous.digest) {
            ctx.reuseFailure = 'changed';
            ctx.steps.finish(stepId, {
              note: 'sources_changed',
              resultCount: 0,
            });
            return { changed: true, items: [] };
          }
          const priorPlans = plan.scope === 'agent' ? plan.subPlans : [plan];
          const earlier =
            plan.scope === 'agent'
              ? (plan.room ?? limits.earlierSources)
              : undefined;
          // A full older answer may have left out rows that would fit today.
          if (earlier !== undefined && rows.length >= earlier)
            ctx.room = Math.max(
              ctx.sources.length,
              Math.min(ctx.room, earlier),
            );
          const items = await registerSources(ctx, priorPlans, rows);
          ctx.steps.finish(stepId, { resultCount: rows.length });
          const cited = ctx.previous.cited ?? [];
          return {
            changed: false,
            count: rows.length,
            ...(ctx.needs?.some((need) => need.startsWith('paper')) &&
            !items.some(({ kind }) => kind === 'OUTPUT')
              ? {
                  note: 'The question asks about a paper and none of these items is one. Look the paper up.',
                }
              : {}),
            items: items.map((item) => ({
              ...item,
              ...(rows.some(
                (row, i) =>
                  cited.includes(i + 1) &&
                  row.kind === item.kind &&
                  ctx.sourceRefs.get(`${row.kind}:${row.id}`) === item.ref,
              ) && { citedInLastAnswer: true }),
            })),
          };
        } catch (error) {
          rethrowFatal(ctx, error);
          ctx.steps.fail(stepId, 'reuse_failed');
          return { error: 'reuse_failed' };
        }
      },
    }),

    getPaperDetails: tool({
      description:
        'Inspect full released metadata for 1–3 retrieved OUTPUT papers by their 1-based ref: untruncated abstract, venue, publisher, DOI, authors, topics, group, project, and whether an accessible indexed PDF is available (with page count).',
      strict: true,
      inputSchema: detailsInputSchema,
      execute: async (input) => {
        ctx.signal.throwIfAborted();
        const selected = resolveOutputRefs(ctx, input.refs);
        if (!selected) return { error: 'invalid_refs' };
        const stepId = ctx.steps.start('reading', { scope: 'metadata' });
        try {
          const items = await registerDetails(ctx, selected);
          ctx.steps.finish(stepId, { resultCount: items.length });
          return { count: items.length, items };
        } catch (error) {
          rethrowFatal(ctx, error);
          ctx.steps.fail(stepId, 'details_failed');
          return { error: 'details_failed' };
        }
      },
    }),

    readPaperPdf: tool({
      description:
        'Read relevant passages from accessible indexed PDFs for 1–3 retrieved OUTPUT papers by ref. Use focused technical search terms (include English keywords for English PDFs). Make multiple targeted calls for distinct aspects (e.g., method vs experimental results).',
      strict: true,
      inputSchema: readPdfInputSchema,
      execute: async (input) => {
        ctx.signal.throwIfAborted();
        if (ctx.restrictToMetadata) return { error: 'metadata_only' };
        if (!ctx.pdf) return { error: 'pdf_unavailable' };
        if (ctx.pdfReadCalls >= limits.agentPdfReads)
          return { error: 'pdf_read_limit_reached' };
        const selected = resolveOutputRefs(ctx, input.refs);
        const query = typeof input.query === 'string' ? input.query.trim() : '';
        if (!selected || query.length < 2 || query.length > 200)
          return { error: 'invalid_parameters' };
        return readPassages(ctx, selected, query);
      },
    }),

    getGroupDetails: tool({
      description:
        'Inspect 1–3 retrieved GROUP labs by their 1-based ref: code, description, research directions, active members by name and their count, visible published opportunities (recruiting roles/tags/deadlines), and visible projects.',
      strict: true,
      inputSchema: groupRefsSchema,
      execute: async (input) => {
        ctx.signal.throwIfAborted();
        const selected = resolveKindRefs(ctx, input.refs, 'GROUP');
        if (!selected) return { error: 'invalid_refs' };
        const stepId = ctx.steps.start('reading', { scope: 'metadata' });
        try {
          const items = await registerDetails(ctx, selected);
          ctx.steps.finish(stepId, { resultCount: items.length });
          return {
            count: items.length,
            items,
            ...(await labProfiles(ctx, selected)),
          };
        } catch (error) {
          rethrowFatal(ctx, error);
          ctx.steps.fail(stepId, 'group_details_failed');
          return { error: 'group_details_failed' };
        }
      },
    }),

    getProjectDetails: tool({
      description:
        'Inspect 1–3 retrieved PROJECT items by their 1-based ref: current status (for example IN_PROGRESS or COMPLETED), responsible lab and description.',
      strict: true,
      inputSchema: projectRefsSchema,
      execute: async (input) => {
        ctx.signal.throwIfAborted();
        const selected = resolveKindRefs(ctx, input.refs, 'PROJECT');
        if (!selected) return { error: 'invalid_refs' };
        const stepId = ctx.steps.start('reading', { scope: 'metadata' });
        try {
          const items = await registerDetails(ctx, selected);
          ctx.steps.finish(stepId, { resultCount: items.length });
          return { count: items.length, items };
        } catch (error) {
          rethrowFatal(ctx, error);
          ctx.steps.fail(stepId, 'project_details_failed');
          return { error: 'project_details_failed' };
        }
      },
    }),

    getRecordDetails: tool({
      description:
        'Inspect 1–3 retrieved RESEARCH_RECORD items by their 1-based ref: problem statement, research questions, claim, methodology (including datasets/protocols), evidence, finding, status, and visibility.',
      strict: true,
      inputSchema: recordRefsSchema,
      execute: async (input) => {
        ctx.signal.throwIfAborted();
        const selected = resolveKindRefs(ctx, input.refs, 'RESEARCH_RECORD');
        if (!selected) return { error: 'invalid_refs' };
        const stepId = ctx.steps.start('reading', { scope: 'metadata' });
        try {
          const items = await registerDetails(ctx, selected);
          ctx.steps.finish(stepId, { resultCount: items.length });
          return { count: items.length, items };
        } catch (error) {
          rethrowFatal(ctx, error);
          ctx.steps.fail(stepId, 'record_details_failed');
          return { error: 'record_details_failed' };
        }
      },
    }),

    proposeRecordDraft: tool({
      description:
        'Prepare a structured DRAFT Research Record proposal card for the user to review, edit, and explicitly confirm before saving. Never writes to the database.',
      strict: true,
      inputSchema: recordDraftInputSchema,
      execute: async (input) => {
        ctx.signal.throwIfAborted();
        const clean = (value: string, max: number, keepLines = false) =>
          redactSensitiveText(value)
            .replace(/https?:\/\/\S+/gi, '[redacted]')
            .replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^>]*)?>/g, '')
            .replace(keepLines ? /[^\S\n]+/g : /\s+/g, ' ')
            .trim()
            .slice(0, max);
        const raw: Record<string, unknown> = {
          title: clean(input.title, 500),
        };
        for (const key of [
          'problemStatement',
          'claim',
          'methodology',
          'evidence',
          'finding',
        ] as const) {
          const text = clean(input[key], 4000);
          if (text) raw[key] = text;
        }
        const questions = input.researchQuestions
          .map((q) => clean(q, 500))
          .filter(Boolean)
          .slice(0, 10);
        if (questions.length) raw.researchQuestions = questions;
        const parsed = parseRecordDraft(raw);
        if (!parsed) return { error: 'invalid_draft' };
        // Users may supply their own findings, only as complete sentences.
        const notes = userMessages(ctx).map((text) =>
          clean(
            text.replace(/^\s*\/search\s+/i, ''),
            limits.historyChars,
            true,
          ),
        );
        const omitted = new Set<DraftResult>();
        const shortened = new Set<DraftResult>();
        const reworded: DraftResult[] = [];
        const restated = new Set<string>();
        const ownResults = new Map<DraftResult, ClaimToCheck>();
        const uncitedText = new Map<DraftResult, string>();
        // An earlier proposal is no evidence for this one.
        const evidence = { ...agentEvidence(ctx), draft: undefined };
        const read = [
          ...new Set([
            ...(evidence.pdfPassages ?? []).map(({ ref }) => ref),
            ...[...evidence.details.keys()].filter(
              (ref) => !ctx.listed?.has(ref),
            ),
          ]),
        ];
        // Say what is wrong once. After that leave the field out, because the
        // rest of the draft is still useful.
        const mismatch = (field: string, reason: string) => {
          ctx.draftMismatch = true;
          return {
            error: 'invalid_draft_citations',
            field,
            reason,
            note: 'Match every title, value and page to the cited global reference from this turn. Put the reference at the end of each sentence.',
          };
        };
        const fromUser = (text: string) => quotesNotes(notes, text);
        const checks: { key: DraftResult; claim: ClaimToCheck }[] = [];
        const noteText = notes.join('\n\n').slice(-limits.historyChars);
        // The user's own words stay if the notes present them as observed.
        const copied: { key: DraftResult; text: string }[] = [];
        for (const key of draftResults) {
          const written = parsed[key];
          if (!written) continue;
          const value =
            !/\[\d+\]/.test(written) && !fromUser(written)
              ? (noteExcerpt(notes, written) ?? written)
              : written;
          if (fromUser(value)) {
            parsed[key] = value;
            copied.push({ key, text: value });
            continue;
          }
          if (!ctx.sources.length || !fullyCited(value)) {
            // It may restate the user's own result or report a work that was
            // read. Check both, and name the work only for the second.
            if (!/\[\d+\]/.test(value) && numbersIn(notes.join('\n'), value))
              ownResults.set(key, {
                // A plan or a target is not a result.
                text: 'The user reports this as already observed: ' + value,
                evidence: [
                  {
                    work: 0,
                    title: 'Notes written by the user, oldest first',
                    quote: noteText,
                  },
                ],
              });
            const cited = withReferences(value, read);
            if (cited && !citationIssue(cited, evidence)) {
              parsed[key] = cited;
              for (const claim of claimsToVerify(cited, evidence, true))
                checks.push({ key, claim });
            } else omitted.add(key);
            uncitedText.set(key, value);
            reworded.push(key);
            continue;
          }
          const issue = citationIssue(value, evidence);
          if (issue?.startsWith('unsupported_')) omitted.add(key);
          else if (issue) {
            if (!ctx.draftMismatch) return mismatch(key, issue);
            omitted.add(key);
          } else
            for (const claim of claimsToVerify(value, evidence, true))
              checks.push({ key, claim });
        }
        // A wrong total must not come back in another field. It takes two
        // figures and a result to be wrong, and a cited one is not the user's.
        const others =
          (noteText.match(/\p{N}+/gu)?.length ?? 0) < 3
            ? []
            : [
                { field: 'title', text: parsed.title },
                { field: 'problemStatement', text: parsed.problemStatement },
                { field: 'methodology', text: parsed.methodology },
                ...(parsed.researchQuestions ?? []).map((text) => ({
                  field: 'researchQuestions',
                  text,
                })),
              ].flatMap(({ field, text }) =>
                text && /\p{N}/u.test(text) && !/\[\d+\]/.test(text)
                  ? [{ field, text }]
                  : [],
              );
        const conflicting = new Set<string>();
        if (
          checks.length ||
          ownResults.size ||
          copied.length ||
          others.length
        ) {
          if (ctx.recheck && !(await ctx.recheck()))
            return { error: 'evidence_changed' };
          // If a check fails, so do the fields that depend on it.
          const failed = () => {
            ctx.signal.throwIfAborted();
            return undefined;
          };
          // One after the other, so that one reader does not take two slots.
          const rejected = await unsupportedClaims(
            ctx.model,
            [...checks.map(({ claim }) => claim), ...ownResults.values()],
            ctx.signal,
            ctx.question,
            ctx.onUsage,
          ).catch(failed);
          const stated = [
            ...copied.map(({ key, text }) => ({ field: key, text })),
            // The notes contain a wrong total, so the verifier accepts it.
            ...[...ownResults.keys()].map((key) => ({
              field: key,
              text: uncitedText.get(key) ?? '',
            })),
            ...others,
          ];
          const kinds = await presentedAs(
            ctx.model,
            stated.map(({ text }) => text),
            noteText,
            ctx.signal,
            ctx.onUsage,
          ).catch(failed);
          const inconsistent = stated.filter(
            (_, i) => kinds?.[i] === 'inconsistent',
          );
          // A draft needs a title, so that one is never just left out.
          if (
            inconsistent.some(({ field }) => field === 'title') ||
            (inconsistent.length && !ctx.draftInconsistent)
          ) {
            ctx.draftInconsistent = true;
            return {
              error: 'inconsistent_notes',
              fields: [...new Set(inconsistent.map(({ field }) => field))],
              note: 'These fields state a figure that does not follow from the other figures in the notes. Propose the same draft again. Leave only that figure out and keep every other word of the user. Use a title without figures. Put the difference in userNote, with the result of calculate.',
            };
          }
          for (const { text } of inconsistent) conflicting.add(text);
          for (const key of new Set(checks.map((check) => check.key))) {
            const claims = checks
              .filter((check) => check.key === key)
              .map(({ claim }) => claim);
            if (rejected && !claims.some((claim) => rejected.includes(claim)))
              continue;
            // Not if the app added the references. That was only a guess.
            const rest =
              rejected && !reworded.includes(key)
                ? supportedStart(parsed[key] ?? '', evidence, claims, rejected)
                : undefined;
            if (rest) {
              parsed[key] = rest;
              shortened.add(key);
            } else omitted.add(key);
          }
          for (const [i, { key }] of copied.entries()) {
            const kind = kinds?.[i];
            if (kind !== 'observed' && kind !== 'unclear') omitted.add(key);
          }
          for (const [key, claim] of ownResults) {
            const value = uncitedText.get(key);
            if (!value || !rejected || rejected.includes(claim)) continue;
            if (!kinds || conflicting.has(value)) continue;
            parsed[key] = value;
            restated.add(value);
            omitted.delete(key);
          }
        }
        for (const key of omitted) delete parsed[key];
        // The other fields may use a source that was read without its number.
        // Add it if that is all they lack. A verbatim personal note can use an
        // independent bibliography.
        const cites = (text: string) => /\[\d+\]/.test(text);
        const own = (text: string) => restated.has(text) || fromUser(text);
        const strict = Object.values(parsed)
          .flat()
          .some((text) => !own(text) && cites(text));
        const dropped: string[] = [];
        for (const key of ['problemStatement', 'methodology'] as const)
          if (conflicting.has(parsed[key] ?? '')) {
            delete parsed[key];
            dropped.push(key);
          }
        if (parsed.researchQuestions?.some((text) => conflicting.has(text))) {
          const kept = parsed.researchQuestions.filter(
            (text) => !conflicting.has(text),
          );
          if (kept.length) parsed.researchQuestions = kept;
          else delete parsed.researchQuestions;
          dropped.push('researchQuestions');
        }
        let wrong: string | undefined;
        const attribute = (field: string, text: string, max: number) => {
          if (own(text)) return [text];
          const issue = (cites(text) ? citationIssue : citationConflict)(
            text,
            evidence,
            [],
            noteText,
          );
          if (!issue) return [text];
          // These fields are not verified, so the source has to be clear.
          const cited = (cites(text) ? [] : read)
            .flatMap((ref) => withReferences(text, [ref]) ?? [])
            .filter(
              (candidate) => !citationIssue(candidate, evidence, [], noteText),
            );
          if (cited.length === 1 && cited[0].length <= max) return cited;
          // Without references the draft claims nothing about a source.
          if (!strict) return [text];
          wrong ??= issue;
          dropped.push(field);
          return [];
        };
        for (const key of ['problemStatement', 'methodology'] as const) {
          const text = parsed[key];
          if (!text) continue;
          const [kept] = attribute(key, text, 4000);
          if (kept) parsed[key] = kept;
          else delete parsed[key];
        }
        if (parsed.researchQuestions) {
          const kept = parsed.researchQuestions.flatMap((text) =>
            attribute('researchQuestions', text, 500),
          );
          if (kept.length) parsed.researchQuestions = kept;
          else delete parsed.researchQuestions;
        }
        // Say what is wrong once, then leave it out, as for the results.
        if (wrong && !ctx.draftMismatch) return mismatch(dropped[0], wrong);
        // A title has no room for a reference, but its values need a source.
        const { title, ...rest } = parsed;
        const sourced = [undefined, ...read].some((ref) => {
          const text = ref ? withReferences(title, [ref]) : title;
          return (
            !!text &&
            !(ref ? citationIssue : citationConflict)(
              text,
              evidence,
              [],
              noteText,
            )
          );
        });
        const body = Object.values(sourced ? rest : parsed)
          .flat()
          .filter((text) => !own(text))
          .join('\n');
        const issue =
          strict && cites(body) && citationIssue(body, evidence, [], noteText);
        if (issue) return mismatch('draft', issue);
        // Ask once for the missing parts. The user may want just a title.
        if (Object.keys(parsed).length === 1 && !ctx.draftAttempted) {
          ctx.draftAttempted = true;
          return {
            error: 'incomplete_draft',
            note: 'Propose a research question and method. Leave unobserved findings blank. If the user asked for a title only, call again unchanged.',
          };
        }
        if (omitted.size) parsed.omitted = [...omitted];
        if (shortened.size) parsed.shortened = [...shortened];
        // The draft stands either way. Offer one chance to restore the
        // user's own wording.
        const lost = reworded.filter((key) => omitted.has(key));
        // Not if the exact sentence is what holds the wrong figure.
        const retryCopy =
          lost.length > 0 && !ctx.draftCorrected && !ctx.draftInconsistent;
        ctx.draftCorrected ||= retryCopy;
        ctx.recordDraft = parsed;
        ctx.draftNote = clean(input.userNote ?? '', limits.draftNoteChars);
        ctx.draftSource = notes.join('\n\n').slice(-limits.historyChars);
        const stepId = ctx.steps.start('synthesizing', {
          note: 'record_draft',
          resultCount: 1,
        });
        ctx.steps.finish(stepId, { note: 'record_draft', resultCount: 1 });
        return {
          proposed: true,
          ...(omitted.size || dropped.length
            ? {
                omittedUnsupportedFields: [
                  ...new Set([...omitted, ...dropped]),
                ],
              }
            : {}),
          ...(shortened.size ? { shortenedFields: [...shortened] } : {}),
          ...(retryCopy
            ? {
                correction: `If the user reported these results (${lost.join(', ')}), call proposeRecordDraft once more with the same draft and copy the user’s complete sentences exactly. Otherwise leave them out.`,
              }
            : {}),
          note: 'Draft prepared for user confirmation. Nothing has been saved to the database yet; tell the user they can review, edit, and click Create draft record.',
        };
      },
    }),

    unsupportedAnalytics: tool({
      description:
        'Call when the user asks for catalogue statistics, joins, or private data outside ResearchOS schema. Never for a fact or calculation about a named or described item: search for that item and read it first.',
      strict: true,
      inputSchema: emptyInputSchema,
      execute: async () => {
        ctx.unsupported = true;
        const stepId = ctx.steps.start('analyzing', { note: 'unsupported' });
        ctx.steps.finish(stepId, { note: 'unsupported' }, 'skipped');
        return { unsupported: true };
      },
    }),
  };
}
