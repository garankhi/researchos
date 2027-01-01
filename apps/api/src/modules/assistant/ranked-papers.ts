import { exactKeys, validRange } from './analytics-plan.js';
import { limits } from './assistant-limits.js';
import type { ListRequest } from './list-plan.js';
import { researchLimits } from './research.dto.js';

export type PaperFilter = Pick<ListRequest, 'fromYear' | 'toYear' | 'hasPdf'>;
export const orders = [
  'relevance',
  'newest',
  'oldest',
  'authorWorks',
  'unsupported',
] as const;
export type RankedPlan = PaperFilter & {
  scope: 'ranked';
  q: string;
  ids: string[];
  order: (typeof orders)[number];
  vi: boolean;
  steps: string[];
  anchors: {
    criterion: string;
    field: 'title' | 'excerpt';
    start: number;
    length: number;
  }[];
};

// Papers found by their full text have no title or abstract that shows why.
export const unexplained = ({ ids, anchors }: RankedPlan) =>
  ids.length > 0 && !anchors.length;

// Persist an ordered identity list and offsets only. The title, author links and
// supporting quote are always read again under the caller's current permissions.
export function parseRanked(input: unknown): RankedPlan | undefined {
  if (
    !exactKeys(input, [
      'scope',
      'q',
      'ids',
      'order',
      'vi',
      'steps',
      'anchors',
      'fromYear',
      'toYear',
      'hasPdf',
    ])
  )
    return;
  const p = input as RankedPlan;
  if (
    p.scope !== 'ranked' ||
    typeof p.q !== 'string' ||
    p.q.length > 1000 ||
    typeof p.vi !== 'boolean' ||
    !orders.includes(p.order) ||
    !validRange(p.fromYear, p.toYear) ||
    (p.hasPdf !== null && typeof p.hasPdf !== 'boolean') ||
    !Array.isArray(p.ids) ||
    p.ids.length > researchLimits.maxPapers ||
    new Set(p.ids).size !== p.ids.length ||
    !p.ids.every(
      (id) =>
        typeof id === 'string' &&
        /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id),
    ) ||
    !Array.isArray(p.steps) ||
    p.steps.length > 16 ||
    !p.steps.every((step) => typeof step === 'string' && step.length <= 1200) ||
    !Array.isArray(p.anchors) ||
    (p.anchors.length !== p.ids.length && !unexplained(p)) ||
    !p.anchors.every(
      (a) =>
        exactKeys(a, ['field', 'start', 'length', 'criterion']) &&
        (a.field === 'title' || a.field === 'excerpt') &&
        typeof a.criterion === 'string' &&
        a.criterion.trim().length > 0 &&
        a.criterion.length <= 120 &&
        Number.isSafeInteger(a.start) &&
        a.start >= 0 &&
        Number.isSafeInteger(a.length) &&
        a.length > 0 &&
        a.length <= 180 &&
        a.start + a.length <= limits.excerptChars * 2,
    )
  )
    return;
  return p;
}

// Reciprocal rank fusion compares positions across retrievers, never raw
// cosine and PostgreSQL relevance scores. Preserve first sighting on ties.
export function fusePapers(lists: readonly string[][]) {
  const scores = new Map<string, number>();
  for (const list of lists)
    [...new Set(list)].forEach((id, i) =>
      scores.set(id, (scores.get(id) ?? 0) + 1 / (60 + i + 1)),
    );
  return [...scores].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}
