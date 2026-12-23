// Synthetic catalogue only. The real search coordinator, ranking and agent
// run against local stand-ins for visibility, lexical search and file storage.
// No Prisma connection, SQL semantics or embeddings are measured here.
import 'reflect-metadata';
import { createHash } from 'node:crypto';
import { normalizeArticleDoi } from '@researchos/publication-metadata';
import { AssistantSearch } from '../../dist/modules/assistant/assistant-search.js';
import { ResearchDiscovery } from '../../dist/modules/assistant/research-discovery.js';
import { passageHash } from '../../dist/modules/assistant/assistant-pdf.js';
import { limits } from '../../dist/modules/assistant/assistant-limits.js';
import { catalogue } from './fixtures.mjs';

const kind = {
  research: 'OUTPUT',
  people: 'PROFILE',
  group: 'GROUP',
  opportunity: 'OPPORTUNITY',
  project: 'PROJECT',
  papers: 'OUTPUT',
  groups: 'GROUP',
  opportunities: 'OPPORTUNITY',
  projects: 'PROJECT',
  records: 'RECORD',
};
const uuid = (i) => 'c1900000-0000-4000-8000-' + String(i).padStart(12, '0');
const items = catalogue.map((c, i) => ({
  ...c,
  key: c.id,
  id: uuid(i + 1),
  revision: uuid(catalogue.length + i + 1),
  fileId: uuid(catalogue.length * 2 + i + 1),
  extraction: uuid(catalogue.length * 3 + i + 1),
}));
const labels = new Map(items.map((i) => [i.id, i.key]));
export const label = (id) => labels.get(id);

