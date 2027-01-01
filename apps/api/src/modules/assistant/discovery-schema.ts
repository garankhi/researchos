import { currentYear } from './analytics-plan.js';
import { researchLimits } from './research.dto.js';
import { orders } from './ranked-papers.js';
export const maxSearches = 3;
export const object = <T extends Record<string, unknown>>(properties: T) => ({
  type: 'object' as const,
  additionalProperties: false,
  properties,
  required: Object.keys(properties),
});
const text = { type: 'string' as const };
export const queries = {
  type: 'array' as const,
  items: text,
  maxItems: maxSearches,
};
export const filterKeys = [
  'hasPdf',
  'fromYear',
  'toYear',
  'afterYear',
  'beforeYear',
  'period',
];
export const planSchema = object({
  language: { type: 'string' as const, enum: ['vi', 'en'] },
  queries,
  order: { type: 'string' as const, enum: [...orders] },
  limit: {
    type: 'integer' as const,
    minimum: 0,
    maximum: researchLimits.maxPapers,
  },
  filters: {
    type: 'array' as const,
    items: object({
      key: { type: 'string' as const, enum: filterKeys },
      value: text,
    }),
  },
});
export function discoveryInstructions() {
  return [
    'Rank published papers by subject relevance or author publication count. Candidates can come from accessible full text unless restricted. Ranking evidence comes only from titles and abstracts. For an exact author, lab, journal or publisher filter use listResearchOS instead when available. Include PDF and year constraints even for complex requests. Use vi for Vietnamese questions, en otherwise.',
    'Propose up to ' +
      maxSearches +
      ' distinct short search phrases: original subject, equivalent English term, synonym or related scientific concept. Split complex topics. Use [] only for unrestricted browsing. No categories, names of people, SQL or IDs.',
    'Default relevance. Use newest or oldest for explicit chronology, authorWorks for ranking articles by the highest number of visible works by a linked author. Use unsupported for external citation counts, private history or unavailable constraints.',
    'limit is requested number of papers (max ' +
      researchLimits.maxPapers +
      '), 0 if omitted. Use [] for no filters. For readable indexed PDFs set hasPdf to string true or false. Use inclusive fromYear/toYear or strict afterYear/beforeYear with original year. For relative dates include period verbatim. Current year ' +
      currentYear() +
      '.',
  ].join(' ');
}
