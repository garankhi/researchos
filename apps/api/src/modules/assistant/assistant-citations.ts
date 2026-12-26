import { normalizeArticleDoi } from '@researchos/publication-metadata';
import type { ClaimToCheck } from './assistant-provider.js';
import {
  maskClocks,
  matchesResult,
  showsClock,
  splitResults,
  type Calculation,
} from './assistant-calculator.js';
import {
  plainNumbers,
  quantities,
  sameValue,
  smallCount,
  supportedReadings,
  type Quantity,
} from './assistant-numbers.js';
import { doiMentions } from './assistant-requirements.js';
import { limits } from './assistant-limits.js';
import { validReferences, type modelSources } from './assistant-evidence.js';

export type CatalogueTotal = {
  unit: string;
  value: number;
  keyword?: string;
  year?: string;
  // Other filters of the count, so that the verifier sees its exact scope.
  [filter: string]: string | number | boolean | undefined;
};

// A list the agent read. One item cannot show that it is the oldest of them.
export type ShownList = {
  refs: readonly number[];
  complete: boolean;
  // Some results had no room and are not in refs.
  skipped?: boolean;
  filters: object;
};
export type CitationEvidence = {
  sources: (ReturnType<typeof modelSources>[number] & {
    pdfAvailable?: boolean;
  })[];
  details: ReadonlyMap<number, object>;
  catalogueTotals?: readonly CatalogueTotal[];
  lists?: readonly ShownList[];
  // Titles shown to the model only as examples of a count. They have no ref.
  sampleTitles?: readonly string[];
  pdfPassages?: readonly { ref: number; page: number; text: string }[];
  calculations?: readonly Calculation[];
  // The proposal shown next to the answer.
  draft?: object;
  // The question is about the content of papers, and PDFs may be read.
  readsPdfs?: boolean;
};

// The statement and the number that broke a rule.
export type ConflictPlace = { statement?: string; number?: string };

export function citationIssue(
  text: string,
  evidence: CitationEvidence,
  requiredDois: readonly string[] = [],
  question = '',
  place: ConflictPlace = {},
) {
  // “[1] (p. 2)” is a reference followed by a page, while “[1](...)”
  // is a Markdown link. Keep the page in the claim for the evidence check.
  const references = expandPages(text).replace(
    /\][ \t]+\(([^()\r\n]+)\)/gu,
    (match, label: string) =>
      label
        .split(/[,;]/u)
        .every((part) => pageLabel.test(plainNumbers(part.trim())))
        ? ']'
        : match,
  );
  if (!validReferences(references, evidence.sources.length))
    return 'invalid_citations';
  return citationConflict(text, evidence, requiredDois, question, place);
}

function words(text: string) {
  return (
    ' ' +
    text
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim() +
    ' '
  );
}

// “86.5 − 81” is read as 86.5 and −81.
const sameSize = (a: Quantity, b: Quantity) =>
  sameValue(a, b) ||
  sameValue({ ...a, readings: a.readings.map((r) => r.replace('-', '')) }, b);

// The calculations whose result a text states.
const statedIn = (
  text: string,
  values: readonly Quantity[],
  calculations: readonly Calculation[] = [],
) =>
  calculations.filter(
    (item) =>
      showsClock(text, item) ||
      values.some((value) => matchesResult(item, value)),
  );

function detailValues(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(detailValues);
  if (value && typeof value === 'object')
    return Object.entries(value)
      .filter(([key]) => key !== 'ref' && key !== 'citation')
      .flatMap(([key, field]) =>
        key === 'activeMemberCount' && typeof field === 'number'
          ? [field + ' active members']
          : detailValues(field),
      );
  return typeof value === 'string' || typeof value === 'number'
    ? [String(value)]
    : [];
}

export function sourceFields(
  evidence: CitationEvidence,
  ref: number,
  pages: RegExpMatchArray[] = [],
) {
  const row = evidence.sources[ref - 1];
  if (!row) return [];
  const passages = evidence.pdfPassages?.filter((p) => p.ref === ref) ?? [];
  if (pages.length) {
    return passages
      .filter((p) => pages.some((page) => inRange(p.page, page)))
      .map((p) => p.text);
  }
  return [
    row.title,
    row.excerpt,
    row.outputGroup,
    row.authors,
    row.year,
    ...detailValues(evidence.details.get(ref)),
    ...passages.map((p) => p.text),
  ]
    .filter((value) => value != null)
    .map(String);
}

const pagePattern =
  /(?<![\p{L}\p{M}\p{N}])(?:pp?\.|pages?\b|trang\b|tr\.)\s*(\d+)(?:\s*[-–]\s*(\d+))?/giu;

const pageLabel = new RegExp('^' + pagePattern.source + '$', 'iu');

// “(pp. 2, 4)” names two pages. Repeat the label so that 4 is not read as a
// measurement. Outside parentheses, “on p. 2, 5 patients” stays as it is.
function expandPages(text: string) {
  return text.replace(
    /\(\s*(pp?\.|pages?|trang|tr\.)\s*(\d+(?:\s*[-–]\s*\d+)?(?:\s*(?:[,;&]|and|và)\s*\d+(?:\s*[-–]\s*\d+)?){1,9})\s*\)/giu,
    (_match, label: string, list: string) =>
      '(' +
      list
        .split(/\s*(?:[,;&]|and|và)\s*/iu)
        .map((page) => label + ' ' + page)
        .join(', ') +
      ')',
  );
}

const pageNumbers = (match: RegExpMatchArray) => `${match[1]}-${match[2]}`;

function inRange(page: number, match: RegExpMatchArray) {
  return page >= Number(match[1]) && page <= Number(match[2] ?? match[1]);
}

