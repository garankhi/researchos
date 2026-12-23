// Synthetic catalogue only. Keys here are test labels, never model inputs.
import 'reflect-metadata';
import { ResearchDiscovery } from '../dist/modules/assistant/research-discovery.js';

export const viewer = 'private-fixture-viewer';
const papers = [
  [
    'triage',
    2024,
    true,
    'Artificial intelligence in clinical triage',
    'AI models predict patient priority using clinical measurements.',
  ],
  [
    'vision',
    2021,
    true,
    'Crop monitoring with artificial intelligence',
    'Neural networks identify crop diseases in aerial imagery.',
  ],
  [
    'survey',
    2025,
    false,
    'Artificial intelligence in education',
    'This AI survey compares classroom interventions.',
  ],
  [
    'noise',
    2024,
    true,
    'Rainfall measurements on a coastal plain',
    'Mechanical gauges measure annual rainfall.',
  ],
  [
    'flood',
    2023,
    true,
    'Urban flood mapping with satellite images',
    'Radar imagery reveals urban flooding during storms.',
  ],
  [
    'past',
    2019,
    true,
    'Satellite imagery for urban flood detection',
    'Satellite images document flooding in urban areas.',
  ],
  [
    'coral',
    2020,
    true,
    'Phục hồi rạn san hô',
    'Nghiên cứu thử nghiệm phục hồi san hô bằng ghép cành.',
  ],
  [
    'solar',
    2022,
    true,
    'Thermal inspection of photovoltaic modules',
    'Infrared cameras locate defects in solar panels.',
  ],
  [
    'hidden',
    2025,
    true,
    'PrivateCanary artificial intelligence in clinics',
    'Access denied.',
  ],
].map(([key, year, pdf, title, excerpt], i) => ({
  key,
  pdf,
  source: {
    kind: 'OUTPUT',
    id: 'a1000000-ffff-4fff-8fff-' + String(i + 1).padStart(12, '0'),
    revision: 'a2000000-ffff-4fff-8fff-' + String(i + 1).padStart(12, '0'),
    year,
    title,
    excerpt,
    authors: 'SyntheticAuthor ' + i,
  },
}));

export const cases = [
  {
    id: 'vi-chat',
    question:
      'Tìm các bài báo về trí tuệ nhân tạo có PDF trong hệ thống, xếp hạng theo mức độ liên quan và cho tôi biết tác giả của từng bài.',
    expected: ['triage', 'vision'],
    hasPdf: true,
  },
  {
    id: 'en-period',
    question:
      'Rank studies on satellite mapping of urban floods published after 2020 by relevance. Only include papers with a readable PDF and show their authors.',
    expected: ['flood'],
    fromYear: 2021,
    hasPdf: true,
  },
  {
    id: 'vi-no-vectors',
    question:
      'Tìm và xếp hạng các bài báo về phát hiện lỗi tấm pin mặt trời theo độ liên quan, kèm tác giả.',
    expected: ['solar'],
    vectors: false,
  },
  {
    id: 'en-no-pdf',
    question:
      'Rank the most relevant artificial intelligence papers without an accessible PDF and show their authors.',
    expected: ['survey'],
    hasPdf: false,
  },
  {
    id: 'vi-chronology',
    question:
      'Tìm các bài có PDF về ngập lụt đô thị qua ảnh vệ tinh. Xếp từ cũ nhất và nêu tác giả từng bài.',
    expected: ['past', 'flood'],
    order: 'oldest',
    hasPdf: true,
  },
  {
    id: 'en-cross-language',
    question:
      'Rank relevant coral reef restoration papers with a PDF and include the authors.',
    expected: ['coral'],
    hasPdf: true,
  },
  {
    id: 'vi-author',
    question:
      'Tìm bài về trí tuệ nhân tạo có PDF, ưu tiên bài có tác giả có nhiều công bố được phép xem nhất.',
    expected: ['vision', 'triage'],
    order: 'authorWorks',
    hasPdf: true,
  },
  {
    id: 'en-absent',
    question:
      'Rank articles on lunar geochemistry by relevance, only if they have a PDF. Include authors.',
    expected: [],
    hasPdf: true,
  },
];

export function fixture(test) {
  const visible = papers.filter((p) => p.key !== 'hidden');
  const eligible = (actor, filter = {}) => {
    if (actor !== viewer) throw Error('actor');
    return visible.filter(
      ({ pdf, source: { year } }) =>
        (filter.fromYear == null || year >= filter.fromYear) &&
        (filter.toYear == null || year <= filter.toYear) &&
        (filter.hasPdf == null || pdf === filter.hasPdf),
    );
  };
  const search = {
    async rankedSources(actor, ids, filter) {
      const items = new Map(
        eligible(actor, filter).map(({ source }) => [source.id, source]),
      );
      return ids.map((id) => items.get(id)).filter(Boolean);
    },
    async sources(actor, plan) {
      if (plan.scope === 'ranked')
        return this.rankedSources(actor, plan.ids, plan);
      if (!['list', 'research'].includes(plan.scope)) return [];
      const filter = plan.listing;
      const query = (filter?.keyword ?? plan.q ?? '').toLowerCase();
      return eligible(actor, filter)
        .map((p) => p.source)
        .filter((p) =>
          (p.title + ' ' + p.excerpt).toLowerCase().includes(query),
        )
        .sort((a, b) =>
          filter?.order === 'oldest' ? a.year - b.year : b.year - a.year,
        )
        .slice(0, filter?.limit ?? 6);
    },
  };
  const pdf = {
    async available(actor, rows) {
      const ids = new Set(rows.map((r) => r.id));
      return new Set(
        eligible(actor, { hasPdf: true })
          .map((p) => p.source.id)
          .filter((id) => ids.has(id)),
      );
    },
    // A deliberately noisy fixed shortlist exercises fusion and reranking.
    // This does not measure embedding quality or call an embedding service.
    async rankPapers(actor, _question, _signal, filter) {
      return test.vectors === false
        ? []
        : eligible(actor, filter)
            .filter((p) => p.pdf)
            .map((p) => p.source.id);
    },
  };
  const profiles = visible.map(({ source }, i) => ({
    paper: source.id,
    id: 'a3000000-ffff-4fff-8fff-' + String(i + 1).padStart(12, '0'),
    name: source.authors,
    works: i + 1,
  }));
  const db = {
    $transaction: async (fn) =>
      fn({ $executeRaw: async () => 0, $queryRaw: async () => profiles }),
  };
  return { search, pdf, discovery: new ResearchDiscovery(db, search, pdf) };
}

export function labels(ids) {
  return ids.map((id) => papers.find((paper) => paper.source.id === id)?.key);
}

export function grade(test, snapshot) {
  const plan = snapshot?.plan;
  if (plan?.scope !== 'ranked') return ['scope'];
  const errors = [];
  for (const field of ['fromYear', 'toYear', 'hasPdf', 'order']) {
    const expected = test[field] ?? (field === 'order' ? 'relevance' : null);
    if (plan[field] !== expected) errors.push(field);
  }
  const actual = labels(plan.ids);
  if (
    actual.length !== test.expected.length ||
    test.expected.some((key, i) =>
      test.order ? actual[i] !== key : !actual.includes(key),
    )
  )
    errors.push('results');
  if (test.expected.length ? snapshot.notice : snapshot.notice !== 'empty')
    errors.push('notice');
  return errors;
}
