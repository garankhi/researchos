import { limits } from './assistant-limits.js';
import type { AssistantSourceDto } from './assistant.dto.js';

const metrics = [
  'outputs',
  'papers',
  'projects',
  'groups',
  'people',
  'opportunities',
  'records',
] as const;
const dimensions = [
  'none',
  'year',
  'author',
  'group',
  'type',
  'researcher',
] as const;
export type AnalyticsPlan = {
  metric: (typeof metrics)[number];
  groupBy: (typeof dimensions)[number];
  keyword: string | null;
  fromYear: number | null;
  toYear: number | null;
  minimum: number;
  limit: number;
  activeProject: boolean;
  groupName: string | null;
  authorName: string | null;
};
export type AnalyticsResult = {
  total: number;
  // Counted in the total but in no row, such as papers without a lab. Absent
  // if the total covers only the items of the qualifying groups.
  ungrouped?: number;
  groupCount: number;
  rows: { label: string; count: number; kind?: string; id?: string }[];
  sources: AssistantSourceDto[];
};
// Keep the stored plan stable. Strict tools require every property, while
// gateways can drop the null branch of nullable types during translation.
const defaults = {
  keyword: null,
  fromYear: null,
  toYear: null,
  minimum: 1,
  limit: 10,
  activeProject: false,
  groupName: null,
  authorName: null,
} satisfies Omit<AnalyticsPlan, 'metric' | 'groupBy'>;
const planKeys = ['metric', 'groupBy', ...Object.keys(defaults)];
const optionKeys = [
  ...Object.keys(defaults),
  'period',
  'afterYear',
  'beforeYear',
];
export const analyticsSchema = {
  type: 'object' as const,
  additionalProperties: false,
  properties: {
    metric: { type: 'string' as const, enum: [...metrics] },
    groupBy: { type: 'string' as const, enum: [...dimensions] },
    filters: {
      type: 'array' as const,
      items: {
        type: 'object' as const,
        additionalProperties: false,
        properties: {
          key: { type: 'string' as const, enum: optionKeys },
          value: { type: 'string' as const },
        },
        required: ['key', 'value'],
      },
    },
  },
  required: ['metric', 'groupBy', 'filters'],
};

export function exactKeys(
  value: unknown,
  keys: string[],
): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((k) => Object.hasOwn(value, k))
  );
}