// The references right after a page or an identifier, or else right before it:
// “(p. 2) [1]”, “(pp. 2, 3) [1]”, “[1] (p. 2)”.
function adjacentRefs(claim: string, { index, 0: label }: RegExpMatchArray) {
  const after = /^(?:[^()[\]]*\))?\s*((?:\[\d+\]\s*)+)/u.exec(
    claim.slice(index! + label.length),
  );
  const before = /((?:\[\d+\]\s*)+)(?:\([^()[\]]*)?$/u.exec(
    claim.slice(0, index),
  );
  return refsIn((after ?? before)?.[1] ?? '');
}

// A comparison may give pages for just one paper. Group pages and
// identifiers by the named work so a missing page cannot shift attribution.
// A work that is not named goes by the reference next to its page, but only if
// the named one has a page of its own. Else the page could be a wrong source.
function attributionGroups<T extends { title: string; ref: number }>(
  claim: string,
  papers: string[],
  cited: T[],
) {
  const pages = [...claim.matchAll(pagePattern)];
  const identifiers = doiMentions(claim);
  if (!pages.length && !identifiers.length) return [];
  const first = words(
    claim.slice(
      0,
      Math.min(pages[0]?.index ?? Infinity, identifiers[0]?.index ?? Infinity),
    ),
  );
  const together = papers.every((title) => first.includes(title));
  const ordered =
    together && respectively.test(claim)
      ? [...papers].sort((a, b) => first.indexOf(a) - first.indexOf(b))
      : [];
  function owner(matches: { index: number }[], position: number) {
    if (papers.length <= 1) return papers[0];
    if (together)
      return ordered.length === matches.length ? ordered[position] : undefined;
    const before = words(claim.slice(0, matches[position].index));
    return papers
      .filter((title) => before.includes(title))
      .sort((a, b) => before.lastIndexOf(b) - before.lastIndexOf(a))[0];
  }
  type Group = {
    allowed: T[];
    pages: RegExpMatchArray[];
    dois: string[];
  };
  const groups = new Map<string, Group>();
  const beside = pages.map((page) => adjacentRefs(claim, page));
  function group(title: string | undefined, near: number[]) {
    const selected = title ? [title] : papers;
    const named = selected.length
      ? cited.filter((item) => selected.includes(item.title))
      : cited;
    const has = (refs: number[]) => named.some(({ ref }) => refs.includes(ref));
    const allowed =
      near.length && !has(near) && beside.some(has)
        ? cited.filter(({ ref }) => near.includes(ref))
        : named;
    const key = allowed.map(({ ref }) => ref).join();
    const entry = groups.get(key) ?? { allowed, pages: [], dois: [] };
    groups.set(key, entry);
    return entry;
  }
  pages.forEach((page, i) =>
    group(owner(pages, i), beside[i]).pages.push(page),
  );
  identifiers.forEach(({ doi }, i) =>
    group(owner(identifiers, i), []).dois.push(doi),
  );
  return groups.values();
}

const respectively = /\brespectively\b|lần lượt/iu;

function titlePattern(title: string) {
  return new RegExp(
    title.trim().replaceAll(' ', String.raw`[^\p{L}\p{N}]+`),
    'giu',
  );
}

const mask = (match: string) => ' '.repeat(match.length);
const referenceRun = /\[\d+\](?:[ \t]*\[\d+\])*/g;
const leadingRun = new RegExp('^[\\s*_>-]*(' + referenceRun.source + ')');
const refsIn = (text: string) => [
  ...new Set([...text.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]))),
];

type Statement = { text: string; refs: number[]; header?: string };

