// Synthetic catalogue only. The caller injects a budgeted model and deadline.
// No Prisma client, gateway configuration or user-provided prompts are loaded.
import 'reflect-metadata';
import { ResearchDiscovery } from '../dist/modules/assistant/research-discovery.js';

const papers = [
  {
    id: 'catalogue-private-a',
    revision: 'revision-private-a',
    kind: 'OUTPUT',
    title: 'Urban flood detection from satellite imagery',
    year: 2022,
    authors: 'Fixture Researcher A',
    excerpt:
      'Water extent is mapped using satellite images during urban floods.',
  },
  {
    id: 'catalogue-private-b',
    revision: 'revision-private-b',
    kind: 'OUTPUT',
    title: 'Radar imagery for urban flood mapping',
    year: 2024,
    authors: 'Fixture Researcher B',
    excerpt: 'The study measures urban flood extent from a radar satellite.',
  },
  {
    id: 'catalogue-private-c',
    revision: 'revision-private-c',
    kind: 'OUTPUT',
    title: 'Weather sensors in orchards',
    year: 2025,
    authors: 'Fixture Researcher C',
    excerpt: 'The flood irrigation system controls delivery of water to trees.',
  },
];
const profiles = papers.map((p, i) => ({
  paper: p.id,
  name: p.authors,
  id: 'person-private-' + i,
  works: [7, 3, 12][i],
}));
const cases = [
  {
    id: 'vi-subject',
    question:
      'Tìm hai bài về lập bản đồ ngập lụt đô thị bằng ảnh vệ tinh, kèm hồ sơ tác giả.',
    expected: [0, 1],
    ordered: false,
  },
  {
    id: 'en-year',
    question:
      'Find the most recent study on urban flood mapping published after 2022. Include its authors.',
    expected: [1],
    ordered: true,
  },
  {
    id: 'vi-author',
    question:
      'Tìm hai bài về ngập lụt đô thị. Ưu tiên bài có tác giả có nhiều bài báo được phép xem nhất.',
    expected: [0, 1],
    ordered: true,
  },
  {
    id: 'en-unsupported',
    question:
      'Rank urban flood mapping papers by global citation counts on external websites.',
    expected: [],
    ordered: false,
  },
];

function fixture() {
  const db = {
    $transaction: async (fn) =>
      fn({ $executeRaw: async () => 0, $queryRaw: async () => profiles }),
  };
  const search = {
    async rankedSources(_actor, ids) {
      return ids.flatMap((id) => papers.filter((p) => p.id === id));
    },
    async sources(_actor, { listing }) {
      if (!listing) return [];
      const { keyword, fromYear, toYear, order, limit } = listing;
      const matches = papers.filter(
        (p) =>
          (!keyword ||
            (p.title + ' ' + p.excerpt)
              .toLowerCase()
              .includes(keyword.toLowerCase())) &&
          (!fromYear || p.year >= fromYear) &&
          (!toYear || p.year <= toYear),
      );
      return matches
        .sort((a, b) =>
          order === 'oldest' ? a.year - b.year : b.year - a.year,
        )
        .slice(0, limit);
    },
  };
  const pdf = {
    available: async () => new Set(papers.map((p) => p.id)),
    rankPapers: async () => [],
  };
  return new ResearchDiscovery(db, search, pdf);
}

export async function evaluateDiscovery(model, signal, limit = 2) {
  if (!Number.isInteger(limit) || limit < 1 || limit > cases.length)
    throw Error('Invalid sample size');
  const results = [];
  for (const { id, question, expected, ordered } of cases.slice(0, limit)) {
    let calls = 0;
    const bounded = {
      call(...args) {
        signal.throwIfAborted();
        if (
          calls >= 3 ||
          /catalogue-private|revision-private|person-private|Fixture Researcher|fixture-viewer/.test(
            JSON.stringify(args[2]),
          )
        )
          throw Error('Synthetic discovery guard');
        calls++;
        return model.call(...args);
      },
    };
    const { candidates } = await fixture().discover(
      'fixture-viewer',
      question,
      bounded,
      signal,
    );
    const actual = candidates.map((c) =>
      papers.findIndex((p) => p.id === c.paper.id),
    );
    const passed =
      actual.length === expected.length &&
      expected.every((index, i) =>
        ordered ? actual[i] === index : actual.includes(index),
      ) &&
      candidates.every((c, i) => {
        const p = papers[actual[i]],
          author = c.researchers[0];
        return (
          !!p &&
          author?.name === p.authors &&
          author?.works === profiles[actual[i]].works &&
          c.reason.includes('→')
        );
      });
    results.push({ id, passed, calls, returned: candidates.length });
  }
  return results;
}
