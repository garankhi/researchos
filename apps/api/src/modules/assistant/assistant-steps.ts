import { exactKeys } from './analytics-plan.js';

export const stepKinds = [
  'thinking',
  'searching',
  'discovering',
  'listing',
  'analyzing',
  'reading',
  'synthesizing',
  'verifying',
  'repairing',
] as const;
export type StepKind = (typeof stepKinds)[number];

export const stepStatuses = ['running', 'done', 'skipped', 'error'] as const;
export type StepStatus = (typeof stepStatuses)[number];

export type StepDetail = {
  queries?: string[];
  scope?: string;
  filters?: string[];
  resultCount?: number;
  semantic?: boolean;
  metric?: string;
  groupBy?: string;
  verifiedClaims?: number;
  rejectedClaims?: number;
  note?: string;
};

export type AssistantStep = {
  id: string;
  kind: StepKind;
  status: StepStatus;
  durationMs?: number;
  detail?: StepDetail;
};

export const maxTrackedSteps = 16;
const maxQueries = 3;
const maxFilters = 6;
const maxTextChars = 120;
const maxNoteChars = 160;

const detailKeys = [
  'queries',
  'scope',
  'filters',
  'resultCount',
  'semantic',
  'metric',
  'groupBy',
  'verifiedClaims',
  'rejectedClaims',
  'note',
] as const;

const stepKeys = ['id', 'kind', 'status', 'durationMs', 'detail'] as const;

const sensitivePattern =
  /https?:\/\/\S+|[\w.+-]+@[\w.-]+\.\w+|\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi;

export function redactSensitiveText(value: string): string {
  return value.replace(sensitivePattern, '[redacted]');
}

function cleanText(value: string, max: number): string | undefined {
  const cleaned = redactSensitiveText(value)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
  return cleaned || undefined;
}

function cleanList(
  values: string[] | undefined,
  maxItems: number,
  maxChars: number,
): string[] | undefined {
  if (!values?.length) return undefined;
  const cleaned = values
    .map((item) => cleanText(item, maxChars))
    .filter((item): item is string => Boolean(item))
    .slice(0, maxItems);
  return cleaned.length ? cleaned : undefined;
}

function nonNegativeInt(value: number | undefined): number | undefined {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    return undefined;
  return value;
}

export function sanitizeDetail(detail?: StepDetail): StepDetail | undefined {
  if (!detail) return undefined;
  const result: StepDetail = {};
  const queries = cleanList(detail.queries, maxQueries, maxTextChars);
  const filters = cleanList(detail.filters, maxFilters, maxTextChars);
  const scope =
    detail.scope !== undefined
      ? cleanText(detail.scope, maxTextChars)
      : undefined;
  const metric =
    detail.metric !== undefined
      ? cleanText(detail.metric, maxTextChars)
      : undefined;
  const groupBy =
    detail.groupBy !== undefined
      ? cleanText(detail.groupBy, maxTextChars)
      : undefined;
  const note =
    detail.note !== undefined
      ? cleanText(detail.note, maxNoteChars)
      : undefined;
  const resultCount = nonNegativeInt(detail.resultCount);
  const verifiedClaims = nonNegativeInt(detail.verifiedClaims);
  const rejectedClaims = nonNegativeInt(detail.rejectedClaims);
  if (queries) result.queries = queries;
  if (scope) result.scope = scope;
  if (filters) result.filters = filters;
  if (resultCount !== undefined) result.resultCount = resultCount;
  if (typeof detail.semantic === 'boolean') result.semantic = detail.semantic;
  if (metric) result.metric = metric;
  if (groupBy) result.groupBy = groupBy;
  if (verifiedClaims !== undefined) result.verifiedClaims = verifiedClaims;
  if (rejectedClaims !== undefined) result.rejectedClaims = rejectedClaims;
  if (note) result.note = note;
  return Object.keys(result).length ? result : undefined;
}

/**
 * Maps fine-grained step kinds onto the legacy SSE `phase` event so existing
 * clients remain fully compatible while Phase 16A adopts rich `step` frames.
 */
export function legacyPhase(kind: StepKind): string {
  switch (kind) {
    case 'discovering':
    case 'listing':
    case 'searching':
      return 'searching';
    case 'analyzing':
      return 'calculating';
    default:
      return kind;
  }
}

type InternalStep = AssistantStep & { startedAt: number };

// Queries and filter values may quote evidence. Progress reaches the client
// before permission replay, and old steps may be shown again from history.
function progressDetail(detail?: StepDetail): StepDetail | undefined {
  if (!detail) return undefined;
  const { queries: _, filters: __, ...progress } = detail;
  return Object.keys(progress).length ? progress : undefined;
}

function snapshotStep(entry: InternalStep): AssistantStep {
  const detail = progressDetail(entry.detail);
  return {
    id: entry.id,
    kind: entry.kind,
    status: entry.status,
    ...(entry.durationMs !== undefined ? { durationMs: entry.durationMs } : {}),
    ...(detail ? { detail } : {}),
  };
}

/**
 * Tracks privacy-safe execution steps for a single turn, emitting both legacy
 * `phase` frames and structured `step` frames while enforcing strict caps.
 */