// A code block on lines of its own, such as a BibTeX entry.
const codeBlock =
  /^[ \t]*```[^\n`]*\n((?:(?![ \t]*```)[^\n]*\n)*)[ \t]*```(?=[ \t]*\r?$)/gmu;
const blockText = (body: string) =>
  body.replace(referenceRun, ' ').replace(/\s+/gu, ' ').trim();
const onlyRefs = (line: string) =>
  refsIn(line).length > 0 &&
  !/[\p{L}\p{N}]/u.test(line.replace(referenceRun, ' '));
const segmenter = new Intl.Segmenter('und', { granularity: 'sentence' });

// Sentence boundaries come from Unicode rules, not phrases of one language.
// Hide “p. 2” from the segmenter without moving any offsets.
function sentences(line: string) {
  const masked = line.replace(pagePattern, (label) => 'x'.repeat(label.length));
  return [...segmenter.segment(masked)].map(({ index, segment }) =>
    line.slice(index, index + segment.length),
  );
}

const cells = (line: string) => /^\s*\||\|.*\|/u.test(line);
const divider = /^[\s|:-]*-[\s|:-]*$/u;

function* statements(text: string): Generator<Statement> {
  const blocks: string[] = [];
  const marker = /^\uE000(\d+)$/u;
  const prose = plainNumbers(expandPages(text.replaceAll('\uE000', ' ')))
    // Its lines mean something only together, and a reference inside is part of
    // the code. The line before or after the block cites its source.
    .replace(
      codeBlock,
      (_, body: string) => `\uE000${blocks.push(blockText(body)) - 1}`,
    )
    // A reference in code is an example. Its words still belong to the answer.
    .replace(/```[\s\S]*?```|`[^`\r\n]+`/g, (code) =>
      code.replace(referenceRun, ' '),
    )
    // The ordinal of a list item or heading is not a claim.
    .replace(/^([ \t]*(?:#{1,6}[ \t]+)?(?:\*\*)?)\d{1,2}[.)][ \t]+/gmu, '$1');
  const lines = prose.split(/\r?\n/);
  let header: string | undefined;
  let row = 0;
  for (const [i, line] of lines.entries()) {
    if (!line.trim()) {
      header = undefined;
      continue;
    }
    const before = lines.slice(0, i).findLast((other) => other.trim()) ?? '';
    const block = marker.exec(line);
    if (block) {
      header = undefined;
      const body = blocks[Number(block[1])];
      const after = lines.slice(i + 1).find((other) => other.trim()) ?? '';
      if (body)
        yield {
          text: body,
          refs: refsIn(refsIn(before).length ? before : after),
        };
      continue;
    }
    if (marker.test(before) && onlyRefs(line)) continue;
    if (line.includes('|') && divider.test(line)) continue;
    if (lines[i + 1]?.includes('|') && divider.test(lines[i + 1])) {
      // A header is checked with each of its rows. It can carry citations.
      header = line;
      row = 0;
      continue;
    }
    if (header !== undefined || cells(line)) {
      const own = refsIn(line);
      row++;
      yield {
        // A rank in the first column is an ordinal, like a list marker.
        text: line.replace(
          /^(\s*\|?\s*)(\d+)(?=\s*\|)/u,
          (match, lead, rank) => (Number(rank) === row ? lead : match),
        ),
        refs: own.length ? own : refsIn(header ?? ''),
        header,
      };
      continue;
    }
    const leading = leadingRun.test(line);
    const found: Statement[] = [];
    let pending = '';
    for (const sentence of sentences(line)) {
      const lead = leadingRun.exec(sentence)?.[1];
      const last = found.at(-1);
      if (lead && leading && pending && last) {
        last.text += pending;
        pending = '';
      }
      if (lead && !leading) {
        // “A fact. [1] Another fact. [2]” places each reference afterwards.
        const at = sentence.indexOf(lead) + lead.length;
        if (pending) {
          found.push({ text: pending + lead, refs: refsIn(lead) });
          pending = '';
        } else if (last) {
          last.refs = [...new Set([...last.refs, ...refsIn(lead)])];
        }
        const rest = sentence.slice(at);
        if (refsIn(rest).length) found.push({ text: rest, refs: refsIn(rest) });
        else if (/[\p{L}\p{N}]/u.test(rest)) pending = rest;
        continue;
      }
      pending += sentence;
      const refs = refsIn(pending);
      if (refs.length) {
        found.push({ text: pending, refs });
        pending = '';
      }
    }
    if (pending) {
      const last = found.at(-1);
      if (last) last.text += pending;
      else found.push({ text: pending, refs: [] });
    }
    yield* found;
  }
}

/**
 * Hard rules only: references, ownership of titles, DOIs and pages, and the
 * presence of each number in a cited source. Never infer what a sentence means
 * here. Statements that depend on meaning go to the verifier.
 */
export function citationConflict(
  text: string,
  evidence: CitationEvidence,
  requiredDois: readonly string[] = [],
  question = '',
  place: ConflictPlace = {},
) {
  const at = (value?: Quantity) => {
    place.number = value && value.readings[0] + (value.percent ? '%' : '');
  };
  const uncited = new Set(requiredDois);
  const askedPages = [...question.matchAll(pagePattern)].map(pageNumbers);
  const titles = [
    ...evidence.sources.map((row) => row.title),
    ...(evidence.sampleTitles ?? []),
  ]
    .map(words)
    .filter((title) => title.trim().length >= 5 && title !== ' redacted ');
  const support = evidence.sources.map((row) => {
    const fields = sourceFields(evidence, row.ref);
    const detail = evidence.details.get(row.ref);
    const doi = detail && 'doi' in detail ? detail.doi : row.doi;
    return {
      ref: row.ref,
      doi: row.kind === 'OUTPUT' ? normalizeArticleDoi(doi) : null,
      title: words(row.title),
      names: words(fields.join(' ')),
      // Values outside the PDF, such as the year, have no page.
      entry: sourceFields({ ...evidence, pdfPassages: [] }, row.ref).flatMap(
        (field) => quantities(plainNumbers(field)),
      ),
      passages: evidence.pdfPassages?.filter((p) => p.ref === row.ref) ?? [],
      values: fields.flatMap((field) => quantities(plainNumbers(field))),
    };
  });
  const totals = (evidence.catalogueTotals ?? []).flatMap((total) =>
    quantities(total.value + ' ' + (total.year ?? '')),
  );
  const asked = quantities(plainNumbers(question));
  const names = evidence.sources
    .filter((row) => words(row.title).trim().length >= 5)
    .map((row) => titlePattern(words(row.title)));
  const all = [...statements(text)];
  const everywhere = all.flatMap(({ refs }) => refs);
  for (const { text: claim, refs } of all) {
    place.statement = claim.trim();
    at();
    let body = claim.replace(pagePattern, mask).replace(referenceRun, mask);
    for (const name of names) body = body.replace(name, mask);
    // A statement about a result cites the sources of its inputs. Without a
    // reference, another statement has to cite them.
    const near = refs.length ? refs : everywhere;
    const calculated = statedIn(
      body,
      quantities(body),
      evidence.calculations,
    ).filter(({ basis }) =>
      basis.every((some) => some.some((ref) => near.includes(ref))),
    );
    const literal = (value: Quantity) =>
      refs.some((ref) =>
        support[ref - 1]?.values.some((other) => sameValue(value, other)),
      );
    // The app computed these numbers, or knows where each of them comes from.
    // Numbers copied from a source still follow the page rules below.
    const unmasked = maskClocks(body, calculated);
    const written = quantities(unmasked);
    const split = splitResults(calculated, unmasked, written);
    const values = written.filter(
      (value) =>
        !split.has(value) &&
        !calculated.some(
          (item) =>
            matchesResult(item, value) ||
            item.inputs.some(
              (input) =>
                sameSize(value, input.value) &&
                (input.origin !== 'source' ||
                  (refs.length > 0 && !literal(value))),
            ),
        ),
    );
    if (!refs.length) {
      const known = (value: Quantity) =>
        totals.some((total) => sameValue(value, total)) ||
        // The verifier never takes the question as evidence.
        asked.some(
          (other) => sameValue(value, other) && value.percent === other.percent,
        ) ||
        (!value.percent &&
          value.readings.some(
            (n) => Number(n) > 0 && Number(n) <= evidence.sources.length,
          ));
      const unknown = values.find((value) => !known(value));
      at(unknown);
      if (claim.match(pagePattern) || doiMentions(claim).length || unknown)
        return 'missing_citation';
      continue;
    }
    const cited = refs.map((ref) => support[ref - 1]);
    if (cited.some((item) => !item)) return 'invalid_reference';
    for (const item of cited) if (item.doi) uncited.delete(item.doi);
    const named = words(claim);
    const mentioned = titles.filter((title) => named.includes(title));
    const anchors = [...new Set(mentioned)].filter(
      (title) =>
        !mentioned.some((other) => other !== title && other.includes(title)),
    );
    // Next to a cited item, a sentence may name another retrieved one for
    // context. The verifier then sees both. A reference that directly follows a
    // title has to be its own. After the end of a sentence it covers all of it.
    const isCited = (title: string) =>
      cited.some((item) => item.names.includes(title));
    const plain = claim.normalize('NFKC');
    const context = (title: string) =>
      anchors.some(isCited) &&
      support.some((item) => item.title === title) &&
      ![...plain.matchAll(titlePattern(title))].some(({ 0: name, index }) =>
        /^[^\p{L}\p{N}[.!?。]*\[\d/u.test(plain.slice(index + name.length)),
      );
    if (anchors.some((title) => !isCited(title) && !context(title)))
      return 'source_title_mismatch';
    const papers = anchors.filter(
      (title) =>
        isCited(title) &&
        evidence.sources.some(
          (row) => row.kind === 'OUTPUT' && words(row.title) === title,
        ),
    );
    const pages = [...claim.matchAll(pagePattern)];
    for (const group of attributionGroups(claim, papers, cited)) {
      for (const doi of group.dois) {
        if (!group.allowed.some((item) => item.doi === doi))
          return 'doi_mismatch';
      }
      for (const page of group.pages) {
        const first = Number(page[1]);
        const last = Number(page[2] ?? page[1]);
        // The user may ask about a page that could not be read. The verifier
        // checks what the answer says about it.
        if (
          group.allowed.every((item) => !item.passages.length) &&
          askedPages.includes(pageNumbers(page))
        )
          continue;
        if (
          !Number.isSafeInteger(first) ||
          !Number.isSafeInteger(last) ||
          first < 1 ||
          last < first ||
          !group.allowed.some((item) => {
            const seen = new Set(
              item.passages
                .filter((p) => inRange(p.page, page))
                .map((p) => p.page),
            );
            return seen.size === last - first + 1;
          })
        )
          return 'page_mismatch';
      }
    }
    // “86 (p. 2) and 81 (p. 3)”, unlike “86 and 81 (pp. 2, 3)”.
    const alternating = pages.every(
      (page, i) =>
        i === 0 ||
        values.some(
          ({ index }) => index > pages[i - 1].index && index < page.index,
        ),
    );
    for (const [position, value] of values.entries()) {
      at(value);
      const same = (other: Quantity) => sameValue(value, other);
      if (!pages.length && totals.some(same)) continue;
      // “Three papers match” counts the citations. The verifier still checks
      // the statement.
      if (
        !value.percent &&
        refs.length > 1 &&
        value.readings.includes(String(refs.length))
      )
        continue;
      if (!cited.some((item) => item.values.some(same))) {
        // Restating the question or a count written as a word is up to the
        // verifier, which never takes the question as evidence. So is another
        // spelling of a sourced value, such as 0.94 for 94%.
        if (
          cited.some((item) =>
            item.values.some((other) => supportedReadings(value, other).length),
          )
        )
          continue;
        // “2 of the 4 openings” gives a part of a known total. Any other small
        // count next to totals would contradict them.
        if (
          asked.some(same) ||
          (smallCount(value) &&
            (!totals.length ||
              evidence.lists?.some(({ complete }) => complete) ||
              values.some((other) =>
                totals.some((total) => sameValue(other, total)),
              )))
        )
          continue;
        const elsewhere = support.some((item) => item.values.some(same));
        if (value.percent)
          return elsewhere ? 'percentage_mismatch' : 'unsupported_percentage';
        return elsewhere ? 'measurement_mismatch' : 'unsupported_measurement';
      }
      // Pages match values by position. One page covers every value from a
      // single source. When several works are named, the owner of each value
      // depends on meaning.
      const page =
        refs.length > 1 && papers.length > 1
          ? undefined
          : pages.length === values.length && alternating
            ? pages[position]
            : pages.length === 1 && refs.length === 1
              ? pages[0]
              : undefined;
      if (
        page &&
        !cited.some((item) => item.entry.some(same)) &&
        !cited.some((item) =>
          item.passages.some(
            (p) =>
              inRange(p.page, page) &&
              quantities(plainNumbers(p.text)).some(same),
          ),
        )
      )
        return 'page_mismatch';
    }
  }
  place.statement = undefined;
  at();
  return uncited.size ? 'missing_doi_citation' : undefined;
}

const origins = {
  source: 'a cited source',
  user: 'the user',
  total: 'ResearchOS catalogue totals, which count what this user can see',
  result: 'an earlier calculation',
  count: 'not traced, has to be a count in the quotes or part of the formula',
  constant: 'not traced, has to be a standard conversion or definition',
} satisfies Record<Calculation['inputs'][number]['origin'], string>;

// The app sorts papers by publication year before it cuts the list.
function partOf(filters: object) {
  const sorted =
    'entity' in filters && filters.entity === 'papers' && 'order' in filters;
  const first = 'Only the first part, but the whole catalogue was sorted. ';
  if (sorted && filters.order === 'oldest')
    return (
      first +
      'Every item left out has the same year as the last one here, is more recent or has no year.'
    );
  if (sorted && filters.order === 'newest')
    return (
      first +
      'Every item left out has the same year as the last one here, is older or has no year.'
    );
  return 'Only the first part in this order. More items match, and the missing ones may be older, newer or otherwise different.';
}

const NOT_READ =
  'The PDF of this item can be read, but ResearchOS has not read it for this answer.';

const itemTypes: Record<string, string> = {
  OUTPUT: 'publication',
  GROUP: 'lab',
  RESEARCHER: 'profile of a researcher',
  PROFILE: 'profile of a researcher',
  PROJECT: 'project',
  OPPORTUNITY: 'opening',
  RESEARCH_RECORD: 'research record',
};

const plainFields = (detail: object = {}) =>
  Object.fromEntries(
    Object.entries(detail).filter(
      ([key, value]) =>
        !['ref', 'citation', 'kind'].includes(key) &&
        (typeof value === 'number' ||
          (typeof value === 'string' &&
            value.length <= limits.listExcerptChars)),
    ),
  );

// The projects or openings of a lab by name. “Which lab with a project is the
// smallest” also needs to know which labs have none.
const namedLists = (detail: object = {}) =>
  Object.fromEntries(
    Object.entries(detail).flatMap(([key, value]: [string, unknown]) => {
      if (!Array.isArray(value) || key === 'authors') return [];
      const names = value.map((item: unknown) => {
        if (typeof item === 'string') return item;
        if (!item || typeof item !== 'object' || !('title' in item)) return '';
        const status = 'status' in item ? ` (${String(item.status)})` : '';
        return String(item.title) + status;
      });
      const text = names.filter(Boolean).join('; ') || 'none';
      // A lab can have more members than it names. Its count is in another field.
      if (key === 'members' && text.length > limits.listExcerptChars) return [];
      return [
        [
          key,
          text.length <= limits.listExcerptChars
            ? text
            : `${value.length} entries`,
        ],
      ];
    }),
  );

/**
 * Statements whose meaning must be checked before they are shown: anything
 * with a number, anything citing a paper whose PDF was read, and anything that
 * names one item but cites another. Each one gets quotes only from the sources
 * it cites or names.
 */
export function claimsToVerify(
  text: string,
  evidence: CitationEvidence,
  every = false,
  question = '',
): ClaimToCheck[] {
  const claims: ClaimToCheck[] = [];
  const found = [...statements(text)];
  const answered = [...new Set(found.flatMap(({ refs }) => refs))];
  for (const { text: claim, refs: own, header } of found) {
    // A number without a reference is checked against everything the answer
    // cites, so moving the reference to the next line does not hide it.
    // An item that is named but not cited is evidence too, so that its facts
    // cannot pass as those of the cited one.
    const wording = words(claim);
    const mentioned = own.length
      ? evidence.sources.filter(({ ref, title }) => {
          const name = words(title);
          return (
            !own.includes(ref) &&
            name.trim().length >= 5 &&
            wording.includes(name) &&
            !own.some((other) =>
              words(evidence.sources[other - 1]?.title ?? '').includes(name),
            )
          );
        })
      : [];
    const refs = own.length
      ? [...own, ...mentioned.map(({ ref }) => ref)]
      : answered;
    const pages = [...claim.matchAll(pagePattern)];
    const plain = claim.replace(pagePattern, ' ').replace(referenceRun, ' ');
    const written = quantities(plain + ' ' + (header ?? ''));
    const calculated = statedIn(plain, written, evidence.calculations);
    // The quotes have to show the inputs too, even if only the result is stated.
    const values = [
      ...written,
      ...calculated.flatMap(({ inputs }) =>
        inputs.filter(({ origin }) => origin === 'source').map((i) => i.value),
      ),
    ];
    const has = (field: string) =>
      quantities(plainNumbers(field)).some((other) =>
        values.some((value) => sameValue(value, other)),
      );
    // A wrong small count passes the hard rules, so show every total then.
    const totals = (evidence.catalogueTotals ?? []).filter(
      (total) =>
        total.all !== undefined ||
        values.some(smallCount) ||
        has(String(total.value)),
    );
    const read = own.some((ref) =>
      evidence.pdfPassages?.some((p) => p.ref === ref),
    );
    const unread = !read && own.length > 0 && pages.length > 0;
    // “It does not say” is no finding if the paper was not opened.
    const skipped = evidence.readsPdfs
      ? own.filter(
          (ref) =>
            evidence.sources[ref - 1]?.pdfAvailable &&
            !evidence.pdfPassages?.some((p) => p.ref === ref),
        )
      : [];
    if (
      !every &&
      !read &&
      !unread &&
      !skipped.length &&
      !values.length &&
      !mentioned.length
    )
      continue;
    const quotes = refs.flatMap((ref) => {
      const row = evidence.sources[ref - 1];
      if (!row) return [];
      const quote = (value: string) => ({
        work: ref,
        title: row.title,
        quote: value,
      });
      const paged = ({ page, text }: { page: number; text: string }) => ({
        ...quote(text),
        page,
      });
      const passages = evidence.pdfPassages?.filter((p) => p.ref === ref) ?? [];
      const onPage = passages.filter((p) =>
        pages.some((page) => inRange(p.page, page)),
      );
      const relevant = passages.filter((p) => has(p.text));
      // A page read in only one cited work belongs to that work. If several
      // works have it, it may describe another one, so keep all relevant quotes.
      const shared = onPage.some((p) =>
        evidence.pdfPassages?.some(
          (other) =>
            other.page === p.page &&
            other.ref !== ref &&
            refs.includes(other.ref),
        ),
      );
      const { title, excerpt, authors, year, outputGroup } = row;
      const detail = evidence.details.get(ref);
      // Who wrote it and where it appeared is not on the page. The abstract
      // stays out: it cannot stand in for what the page has to show.
      if (onPage.length)
        return [
          quote(
            JSON.stringify({
              type: itemTypes[row.kind],
              title,
              authors,
              year,
              outputGroup,
              ...detail,
              abstract: undefined,
              description: undefined,
              fullText:
                'was read for this answer; every passage found on the stated page follows',
            }),
          ),
          ...[...new Set([...onPage, ...(shared ? relevant : [])])].map(paged),
        ];
      // A claim may join a number with a fact from another page, or a passage
      // may spell the number as a word. Leave passages out only for length.
      const short =
        passages.reduce((sum, p) => sum + p.text.length, 0) <=
        limits.claimPassageChars;
      const located =
        relevant.length &&
        values.every(
          (value) =>
            !smallCount(value) &&
            [
              JSON.stringify([row, detail]),
              ...relevant.map((p) => p.text),
            ].some((field) =>
              quantities(plainNumbers(field)).some((other) =>
                sameValue(value, other),
              ),
            ),
        );
      return [
        quote(
          JSON.stringify({
            type: itemTypes[row.kind],
            title,
            excerpt,
            authors,
            year,
            outputGroup,
            ...(row.kind === 'OUTPUT' &&
              row.pdfAvailable !== undefined && {
                fullText: passages.length
                  ? 'was read for this answer; the passages found follow'
                  : row.pdfAvailable
                    ? 'available to this user'
                    : 'not available to this user',
              }),
          }),
        ),
        ...(unread
          ? [quote('ResearchOS read no page of this item for this answer.')]
          : skipped.includes(ref)
            ? [quote(NOT_READ)]
            : []),
        ...(detail ? [quote(JSON.stringify(detail))] : []),
        ...(located && !short ? relevant : passages).map(paged),
      ];
    });
    for (const { refs: listed, complete, skipped, filters } of evidence.lists ??
      []) {
      const uses = refs.some((ref) => listed.includes(ref));
      // “No paper is by this person” rests on a list that it cannot cite.
      if (!uses && complete && own.length)
        quotes.push({
          work: 0,
          title: 'ResearchOS list that this claim does not cite',
          quote: JSON.stringify({
            coverage:
              'keyword' in filters && filters.keyword
                ? 'All matches of the keyword as one exact phrase in a catalogue field. Items that have its words apart, or only in a PDF, are not covered.'
                : 'Complete. Nothing else that this user can see matches these filters.',
            filters,
            items: listed.flatMap((ref) => {
              const row = evidence.sources[ref - 1];
              return row
                ? [{ title: row.title, year: row.year, authors: row.authors }]
                : [];
            }),
          }),
        });
      if (uses)
        quotes.push({
          work: 0,
          title: 'ResearchOS list',
          quote: JSON.stringify({
            coverage: complete
              ? 'Complete. Nothing else that this user can see matches these filters.'
              : `Shows only ${listed.length} items. The total number is not known. ${partOf(skipped ? {} : filters)}`,
            filters,
            items: listed.flatMap((ref) => {
              const row = evidence.sources[ref - 1];
              return row
                ? [
                    {
                      title: row.title,
                      year: row.year,
                      authors: row.authors,
                      outputGroup: row.outputGroup,
                      excerpt: row.excerpt.slice(0, limits.listExcerptChars),
                      // “Echo Lab is the largest” needs the size of each lab.
                      ...plainFields(evidence.details.get(ref)),
                      ...namedLists(evidence.details.get(ref)),
                    },
                  ]
                : [];
            }),
          }),
        });
    }
    for (const total of totals)
      quotes.push({
        work: 0,
        title: 'ResearchOS catalogue totals',
        quote: JSON.stringify({
          ...total,
          covers:
            'everything of this unit that this user can see in ResearchOS and that fits the fields above. Papers are published articles, also called publications.',
        }),
      });
    for (const { text: calculation, measures, inputs, steps } of calculated)
      quotes.push({
        work: 0,
        title: 'Calculation done by ResearchOS',
        quote: JSON.stringify({
          calculation,
          measures,
          ...(steps.length && {
            steps: steps.map((step) => Number(step.toPrecision(6))),
          }),
          inputs: inputs.map(({ text, origin, note }) => ({
            number: text,
            from: origins[origin],
            ...(note && { note }),
          })),
        }),
      });
    for (const said of new Set(
      calculated.flatMap(({ userText }) => userText ?? []),
    ))
      quotes.push({
        work: 0,
        title: 'Messages from the user, source of any number the user supplied',
        quote: said,
      });
    if (evidence.draft)
      quotes.push({
        work: 0,
        title: 'Draft record shown to the user, not saved',
        quote: JSON.stringify(evidence.draft),
      });
    if (!own.length && evidence.sources.length)
      quotes.push({
        work: 0,
        title: 'ResearchOS search results shown to the user',
        quote: JSON.stringify({ resultCount: evidence.sources.length }),
      });
    // “Yes.” asserts what the question says. An opening of up to three words
    // before the first stop is such a reply in any language.
    const opening = /^[\s*_>-]*([^\p{N}.,:;!—–\n[]+)[.,:;!—–]/u.exec(
      claim,
    )?.[1];
    const reply =
      !claims.length &&
      claim === found[0].text &&
      question.trim() &&
      opening &&
      opening.trim().split(/\s+/u).length <= 3 &&
      !evidence.sources.some(({ title }) => words(title) === words(opening));
    claims.push({
      ...(reply && { question: question.slice(0, limits.claimChars) }),
      text: (
        (header ? header.replace(referenceRun, ' ') + '\n' : '') +
        claim.replace(referenceRun, ' ')
      )
        .replace(/[^\S\n]+/gu, ' ')
        .trim(),
      evidence: quotes,
    });
  }
  return claims;
}

const listMarker = /^\s*(?:[-*•>]|\d{1,2}[.)])\s+/u;
const plainSentence = (text: string) =>
  text
    .replace(listMarker, '')
    // Notes are often pasted in quotation marks.
    .replace(/^[\s"“”«»]+|[\s.!?;…"“”«»]+$/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .toLowerCase();

// Joins hard-wrapped lines, so that a line break cannot cut off a condition.
// Quick notes often start a sentence in lower case. The segmenter keeps those
// together, because “approx. twenty” looks the same. Split only between parts
// that are long enough to be sentences.
// A very short last word, such as “sp.” or “vd.”, is probably an abbreviation.
const abbreviated =
  /(?:^|[^\p{L}])(?:\p{L}{1,2}|(?:\p{L}+\.)+\p{L}+|approx|etc|resp|incl|excl|spp|fig|tab|max|min|avg|est)\.$/iu;
function looseSentences(line: string) {
  const parts = [''];
  for (const piece of line.split(/(?<=[\p{L}\p{N}%)][.!?]\s+)(?=\p{Ll})/u)) {
    const last = parts.at(-1)!.trimEnd();
    const long = (text: string) => text.trim().split(/\s+/).length >= 3;
    if (last && long(last) && long(piece) && !abbreviated.test(last))
      parts.push(piece);
    else parts.push(parts.pop() + piece);
  }
  return parts;
}

function noteSentences(note: string) {
  const blocks: string[] = [];
  let open = false;
  for (const line of note.split(/\r?\n/)) {
    if (open && line.trim() && !listMarker.test(line))
      blocks.push(blocks.pop() + ' ' + line.trim());
    else blocks.push(line);
    open = !!line.trim() && !/[.!?:;…]\s*$/u.test(line);
  }
  return blocks.flatMap(sentences).flatMap(looseSentences);
}

/**
 * Finds text copied from the user's own notes as complete sentences. A label
 * such as “Our result:” may be left out. This proves only where the words come
 * from. The verifier must still compare them with the full notes, because a
 * heading, a negation or a later correction can change what they mean.
 */
export function quotesNotes(notes: readonly string[], text: string) {
  const known = notes
    .flatMap(noteSentences)
    .flatMap((line) => {
      const label = /:\s+/u.exec(line);
      return label ? [line, line.slice(label.index + label[0].length)] : [line];
    })
    .map(plainSentence)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  let rest = plainSentence(text);
  if (!rest) return false;
  while (rest) {
    const match = known.find(
      (line) =>
        rest.startsWith(line) &&
        /^[.!?;,…"“”«»]*(?:\s|$)/u.test(rest.slice(line.length)),
    );
    if (!match) return false;
    rest = plainSentence(
      rest.slice(match.length).replace(/^[.!?;,…"“”«»]+/u, ''),
    );
  }
  return true;
}

/**
 * The user's own sentences behind a reworded result: the shortest run that has
 * all of its numbers and no other ones, not even a small one, because the draft
 * may have left out a wrong total on purpose. Without a distinctive number there
 * is no way to find them without judging meaning.
 */
export function noteExcerpt(notes: readonly string[], text: string) {
  const numbers = (value: string) => quantities(plainNumbers(value));
  const wanted = numbers(text);
  if (wanted.every(smallCount)) return;
  const has = (all: Quantity[], value: Quantity) =>
    all.some(
      (other) => sameValue(value, other) && value.percent === other.percent,
    );
  let best: string | undefined;
  for (const note of notes) {
    const lines = noteSentences(note).map((line) =>
      line.replace(listMarker, '').trim(),
    );
    for (const [from, line] of lines.entries()) {
      // “Make a record: we labelled …” starts with an instruction. A later
      // label such as “Target:” belongs to the note.
      const label = /:\s+/u.exec(line);
      const start =
        label && !from && !numbers(line.slice(0, label.index)).length
          ? line.slice(label.index + label[0].length)
          : line;
      let run = '';
      for (const [i, next] of [start, ...lines.slice(from + 1)].entries()) {
        if (next)
          run += (i && run ? (/[.!?;,…]$/u.test(run) ? ' ' : '; ') : '') + next;
        const found = numbers(run);
        if (found.some((value) => !has(wanted, value))) break;
        if (!wanted.every((value) => has(found, value))) continue;
        if (!/[?？]/u.test(run) && (!best || run.length < best.length))
          best = run;
        break;
      }
    }
  }
  return best;
}

// Adds the works that were read to each line that names none.
export function withReferences(text: string, refs: readonly number[]) {
  if (!refs.length || refs.length > limits.pdfWorks) return;
  const suffix = refs.map((ref) => ` [${ref}]`).join('');
  return text
    .split('\n')
    .map((line) =>
      line.trim() && !refsIn(line).length ? line.trimEnd() + suffix : line,
    )
    .join('\n');
}

// Every number of the text occurs in the notes, or is a small count.
export function numbersIn(notes: string, text: string, small = true) {
  const known = quantities(plainNumbers(notes));
  return quantities(plainNumbers(text)).every(
    (value) =>
      (small && smallCount(value)) ||
      known.some(
        (other) => sameValue(value, other) && value.percent === other.percent,
      ),
  );
}

// Used where uncited prose may not appear at all, next to a proposed draft.
export function fullyCited(text: string) {
  const found = [...statements(text)];
  return found.length > 0 && found.every(({ refs }) => refs.length > 0);
}

// The wording of a statement without references, list markers and markup.
const wordingOf = (text: string) =>
  words(
    plainNumbers(expandPages(text))
      .replace(referenceRun, ' ')
      .replace(/^[ \t]*(?:#{1,6}[ \t]+)?(?:\*\*)?\d{1,2}[.)][ \t]+/u, ''),
  );

/** Where a statement stands in the text. Undefined if that is not certain. */
function locate(
  lines: readonly string[],
  statement: string,
): { line: number; from: number; to: number; end?: number } | undefined {
  const all = lines.join('\n');
  for (const found of all.matchAll(codeBlock))
    if (wordingOf(blockText(found[1])) === wordingOf(statement)) {
      const line = all.slice(0, found.index).split('\n').length - 1;
      const end = line + found[0].split('\n').length - 1;
      return { line, from: 0, to: lines[end].length, end };
    }
  // A table row is checked together with its header.
  const target = wordingOf(statement.split('\n').at(-1)!);
  if (!target.trim()) return;
  for (const [line, text] of lines.entries()) {
    if (lines[line + 1]?.includes('|') && divider.test(lines[line + 1]))
      continue;
    if (cells(text)) {
      const row = text.replace(/^(\s*\|?\s*)\d+(?=\s*\|)/u, '$1');
      if (wordingOf(text) === target || wordingOf(row) === target)
        return { line, from: 0, to: text.length };
      continue;
    }
    const parts = sentences(text);
    let from = 0;
    for (const [i, part] of parts.entries()) {
      let to = from;
      for (const next of parts.slice(i)) {
        to += next.length;
        const wording = wordingOf(text.slice(from, to));
        if (wording === target) {
          // “A fact. [1] Another fact.” keeps the reference with the first.
          const lead = leadingRun.exec(text.slice(to));
          return { line, from, to: to + (lead?.[0].length ?? 0) };
        }
        if (wording.length > target.length) break;
      }
      from += part.length;
    }
  }
}

/**
 * The part of a text before its first unsupported statement. What follows may
 * depend on it, so it goes too. Undefined unless the claims of that part are
 * exactly the ones that were found to be supported.
 */
export function supportedStart(
  text: string,
  evidence: CitationEvidence,
  claims: readonly ClaimToCheck[],
  rejected: readonly ClaimToCheck[],
) {
  const passed = claims.slice(
    0,
    claims.findIndex((claim) => rejected.includes(claim)),
  );
  if (!passed.length) return;
  const wanted = JSON.stringify(passed);
  const ends = text.matchAll(/\[\d+\](?:[.!?…)*_"”»]|[ \t]*\|)*(?=\s|$)/gu);
  return [...ends]
    .map(({ 0: end, index }) => text.slice(0, index + end.length))
    .findLast(
      (part) =>
        fullyCited(part) &&
        !citationIssue(part, evidence) &&
        JSON.stringify(claimsToVerify(part, evidence, true)) === wanted,
    );
}

/** The text without one statement, or undefined if it cannot be found. */
export function withoutStatement(text: string, statement: string) {
  const lines = text.split(/\r?\n/);
  const place = locate(lines, statement);
  if (!place) return;
  const { line, from } = place;
  if (place.end !== undefined) {
    const next = lines.slice(place.end + 1).findIndex((row) => row.trim());
    const cites = next >= 0 && onlyRefs(lines[place.end + 1 + next]);
    const before = lines.slice(0, line).findLast((row) => row.trim()) ?? '';
    // “The entry:” would promise something that is gone.
    if (
      /[:：]\s*$/u.test(before.replace(referenceRun, ' ').replace(/[*_]/gu, ''))
    )
      return;
    lines.splice(line, place.end - line + 1 + (cites ? next + 1 : 0));
    return lines
      .join('\n')
      .replace(/\n{3,}/gu, '\n\n')
      .trim();
  }
  // What follows a lead line or a parent item would mean something else alone.
  const indent = (row = '') => /^\s*/u.exec(row)![0].length;
  const next = lines.slice(line + 1).find((row) => row.trim());
  if (
    /[:：]\s*$/u.test(
      lines[line].slice(from).replace(referenceRun, ' ').replace(/[*_]/gu, ''),
    ) ||
    (next && !cells(next) && indent(next) > indent(lines[line]))
  )
    return;
  // The next sentences may refer to this one (“They”, “Bài này”).
  const rest = cells(lines[line]) ? '' : lines[line].slice(0, from);
  if (/[\p{L}\p{N}]/u.test(rest.replace(/^\s*\d{1,2}[.)]\s*/u, '')))
    lines[line] = rest;
  else lines.splice(line, 1);
  return (
    lines
      // A table without rows says nothing.
      .filter((row, i) => {
        const at = divider.test(row) && row.includes('|') ? i : i + 1;
        const table = lines[at]?.includes('|') && divider.test(lines[at]);
        return !table || !!lines[at + 1]?.trim();
      })
      .join('\n')
      .replace(/\n{3,}/gu, '\n\n')
      .trim()
  );
}

/**
 * Adds the sources of a calculation to a statement that gives its result
 * without any reference. The app knows them, so nobody has to guess.
 */
export function citeCalculations(
  text: string,
  evidence: CitationEvidence,
  question = '',
) {
  let result = text;
  for (let i = 0; i < limits.calculations; i++) {
    const place: ConflictPlace = {};
    if (
      citationConflict(result, evidence, [], question, place) !==
        'missing_citation' ||
      !place.statement
    )
      break;
    const basis = statedIn(
      place.statement,
      quantities(plainNumbers(place.statement)),
      evidence.calculations,
    ).flatMap((item) => item.basis.flat());
    const lines = result.split(/\r?\n/);
    const at = basis.length ? locate(lines, place.statement) : undefined;
    if (!at) break;
    if (at.end !== undefined) {
      // A reference next to the closing fence would keep the block open.
      lines.splice(
        at.end + 1,
        0,
        [...new Set(basis)].map((ref) => `[${ref}]`).join(' '),
      );
      result = lines.join('\n');
      continue;
    }
    const line = lines[at.line];
    // Before the full stop, or inside the last cell of a table row.
    const end = cells(line) ? /\s*\|?\s*$/u : /[.!?。…]*\s*$/u;
    const before = line.slice(0, at.to);
    const cut = end.exec(before)!.index;
    lines[at.line] =
      line.slice(0, cut) +
      [...new Set(basis)].map((ref) => ` [${ref}]`).join('') +
      line.slice(cut);
    result = lines.join('\n');
  }
  return result;
}

/** Something that remains must still rest on a source. */
export const citesSource = (text: string) =>
  [...statements(text)].some(({ refs }) => refs.length > 0);
