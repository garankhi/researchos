import { normalizeArticleDoi } from '@researchos/publication-metadata';
import { limits } from './assistant-limits.js';
import { redactSensitiveText } from './assistant-steps.js';

const doiStart = /(?:https?:\/\/(?:dx\.)?doi\.org\/|10\.\d{4,}(?:\.\d+)*\/)/;
const doiSeparator = new RegExp(String.raw`[,;](?=${doiStart.source})`, 'giu');
const doiPattern = new RegExp(
  String.raw`\b${doiStart.source}[^\s<>"\x60[\]]+`,
  'giu',
);

// Preserve offsets when checking numbers near identifiers such as a DOI
// whose prefix is a decimal or whose suffix looks like a physical unit.
export function maskDois(text: string) {
  return text.replace(doiPattern, (match) => ' '.repeat(match.length));
}

// Parse identifiers in prose as well as bare resolver URLs. Preserve
// balanced parentheses, which can be part of an article's DOI suffix.
export function doiMentions(text: string) {
  const mentions: { doi: string; index: number }[] = [];
  // A comma or semicolon can also be part of a suffix. Split only
  // immediately before another identifier and preserve the original indices.
  for (const match of text.replace(doiSeparator, ' ').matchAll(doiPattern)) {
    let value = match[0]
      .replace(/[.,;:!?*'”’。]+$/u, '')
      // The closing brace of a BibTeX field.
      .replace(/^([^{]*?)\}+$/u, '$1');
    if (
      value.endsWith(')') &&
      value.split(')').length > value.split('(').length
    )
      value = value.slice(0, -1);
    const doi = normalizeArticleDoi(value);
    if (doi) mentions.push({ doi, index: match.index });
  }
  return mentions;
}

export function articleDois(text: string) {
  return [...new Set(doiMentions(text).map(({ doi }) => doi))];
}

// A title is a lookup hint. Only the permission-checked tools can supply refs.
export const evidenceNeeds = [
  'groupDetails',
  'projectDetails',
  'itemContent',
  'paperDetails',
  'paperContent',
  'recordDetails',
  'draft',
] as const;
export type EvidenceNeed = (typeof evidenceNeeds)[number];

export type SourceMode = 'standard' | 'metadataOnly';

export function parseNeeds(raw: unknown): EvidenceNeed[] | undefined {
  if (!Array.isArray(raw) || raw.length > evidenceNeeds.length) return;
  const needs: EvidenceNeed[] = [];
  for (const name of raw) {
    const need = evidenceNeeds.find((item) => item === name);
    if (!need || needs.includes(need)) return;
    needs.push(need);
  }
  return needs;
}

export function parseInvestigation(input: unknown, question = '') {
  if (
    !input ||
    typeof input !== 'object' ||
    !('goal' in input) ||
    Object.keys(input).some(
      (key) => !['goal', 'needs', 'paperTitles'].includes(key),
    )
  )
    return;
  // The goal only guides the search. A long one must not end the turn.
  const goal =
    typeof input.goal === 'string' ? input.goal.trim().slice(0, 300) : '';
  if (goal.length < 2) return;
  const needs = 'needs' in input && parseNeeds(input.needs);
  if (!needs) return;
  if (!('paperTitles' in input)) return { investigate: goal, needs };
  const titles: unknown = input.paperTitles;
  if (!Array.isArray(titles) || titles.length > limits.pdfWorks) return;
  const paperTitles: string[] = [];
  const seen = new Set<string>();
  for (const title of titles) {
    if (typeof title !== 'string' || /\p{Cc}/u.test(title)) return;
    const fragment = title.trim();
    if (
      fragment.length < 3 ||
      fragment.length > 100 ||
      !/[\p{L}\p{N}]/u.test(fragment) ||
      redactSensitiveText(fragment) !== fragment
    )
      return;
    if (!needs.includes('paperContent') && !needs.includes('paperDetails'))
      continue;
    const key = fragment.normalize('NFC').toLowerCase();
    if (!question.includes(fragment) || seen.has(key)) continue;
    seen.add(key);
    paperTitles.push(fragment);
  }
  return { investigate: goal, needs, paperTitles };
}

type ToolResult = { toolName: string; output: unknown };
function isCandidate(
  item: unknown,
): item is { kind: string; pdfAvailable?: boolean } {
  return (
    !!item &&
    typeof item === 'object' &&
    'kind' in item &&
    typeof item.kind === 'string' &&
    'ref' in item &&
    typeof item.ref === 'number' &&
    Number.isSafeInteger(item.ref) &&
    item.ref > 0
  );
}
const lookupTools = new Set([
  'searchResearchOS',
  'listResearchOS',
  'discoverPapers',
  'reuseSources',
]);

// The question needs a paper and nothing found so far is one.
const paperSearch = {
  toolChoice: 'required' as const,
  activeTools: ['discoverPapers', 'listResearchOS', 'searchResearchOS'],
};

const detailTools = new Set([
  'readPaperPdf',
  'getPaperDetails',
  'getRecordDetails',
  'getGroupDetails',
  'getProjectDetails',
]);

// A lab stays out: only its own tool also finds the people in it.
const detailsOf = {
  OUTPUT: 'getPaperDetails',
  RESEARCH_RECORD: 'getRecordDetails',
  PROJECT: 'getProjectDetails',
};

const readableKinds = new Set([
  'OUTPUT',
  'RESEARCH_RECORD',
  'GROUP',
  'PROJECT',
]);

// Only steer the next step within the agent budget. The model still selects
// relevant refs, and can recover from empty results or missing permissions.
export function requiredEvidenceStep(
  needs: readonly EvidenceNeed[],
  steps: readonly { toolResults: readonly ToolResult[] }[],
  restrictToMetadata = false,
) {
  if (!needs.length) return;
  if (!steps.length) {
    if (needs.some((need) => need !== 'draft'))
      return { toolChoice: 'required' as const };
    return;
  }
  const attempted = new Set<string>();
  const kinds = new Set<string>();
  const detailed = new Set<string>();
  const bare = new Set<string>();
  let readable = false;
  let missingDetails = false;
  let soughtPaper = false;
  for (const { toolResults } of steps) {
    for (const { toolName, output } of toolResults) {
      // It never reads a source, and its errors say nothing about one.
      if (toolName === 'calculate') continue;
      attempted.add(toolName);
      if (!output || typeof output !== 'object') continue;
      if (lookupTools.has(toolName)) {
        const { scope, entity } = output as { scope?: string; entity?: string };
        soughtPaper ||=
          toolName === 'discoverPapers' ||
          entity === 'papers' ||
          scope === 'research' ||
          scope === 'all';
        // A lookup can already read papers, or bring the details of its items.
        if ('passages' in output) attempted.add('readPaperPdf');
        if (!('items' in output) || !Array.isArray(output.items)) continue;
        for (const item of output.items) {
          if (!isCandidate(item)) continue;
          // A draft needs a deliberate choice of what it builds on.
          if (
            'details' in item &&
            !needs.includes('draft') &&
            !Object.hasOwn(Object(item.details), 'leftOut')
          )
            detailed.add(item.kind);
          else bare.add(item.kind);
          kinds.add(item.kind);
          if (item.kind === 'OUTPUT' && item.pdfAvailable === true)
            readable = true;
        }
      } else if ('error' in output || ('count' in output && !output.count)) {
        missingDetails = true;
      }
    }
  }
  for (const [name, tool] of Object.entries(detailsOf))
    if (detailed.has(name) && !bare.has(name)) attempted.add(tool);
  const select = (toolName: string) => ({
    toolChoice: { type: 'tool' as const, toolName },
  });
  // A bare name need not identify a publication. Let a permission-checked
  // match determine the tool rather than guessing its type from spelling.
  const required = new Set(needs);
  // An item looked up for a draft has to be read before the draft uses it.
  const [kind] = kinds;
  if (
    required.has('draft') &&
    kinds.size === 1 &&
    !attempted.has('proposeRecordDraft')
  ) {
    if (kind === 'OUTPUT' && !readable) required.add('paperDetails');
    else if (readableKinds.has(kind)) required.add('itemContent');
  }
  if (required.has('itemContent')) {
    if (kinds.size > 1 && required.has('draft')) {
      // The notes can match several items. Let the model read the right one.
      const read = [...attempted].some((name) => detailTools.has(name));
      if (!read && steps.length < 3 && !attempted.has('proposeRecordDraft'))
        return { toolChoice: 'required' as const };
    } else if (kinds.size !== 1) missingDetails = true;
    else if (kinds.has('OUTPUT')) required.add('paperContent');
    else if (kinds.has('RESEARCH_RECORD')) required.add('recordDetails');
    else if (kinds.has('GROUP')) required.add('groupDetails');
    else if (kinds.has('PROJECT')) required.add('projectDetails');
    else missingDetails = true;
  }
  if (restrictToMetadata && required.delete('paperContent'))
    required.add('paperDetails');
  if (
    (required.has('paperContent') || required.has('paperDetails')) &&
    kinds.size &&
    !kinds.has('OUTPUT') &&
    !soughtPaper &&
    steps.length < 3
  )
    return paperSearch;
  const pending: string[] = [];
  if (required.has('groupDetails')) {
    if (kinds.has('GROUP')) pending.push('getGroupDetails');
    else missingDetails = true;
  }
  if (required.has('projectDetails')) {
    if (kinds.has('PROJECT')) pending.push('getProjectDetails');
    else missingDetails = true;
  }
  if (required.has('recordDetails')) {
    if (kinds.has('RESEARCH_RECORD')) pending.push('getRecordDetails');
    else missingDetails = true;
  }
  if (required.has('paperContent') || required.has('paperDetails')) {
    if (kinds.has('OUTPUT')) {
      if (required.has('paperContent')) {
        if (readable) pending.push('readPaperPdf');
        else missingDetails = true;
      }
      if (required.has('paperDetails') || !readable)
        pending.push('getPaperDetails');
    } else missingDetails = true;
  }
  // Do not force retries after errors, or manufacture a draft if a requested
  // source was unavailable. The agent can ask the user to clarify instead.
  const next = pending.find((name) => !attempted.has(name));
  if (next) return select(next);
  if (
    required.has('draft') &&
    !attempted.has('proposeRecordDraft') &&
    !missingDetails &&
    kinds.size
  )
    return select('proposeRecordDraft');
}