export class StepTracker {
  private readonly items: InternalStep[] = [];
  private sequence = 0;

  constructor(private readonly emit: (frame: object) => void) {}

  start(kind: StepKind, detail?: StepDetail): string {
    const id = `s${++this.sequence}`;
    this.emit({ type: 'phase', phase: legacyPhase(kind) });
    if (this.items.length >= maxTrackedSteps) return id;
    const sanitized = sanitizeDetail(detail);
    const entry: InternalStep = {
      id,
      kind,
      status: 'running',
      startedAt: performance.now(),
      ...(sanitized ? { detail: sanitized } : {}),
    };
    this.items.push(entry);
    this.emit({ type: 'step', step: snapshotStep(entry) });
    return id;
  }

  update(id: string, detail: StepDetail): void {
    const entry = this.items.find((item) => item.id === id);
    if (!entry) return;
    const merged = sanitizeDetail({ ...entry.detail, ...detail });
    if (merged) entry.detail = merged;
    else delete entry.detail;
    this.emit({ type: 'step', step: snapshotStep(entry) });
  }

  finish(id: string, detail?: StepDetail, status: StepStatus = 'done'): void {
    const entry = this.items.find((item) => item.id === id);
    if (!entry) return;
    entry.status = status;
    entry.durationMs = Math.max(
      0,
      Math.round(performance.now() - entry.startedAt),
    );
    if (detail) {
      const merged = sanitizeDetail({ ...entry.detail, ...detail });
      if (merged) entry.detail = merged;
    }
    this.emit({ type: 'step', step: snapshotStep(entry) });
  }

  fail(id: string, note?: string): void {
    this.finish(id, note ? { note } : undefined, 'error');
  }

  list(): AssistantStep[] {
    return this.items.map(snapshotStep);
  }
}

function validStringList(
  value: unknown,
  maxItems: number,
  maxChars: number,
): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= maxItems &&
    value.every(
      (item) =>
        typeof item === 'string' && item.length > 0 && item.length <= maxChars,
    )
  );
}

function parseDetail(raw: unknown): StepDetail | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!(detailKeys as readonly string[]).includes(key)) return undefined;
  }
  const detail: StepDetail = {};
  if (record.queries !== undefined) {
    if (!validStringList(record.queries, maxQueries, maxTextChars))
      return undefined;
    detail.queries = [...record.queries];
  }
  if (record.filters !== undefined) {
    if (!validStringList(record.filters, maxFilters, maxTextChars))
      return undefined;
    detail.filters = [...record.filters];
  }
  for (const key of ['scope', 'metric', 'groupBy'] as const) {
    if (record[key] !== undefined) {
      if (
        typeof record[key] !== 'string' ||
        !record[key].length ||
        record[key].length > maxTextChars
      )
        return undefined;
      detail[key] = record[key];
    }
  }
  if (record.note !== undefined) {
    if (
      typeof record.note !== 'string' ||
      !record.note.length ||
      record.note.length > maxNoteChars
    )
      return undefined;
    detail.note = record.note;
  }
  for (const key of [
    'resultCount',
    'verifiedClaims',
    'rejectedClaims',
  ] as const) {
    if (record[key] !== undefined) {
      if (
        typeof record[key] !== 'number' ||
        !Number.isSafeInteger(record[key]) ||
        record[key] < 0
      )
        return undefined;
      detail[key] = record[key];
    }
  }
  if (record.semantic !== undefined) {
    if (typeof record.semantic !== 'boolean') return undefined;
    detail.semantic = record.semantic;
  }
  return Object.keys(detail).length ? detail : undefined;
}

/**
 * Validates persisted `steps` arrays from snapshots and reports so corrupt or
 * tampered metadata is rejected before being exposed to clients.
 */
export function parseSteps(raw: unknown): AssistantStep[] | undefined {
  if (!Array.isArray(raw) || raw.length > maxTrackedSteps) return undefined;
  const parsed: AssistantStep[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry))
      return undefined;
    const keys = Object.keys(entry);
    if (!keys.every((key) => (stepKeys as readonly string[]).includes(key)))
      return undefined;
    if (!exactKeys(entry, keys)) return undefined;
    const item = entry as Record<string, unknown>;
    if (
      typeof item.id !== 'string' ||
      !/^s\d{1,3}$/.test(item.id) ||
      typeof item.kind !== 'string' ||
      !(stepKinds as readonly string[]).includes(item.kind) ||
      typeof item.status !== 'string' ||
      !(stepStatuses as readonly string[]).includes(item.status)
    )
      return undefined;
    const step: AssistantStep = {
      id: item.id,
      kind: item.kind as StepKind,
      status: item.status as StepStatus,
    };
    if (item.durationMs !== undefined) {
      if (
        typeof item.durationMs !== 'number' ||
        !Number.isSafeInteger(item.durationMs) ||
        item.durationMs < 0
      )
        return undefined;
      step.durationMs = item.durationMs;
    }
    if (item.detail !== undefined) {
      const detail = parseDetail(item.detail);
      if (!detail) return undefined;
      const progress = progressDetail(detail);
      if (progress) step.detail = progress;
    }
    parsed.push(step);
  }
  return parsed;
}