function source(item) {
  const { id, title, excerpt, kind, authors, year, revision, detail } = item;
  return {
    id,
    title,
    // Like the labelled summary of a posting. Search uses the plain body.
    excerpt:
      kind === 'OPPORTUNITY'
        ? [
            'Status: ' + detail.status,
            'Lab: ' + detail.groupName,
            'Expected role: ' + detail.expectedRole,
            'Required expertise: ' + detail.expertiseTags.join(', '),
          ].join(' · ')
        : excerpt,
    kind,
    ...(kind === 'OUTPUT' && {
      revision,
      year,
      authors,
      outputGroup: detail.outputGroup ?? undefined,
    }),
    ...(kind === 'OPPORTUNITY' && { outputGroup: detail.groupName }),
  };
}
function words(text) {
  return (
    text
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}
// Like websearch_to_tsquery('simple'): whole words without stemming, all of
// them required unless joined by “or”. Returns the number of matching words.
function fullText(query, text) {
  const tokens = new Set(words(text));
  let best = 0;
  let any = 0;
  for (const part of query.split(/\s+or\s+/iu)) {
    const excluded = [...part.matchAll(/(?:^|\s)-(\S+)/gu)].flatMap(([, w]) =>
      words(w),
    );
    const phrases = [...part.matchAll(/"([^"]+)"/gu)].map(([, p]) => words(p));
    const terms = words(part.replace(/(^|\s)-\S+/gu, '$1'));
    const line = ` ${words(text).join(' ')} `;
    if (
      !terms.length ||
      !terms.every((term) => tokens.has(term)) ||
      excluded.some((term) => tokens.has(term)) ||
      !phrases.every((phrase) => line.includes(` ${phrase.join(' ')} `))
    )
      continue;
    any += 1;
    best = Math.max(best, terms.length);
  }
  return Math.max(any, best);
}
const contains = (query, ...texts) =>
  texts.some((text) =>
    (text ?? '').toLowerCase().includes(query.trim().toLowerCase()),
  );
// Lists and counts match a keyword from the start of a word.
const hasKeyword = (query, ...texts) => {
  const start = new RegExp(
    '(^|[^0-9a-zß-ɏḁ-ỿ])' +
      query
        .trim()
        .toLowerCase()
        .replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'),
    'u',
  );
  return texts.some((text) =>
    [text ?? '', (text ?? '').replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')].some(
      (part) => start.test(part.toLowerCase()),
    ),
  );
};
const searchRank = (query, item) => {
  const q = query?.trim() ?? '';
  const doi = normalizeArticleDoi(q);
  if (doi) return Number(doi === item.detail.doi);
  return (
    fullText(q, searchableMetadata(item)) || Number(contains(q, item.title))
  );
};
// Production search also covers indexed PDFs that the actor may open.
const pdfRank = (query, item) =>
  fullText(query ?? '', item.pages.map(({ text }) => text).join(' '));
// Lists match the keyword as one phrase in a single field.
const listed = (query, item) => {
  const q = query?.trim() ?? '';
  if (!q) return true;
  const doi = item.kind === 'OUTPUT' && normalizeArticleDoi(q);
  if (doi) return doi === item.detail.doi;
  const { detail, title, excerpt, authors, year } = item;
  if (item.kind === 'RECORD') return hasKeyword(q, title, detail.claim);
  return hasKeyword(
    q,
    title,
    excerpt,
    ...(item.kind === 'OUTPUT'
      ? [
          detail.venue,
          detail.publisher,
          authors,
          detail.outputGroup,
          String(year),
          ...detail.topics,
          // A part of an identifier, such as “.2025”.
          ...(/^(?:[./]|10\.\d{4})\S*\d/u.test(q) ? [detail.doi] : []),
        ]
      : item.kind === 'GROUP'
        ? [detail.directions.join(', ')]
        : item.kind === 'OPPORTUNITY'
          ? [detail.groupName]
          : []),
  );
};
const authors = (item) => item.authors?.split(/,\s*/) ?? [];

// Index only catalogue metadata. Full text, private record fields and nested
// group projects/opportunities must still go through their own access checks.
// The production index holds the title, body and names of an item only.
function searchableMetadata({ title, excerpt, authors, detail }) {
  return [title, excerpt, authors, detail.claim, detail.finding].join(' ');
}

export function unsupported() {
  return Object.assign(
    Error('SQL aggregation is unavailable in this harness'),
    {
      code: 'unsupported',
    },
  );
}

// Counts the same fixtures by the rules of AssistantAnalytics. The fixtures
// list no project members, work types or community links, so a question that
// needs them stays unsupported instead of passing as a zero count.
function analyticsFor(visible) {
  const metricKind = {
    ...kind,
    outputs: 'OUTPUT',
    people: 'PROFILE',
    records: 'RECORD',
  };
  return {
    async run(_, p) {
      if (p.activeProject || ['researcher', 'type'].includes(p.groupBy))
        throw unsupported();
      const type = metricKind[p.metric];
      const works = type === 'OUTPUT';
      if (
        (!works && (p.authorName || ['author', 'year'].includes(p.groupBy))) ||
        (!works && type !== 'PROJECT' && (p.groupName || p.groupBy === 'group'))
      )
        throw unsupported();
      const same = (a, b) => a.toLowerCase() === b.toLowerCase();
      const listedAs = (type, name) =>
        visible.find((i) => i.kind === type && same(i.title, name));
      const labOf = (i) => i.detail.outputGroup ?? i.detail.groupName;
      const matched = visible.filter(
        (i) =>
          i.kind === type &&
          (!p.keyword ||
            hasKeyword(
              p.keyword,
              i.title,
              type === 'RECORD' ? i.detail.claim : i.excerpt,
              ...(works
                ? [i.detail.venue, i.detail.publisher, ...i.detail.topics]
                : []),
            )) &&
          (!works ||
            ((p.fromYear == null || i.year >= p.fromYear) &&
              (p.toYear == null || i.year <= p.toYear))) &&
          (!p.authorName ||
            (listedAs('PROFILE', p.authorName) &&
              authors(i).some((name) => same(name, p.authorName)))) &&
          (!p.groupName ||
            (listedAs('GROUP', p.groupName) &&
              same(labOf(i) ?? '', p.groupName))),
      );
      const buckets = new Map();
      for (const i of matched) {
        const refs =
          p.groupBy === 'author'
            ? authors(i)
                .filter((name) => !p.authorName || same(name, p.authorName))
                .map((name) => listedAs('PROFILE', name))
                .filter(Boolean)
            : p.groupBy === 'group'
              ? [listedAs('GROUP', labOf(i) ?? '')].filter(Boolean)
              : [{ title: p.groupBy === 'year' ? String(i.year) : '' }];
        for (const ref of refs) {
          const bucket = buckets.get(ref.title) ?? { ref, items: [] };
          bucket.items.push(i);
          buckets.set(ref.title, bucket);
        }
      }
      const kept = [...buckets.values()].filter(
        ({ items }) => items.length >= p.minimum,
      );
      const counted = [...new Set(kept.flatMap(({ items }) => items))];
      const everything =
        p.groupBy !== 'none' && p.minimum === 1 && !p.activeProject;
      return {
        total: everything ? matched.length : counted.length,
        ...(everything && { ungrouped: matched.length - counted.length }),
        groupCount: p.groupBy === 'none' ? 0 : kept.length,
        rows:
          p.groupBy === 'none'
            ? []
            : kept
                .map(({ ref, items }) => ({
                  label: ref.title,
                  count: items.length,
                  ...(ref.id && {
                    kind: ref.kind === 'PROFILE' ? 'RESEARCHER' : ref.kind,
                    id: ref.id,
                  }),
                }))
                .sort((a, b) =>
                  p.groupBy === 'year'
                    ? b.label.localeCompare(a.label)
                    : b.count - a.count || a.label.localeCompare(b.label),
                )
                .slice(0, p.limit),
        sources: counted
          .sort((a, b) => a.id.localeCompare(b.id))
          .slice(0, limits.analyticsSamples)
          .map(({ id, title, kind }) => ({
            id,
            title,
            kind:
              kind === 'PROFILE'
                ? 'RESEARCHER'
                : kind === 'RECORD'
                  ? 'RESEARCH_RECORD'
                  : kind,
            excerpt: '',
          })),
      };
    },
  };
}

export function servicesFor({ actor, revoked, revokedPdf }) {
  if (!['owner', 'viewer'].includes(actor))
    throw Error('unknown fixture actor');
  const visible = items.filter(
    (i) =>
      !revoked.has(i.key) && (actor === 'owner' || i.access !== 'restricted'),
  );
  const hasPdf = (i) =>
    Boolean(
      i.pages?.length &&
      !revokedPdf.has(i.key) &&
      (actor === 'owner' || i.pdfAccess !== 'restricted'),
    );
  const find = (type, q, filter = {}) =>
    visible.filter(
      (i) =>
        i.kind === type &&
        (filter.fromYear == null || i.year >= filter.fromYear) &&
        (filter.toYear == null || i.year <= filter.toYear) &&
        (filter.status == null ||
          i.detail.status === filter.status ||
          (i.kind === 'PROJECT' &&
            i.detail.status === 'ACTIVE' &&
            filter.status === 'IN_PROGRESS')) &&
        (filter.hasPdf == null || hasPdf(i) === filter.hasPdf) &&
        (filter.order === 'relevance' ? searchRank(q, i) > 0 : listed(q, i)),
    );
  function select(type, ids) {
    return visible.filter((i) => i.kind === type && ids.includes(i.id));
  }
  const released = async (_, ids) =>
    select('OUTPUT', ids).map((i) => ({
      ...source(i),
      ...i.detail,
      abstract: i.excerpt,
      authors: authors(i),
      projectTitle: i.detail.projectTitle ?? null,
      outputType: 'ARTICLE',
      publicationStatus: 'PUBLISHED',
    }));
  const search = new AssistantSearch(
    {
      async search(_, { q, tab, limit }, { metadataOnly = false } = {}) {
        const direct = visible
          .filter((i) => i.kind === kind[tab] && searchRank(q, i))
          .sort((a, b) => searchRank(q, b) - searchRank(q, a));
        const inPdf =
          kind[tab] === 'OUTPUT' && !metadataOnly && !normalizeArticleDoi(q)
            ? visible
                .filter(
                  (i) =>
                    i.kind === 'OUTPUT' &&
                    hasPdf(i) &&
                    !direct.includes(i) &&
                    pdfRank(q, i),
                )
                .sort((a, b) => pdfRank(q, b) - pdfRank(q, a))
            : [];
        return {
          items: [...direct, ...inPdf].slice(0, limit).map((i) => ({
            entityId: i.id,
            entityType: i.kind === 'PROFILE' ? 'RESEARCHER' : i.kind,
            title: i.title,
            body: i.excerpt,
            authorsText: i.authors,
            revisionId: i.kind === 'OUTPUT' ? i.revision : undefined,
          })),
        };
      },
    },
    {
      async findAll(_, { search: q, limit }) {
        return {
          items: visible
            .filter(
              (i) =>
                i.kind === 'RECORD' && contains(q, i.title, i.detail.claim),
            )
            .slice(0, limit)
            .map((i) => ({ id: i.id, title: i.title, claim: i.detail.claim })),
        };
      },
    },
    { visibleReleaseDetails: released, visibleOutputDetails: released },
    {
      async sources(_, filter, ids) {
        const rows = find(kind[filter.entity], filter.keyword, filter).filter(
          (i) => !ids || ids.includes(i.id),
        );
        const key = (i) =>
          createHash('sha256')
            .update(filter.seed + i.id)
            .digest('hex');
        rows.sort((a, b) =>
          filter.order === 'random'
            ? key(a).localeCompare(key(b))
            : ((a.year ?? 0) - (b.year ?? 0)) *
                (filter.order === 'oldest' ? 1 : -1) ||
              a.id.localeCompare(b.id),
        );
        return rows
          .slice(filter.offset, filter.offset + filter.limit)
          .map((i) =>
            i.kind === 'RECORD'
              ? {
                  id: i.id,
                  title: i.title,
                  excerpt: i.detail.claim ?? '',
                  kind: 'RESEARCH_RECORD',
                }
              : source(i),
          );
      },
    },
  );
  search.groupDetails = async (_, rows) =>
    select(
      'GROUP',
      rows.map((r) => r.id),
    ).map((i) => {
      const linked = (type, row) =>
        visible.some((item) => item.kind === type && item.title === row.title);
      return {
        id: i.id,
        ...i.detail,
        members: visible
          .filter(
            (item) =>
              item.kind === 'PROFILE' && item.detail.groupName === i.title,
          )
          .map(({ title }) => ({ name: title, leads: false })),
        opportunities: i.detail.opportunities.filter((o) =>
          linked('OPPORTUNITY', o),
        ),
        visibleProjects: i.detail.visibleProjects.filter((p) =>
          linked('PROJECT', p),
        ),
      };
    });
  search.projectDetails = async (_, rows) =>
    select(
      'PROJECT',
      rows.map((r) => r.id),
    ).map((i) => ({
      id: i.id,
      title: i.title,
      description: i.excerpt,
      status: i.detail.status,
      groupName: visible.some(
        (g) => g.kind === 'GROUP' && g.title === i.detail.groupName,
      )
        ? i.detail.groupName
        : null,
    }));
  search.recordDetails = async (_, rows) =>
    select(
      'RECORD',
      rows.map((r) => r.id),
    ).map((i) => ({ id: i.id, ...i.detail }));
  const readable = (rows) =>
    visible.filter(
      (i) =>
        hasPdf(i) &&
        rows.some((r) => r.id === i.id && r.revision === i.revision),
    );
  const passages = (rows) =>
    readable(rows).flatMap((i) =>
      i.pages.map(({ page, text }, chunk) => ({
        ...source(i),
        page,
        text,
        chunk: chunk + 1,
        windowStart: 1,
        ocr: false,
        partial: false,
        fileId: i.fileId,
        extraction: i.extraction,
      })),
    );
  const pdf = {
    async available(actor, rows, required) {
      return new Set((await pdf.availableInfo(actor, rows, required)).keys());
    },
    async availableInfo(_, rows, required = []) {
      const current = readable(rows);
      if (required.length) {
        const windows = new Set(passages(rows).map(passageHash));
        if (
          !required.every(
            (row) => row.windowStart === 1 && windows.has(passageHash(row)),
          )
        )
          return new Map();
      }
      return new Map(current.map((i) => [i.id, { pageCount: null }]));
    },
    // Do not pretend that lexical matches came from a vector index.
    async rankPapers() {
      return [];
    },
    async passages(_, rows, q) {
      const terms = new Set(words(q));
      const score = (p) => words(p.text).filter((w) => terms.has(w)).length;
      return passages(rows)
        .sort((a, b) => score(b) - score(a))
        .slice(0, limits.pdfPages);
    },
    async replay(_, rows, hashes) {
      const byHash = new Map(
        passages(rows).map((row) => [passageHash(row), row]),
      );
      return hashes.map((h) => byHash.get(h)).filter(Boolean);
    },
  };
  const papers = visible.filter((i) => i.kind === 'OUTPUT');
  const profiles = visible
    .filter((i) => i.kind === 'PROFILE')
    .flatMap((profile) => {
      const works = papers.filter((p) => authors(p).includes(profile.title));
      return works.map((p) => ({
        paper: p.id,
        id: profile.id,
        name: profile.title,
        works: works.length,
      }));
    });
  const discovery = new ResearchDiscovery(
    {
      $transaction: (fn) =>
        fn({ $executeRaw: async () => 0, $queryRaw: async () => profiles }),
    },
    search,
    pdf,
  );
  return { search, pdf, discovery, analytics: analyticsFor(visible) };
}