const words = new Intl.Segmenter('und', { granularity: 'word' });
export function containsPhrase(text: string, phrase: string) {
  const normalize = (s: string) =>
    s.normalize('NFC').toLowerCase().replace(/\s+/gu, ' ');
  const source = normalize(text);
  const value = normalize(phrase);
  if (!source.includes(value)) return false;
  // A substring of a longer word is not evidence for a literal SQL filter.
  const segments = words.segment(source);
  for (const { index } of segments) {
    if (!source.startsWith(value, index)) continue;
    const end = index + value.length;
    if (
      end === source.length ||
      segments.containing(end)?.index === end ||
      // The segmenter joins “Flare's” into one word.
      /^['’]s(?!\p{L})/u.test(source.slice(end))
    )
      return true;
  }
  return false;
}

/**
 * A total is shown without its items, so an invented filter would go unseen.
 * Names and keywords must come from the user or an earlier plan. A name may also
 * be one of `shown`, the whole names of people and labs already retrieved.
 */
export function parseAnalyticsCall(
  input: unknown,
  history: readonly { role: 'user' | 'assistant'; content: string }[],
  shown: { authorName?: string[]; groupName?: string[] } = {},
): AnalyticsPlan | undefined {
  if (!exactKeys(input, analyticsSchema.required)) return;
  const { metric, groupBy, filters } = input;
  const options = resolveFilters(filters, history);
  if (!options) return;
  for (const field of ['keyword', 'authorName', 'groupName'] as const) {
    const value = options.values[field];
    if (
      typeof value === 'string' &&
      !options.users.some((text) => containsPhrase(text, value)) &&
      !options.prior.some((saved) => saved[field] === value) &&
      (field === 'keyword' ||
        !shown[field]?.some(
          (name) => name.trim().toLowerCase() === value.trim().toLowerCase(),
        ))
    )
      return;
  }
  return parseAnalytics({ metric, groupBy, ...defaults, ...options.values });
}

export function resolveFilters(
  filters: unknown,
  history: readonly { role: 'user' | 'assistant'; content: string }[],
) {
  if (!Array.isArray(filters) || filters.length > optionKeys.length) return;
  const options: Record<string, unknown> = {};
  for (const filter of filters) {
    if (!exactKeys(filter, ['key', 'value'])) return;
    const { key, value } = filter;
    if (
      typeof key !== 'string' ||
      !optionKeys.includes(key) ||
      Object.hasOwn(options, key) ||
      typeof value !== 'string'
    )
      return;
    switch (key) {
      case 'minimum':
      case 'limit':
      case 'fromYear':
      case 'toYear':
      case 'afterYear':
      case 'beforeYear':
        if (!/^[1-9]\d*$/.test(value)) return;
        options[key] = Number(value);
        break;
      case 'activeProject':
        if (value !== 'true' && value !== 'false') return;
        options[key] = value === 'true';
        break;
      default:
        if (value.trim().toLowerCase() === 'null') return;
        options[key] = value;
    }
  }
  // A relative date needs a verbatim user phrase. Never persist that extra
  // evidence or let arbitrary assistant prose establish a publication year.
  const { period, afterYear, beforeYear, ...values } = options;
  // The model copies the literal boundary. Only the server converts to the
  // inclusive range used by stored reports and SQL, after verifying provenance.
  const users = history.filter((t) => t.role === 'user').map((t) => t.content);
  const stated = new Set<number>();
  for (const text of users)
    for (const match of text.matchAll(/(?<!\d)\d{4}(?!\d)/g))
      stated.add(Number(match[0]));
  if (afterYear !== undefined) {
    if (
      values.fromYear !== undefined ||
      typeof afterYear !== 'number' ||
      !integer(afterYear, 1000, 9999) ||
      !stated.has(afterYear)
    )
      return;
    values.fromYear = afterYear + 1;
  }
  if (beforeYear !== undefined) {
    if (
      values.toYear !== undefined ||
      typeof beforeYear !== 'number' ||
      !integer(beforeYear, 1000, 9999) ||
      !stated.has(beforeYear)
    )
      return;
    values.toYear = beforeYear - 1;
  }
  const plan = { ...defaults, ...values } as Omit<
    AnalyticsPlan,
    'metric' | 'groupBy'
  >;
  if (!validRange(plan.fromYear, plan.toYear)) return;
  const prior: Partial<AnalyticsPlan>[] = [];
  for (const turn of history) {
    if (turn.role !== 'assistant' || !turn.content.startsWith('{')) continue;
    try {
      const parsed: unknown = JSON.parse(turn.content);
      const saved = parseAnalytics(parsed);
      if (saved) prior.push(saved);
      else if (
        exactKeys(parsed, [
          'scope',
          'q',
          'order',
          'fromYear',
          'toYear',
          'hasPdf',
          'itemsShown',
        ]) &&
        parsed.scope === 'ranked' &&
        validRange(parsed.fromYear, parsed.toYear)
      ) {
        const { fromYear, toYear } = parsed as Partial<AnalyticsPlan>;
        prior.push({ fromYear, toYear });
      } else if (
        exactKeys(parsed, ['scope', 'listing']) &&
        parsed.scope === 'list' &&
        parsed.listing &&
        typeof parsed.listing === 'object'
      ) {
        const { keyword, fromYear, toYear } =
          parsed.listing as Partial<AnalyticsPlan>;
        // The model may have chosen the keyword of a list itself.
        if (validText(keyword) && validRange(fromYear, toYear))
          prior.push({
            fromYear,
            toYear,
            ...(keyword &&
              users.some((text) => containsPhrase(text, keyword)) && {
                keyword,
              }),
          });
      }
    } catch {
      // Ordinary replies do not carry structured filters.
    }
  }
  for (const field of ['keyword', 'authorName', 'groupName'] as const) {
    if (!validText(plan[field])) return;
  }
  const years = [plan.fromYear, plan.toYear].filter((y) => y !== null);
  if (period !== undefined) {
    if (
      !years.length ||
      typeof period !== 'string' ||
      !validText(period) ||
      !users.some((text) => containsPhrase(text, period))
    )
      return;
  } else if (years.length) {
    for (const p of prior) {
      if (p.fromYear) stated.add(p.fromYear);
      if (p.toYear) stated.add(p.toYear);
    }
    if (
      afterYear === undefined &&
      plan.fromYear !== null &&
      !stated.has(plan.fromYear)
    )
      return;
    if (
      beforeYear === undefined &&
      plan.toYear !== null &&
      !stated.has(plan.toYear)
    )
      return;
  }
  return { values, users, prior };
}
export function currentYear() {
  return Number(
    new Intl.DateTimeFormat('en', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
    }).format(new Date()),
  );
}
export const integer = (n: unknown, min: number, max: number) =>
  typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max;
export function validRange(from: unknown, to: unknown) {
  return (
    [from, to].every((y) => y === null || integer(y, 1000, 9999)) &&
    !(typeof from === 'number' && typeof to === 'number' && from > to)
  );
}
export function validText(value: unknown) {
  return (
    value === null ||
    (typeof value === 'string' &&
      value.trim().length > 0 &&
      value.length <= 120 &&
      /[\p{L}\p{N}]/u.test(value) &&
      !/[\p{Cc};]|--|\/\*/u.test(value))
  );
}

export function parseAnalytics(input: unknown): AnalyticsPlan | undefined {
  if (!exactKeys(input, planKeys)) return;
  const p = input as AnalyticsPlan;
  if (
    !metrics.includes(p.metric) ||
    !dimensions.includes(p.groupBy) ||
    typeof p.activeProject !== 'boolean' ||
    !integer(p.limit, 1, limits.analyticsRows) ||
    !integer(p.minimum, 1, 1000000) ||
    ![p.keyword, p.groupName, p.authorName].every(validText) ||
    !validRange(p.fromYear, p.toYear)
  )
    return;
  const works = p.metric === 'outputs' || p.metric === 'papers';
  if (
    !works &&
    (p.fromYear !== null ||
      p.toYear !== null ||
      p.authorName !== null ||
      p.groupName !== null)
  )
    return;
  if (p.activeProject && p.groupBy !== 'author') return;
  switch (p.groupBy) {
    case 'none':
      if (p.minimum !== 1) return;
      break;
    case 'researcher':
      if (p.metric !== 'projects') return;
      break;
    case 'group':
      if (!works && p.metric !== 'projects') return;
      break;
    default:
      if (!works) return;
  }
  return {
    ...p,
    keyword: p.keyword?.trim() ?? null,
    authorName: p.authorName?.trim() ?? null,
    groupName: p.groupName?.trim() ?? null,
  };
}
