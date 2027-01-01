import { ProjectStatus } from '@researchos/database';
import {
  containsPhrase,
  exactKeys,
  integer,
  resolveFilters,
  validRange,
  validText,
} from './analytics-plan.js';
import { limits } from './assistant-limits.js';
import type { Turn } from './assistant-provider.js';

const entities = [
  'papers',
  'projects',
  'groups',
  'opportunities',
  'records',
] as const;
const orders = ['newest', 'oldest', 'random'] as const;
export const listStatuses = Object.values(ProjectStatus).filter(
  (s) => s !== ProjectStatus.CANCELLED,
);
export const opportunityListStatuses = [
  'OPEN',
  'FILLED',
  'CLOSED',
  'EXPIRED',
] as const;
const common = [
  'keyword',
  'fromYear',
  'toYear',
  'afterYear',
  'beforeYear',
  'period',
];
const defaults = {
  keyword: null,
  fromYear: null,
  toYear: null,
  status: null,
  hasPdf: null,
};
export type ListRequest = {
  entity: (typeof entities)[number];
  order: (typeof orders)[number];
  limit: number;
  keyword: string | null;
  fromYear: number | null;
  toYear: number | null;
  hasPdf: boolean | null;
  status: string | null;
};
export type ListPlan = ListRequest & { seed: string; offset: number };
const count = {
  type: 'integer' as const,
  minimum: 0,
  maximum: limits.listRows,
  description:
    'Must be 0 unless the current user message explicitly specifies an item count. Never infer a maximum or copy a count from history.',
};
export const moreSchema = {
  type: 'object' as const,
  additionalProperties: false,
  required: ['limit'],
  properties: { limit: count },
};
export const listSchema = {
  type: 'object' as const,
  additionalProperties: false,
  required: ['entity', 'order', 'limit', 'filters'],
  properties: {
    entity: { type: 'string' as const, enum: [...entities] },
    order: { type: 'string' as const, enum: [...orders] },
    limit: count,
    filters: {
      type: 'array' as const,
      items: {
        type: 'object' as const,
        additionalProperties: false,
        required: ['key', 'value'],
        properties: {
          key: {
            type: 'string' as const,
            enum: [...common, 'hasPdf', 'status'],
          },
          value: { type: 'string' as const },
        },
      },
    },
  },
};

function valid(p: ListRequest) {
  return (
    entities.includes(p.entity) &&
    orders.includes(p.order) &&
    integer(p.limit, 1, limits.listRows) &&
    validText(p.keyword) &&
    validRange(p.fromYear, p.toYear) &&
    (p.hasPdf === null ||
      (p.entity === 'papers' && typeof p.hasPdf === 'boolean')) &&
    (p.status === null ||
      (p.entity === 'projects' && listStatuses.some((s) => s === p.status)) ||
      (p.entity === 'opportunities' &&
        opportunityListStatuses.some((s) => s === p.status)))
  );
}
export function parseListCall(
  input: unknown,
  history: readonly Turn[],
): ListRequest | undefined {
  if (!exactKeys(input, listSchema.required)) return;
  const { entity, order, limit, filters } = input;
  if (!Array.isArray(filters) || filters.length > common.length + 1) return;
  const shared: unknown[] = [];
  const extra: Partial<Pick<ListRequest, 'status' | 'hasPdf'>> = {};
  for (const f of filters) {
    if (
      !exactKeys(f, ['key', 'value']) ||
      typeof f.key !== 'string' ||
      typeof f.value !== 'string'
    )
      return;
    if (common.includes(f.key)) shared.push(f);
    else if (
      f.key === 'hasPdf' &&
      extra.hasPdf === undefined &&
      ['true', 'false'].includes(f.value)
    )
      extra.hasPdf = f.value === 'true';
    else if (f.key === 'status' && extra.status === undefined)
      extra.status = f.value;
    else return;
  }
  // The items show what a keyword found, so it may be a translation, a synonym
  // or a name from an earlier result. A year still has to come from the user.
  const resolved = resolveFilters(shared, history);
  if (!resolved) return;
  const { keyword } = resolved.values;
  if (
    typeof keyword === 'string' &&
    /^\s*\d{4}\s*$/.test(keyword) &&
    !resolved.users.some((text) => containsPhrase(text, keyword.trim())) &&
    !resolved.prior.some((p) => p.keyword === keyword.trim())
  )
    return;
  const p = {
    entity,
    order,
    limit: limit === 0 ? limits.searchResults : limit,
    ...defaults,
    ...resolved.values,
    ...extra,
  } as ListRequest;
  if (valid(p)) return { ...p, keyword: p.keyword?.trim() ?? null };
}
// A grouped answer can use several ordinary permission-checked list plans.
// Never distribute a global top-N or random sample across independent pages.
export function parseListAlternatives(
  input: unknown,
  history: readonly Turn[],
): ListRequest[] | undefined {
  if (
    !exactKeys(input, listSchema.required) ||
    input.limit !== 0 ||
    input.order === 'random' ||
    !Array.isArray(input.filters) ||
    input.filters.length > common.length + limits.alternatives
  )
    return;
  const filters: { key: string; value: string }[] = [];
  for (const f of input.filters) {
    if (
      !exactKeys(f, ['key', 'value']) ||
      typeof f.key !== 'string' ||
      typeof f.value !== 'string'
    )
      return;
    filters.push({ key: f.key, value: f.value });
  }
  const repeated = ['status', 'keyword'].filter(
    (key) => filters.filter((f) => f.key === key).length > 1,
  );
  if (repeated.length !== 1) return;
  const shared = filters.filter((f) => f.key !== repeated[0]);
  const options = filters.filter((f) => f.key === repeated[0]);
  if (
    options.length > limits.alternatives ||
    new Set(options.map((f) => f.value.trim().toLowerCase())).size !==
      options.length
  )
    return;
  const branches: ListRequest[] = [];
  for (const option of options) {
    const branch = parseListCall(
      { ...input, filters: [...shared, option] },
      history,
    );
    if (!branch) return;
    branches.push({
      ...branch,
      limit: Math.min(
        branch.limit,
        Math.floor(limits.agentSources / options.length),
      ),
    });
  }
  return branches;
}

export function parseMore(input: unknown) {
  if (
    exactKeys(input, moreSchema.required) &&
    typeof input.limit === 'number' &&
    integer(input.limit, 0, limits.listRows)
  )
    return input.limit;
}

// Only a stored snapshot can carry pagination state. Neither model output
// nor an API request may choose a seed or an offset.
export function parseStoredList(input: unknown) {
  if (
    !exactKeys(input, [
      'entity',
      'order',
      'limit',
      ...Object.keys(defaults),
      'seed',
      'offset',
    ])
  )
    return;
  const p = input as ListPlan;
  if (
    valid(p) &&
    typeof p.seed === 'string' &&
    /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(p.seed) &&
    integer(p.offset, 0, Number.MAX_SAFE_INTEGER)
  )
    return p;
}
export function listContext(p: ListPlan): ListRequest {
  const { entity, order, limit, keyword, fromYear, toYear, hasPdf, status } = p;
  return { entity, order, limit, keyword, fromYear, toYear, hasPdf, status };
}

// A button click pins the current reply, not a model-chosen page or offset.
export function continuation(text: string) {
  const match =
    /^\/more ([a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}) ([^\r\n]+)$/i.exec(
      text,
    );
  if (match) return { messageId: match[1], label: match[2] };
}
