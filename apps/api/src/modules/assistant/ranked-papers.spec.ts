import { describe, it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { AssistantSearch } from './assistant-search.js';
import { AssistantPdf } from './assistant-pdf.js';
import { ResearchDiscovery } from './research-discovery.js';
import {
  decodeSnapshot,
  viewEvidence,
  fingerprint,
  EVIDENCE_PREFIX,
} from './assistant-evidence.js';
import type { PrismaService } from '@researchos/database';
import { fusePapers } from './ranked-papers.js';
const question =
  'Tìm các bài báo về trí tuệ nhân tạo có PDF trong hệ thống, xếp hạng theo mức độ liên quan và cho tôi biết tác giả của từng bài.';
const article = {
  kind: 'OUTPUT',
  id: randomUUID(),
  revision: randomUUID(),
  title: 'Neural networks for crop forecasting',
  authors: 'Local author',
  year: 2024,
  excerpt: 'Artificial intelligence improves crop forecasts.',
};
const route = {
  language: 'vi',
  queries: ['trí tuệ nhân tạo', 'artificial intelligence'],
  filters: [{ key: 'hasPdf', value: 'true' }],
  limit: 0,
  order: 'relevance',
};
function fixture() {
  const db = {
    $transaction: (fn: (db: unknown) => unknown) =>
      fn({ $executeRaw: vi.fn(), $queryRaw: vi.fn().mockResolvedValue([]) }),
  };
  const sources = vi.fn().mockResolvedValue([]);
  const rankedSources = vi.fn().mockResolvedValue([article]);
  const rankPapers = vi.fn().mockResolvedValue([article.id]);
  const available = vi.fn().mockResolvedValue(new Set([article.id]));
  const service = new ResearchDiscovery(
    db as unknown as PrismaService,
    { sources, rankedSources } as unknown as AssistantSearch,
    { available, rankPapers } as unknown as AssistantPdf,
  );
  const call = vi.fn(async (name: string) =>
    name === 'planResearch'
      ? route
      : name === 'refineResearch'
        ? { queries: ['neural networks'] }
        : {
            matches: [
              {
                ref: 1,
                criterion: 1,
                evidence: 2,
              },
            ],
          },
  );
  const run = () =>
    service.ranked('reader', question, { call }, AbortSignal.timeout(4000), {
      metadataOnly: false,
    });
  return { run, service, rankedSources, sources, rankPapers, call, available };
}
describe('ranked papers', () => {
  it('keeps a missing list’s year, ordering and PDF requirement on a broader search', async () => {
    const { service, call, rankedSources } = fixture();
    const list = {
      entity: 'papers',
      order: 'oldest',
      status: null,
      limit: 1,
      fromYear: 2023,
      toYear: 2025,
      keyword: 'trí tuệ nhân tạo',
      hasPdf: true,
    } as const;
    const saved = await service.ranked(
      'reader',
      question,
      { call },
      AbortSignal.timeout(5000),
      { list, routed: { ...route, filters: [] }, metadataOnly: false },
    );
    expect(saved.plan).toMatchObject({
      fromYear: 2023,
      toYear: 2025,
      hasPdf: true,
      order: 'oldest',
      ids: [article.id],
    });
    expect(
      rankedSources.mock.calls.every(
        ([, , filter]) =>
          filter.hasPdf === true &&
          filter.fromYear === 2023 &&
          filter.toYear === 2025,
      ),
    ).toBe(true);
  });
  it('accepts a prior normalized year for follow-ups and rejects an invented year', async () => {
    const { service, call } = fixture();
    const routed = { ...route, filters: [{ key: 'fromYear', value: '2021' }] };
    const run = (prior: number) =>
      service.ranked('reader', question, { call }, AbortSignal.timeout(5000), {
        routed,
        history: [
          {
            role: 'assistant',
            content: JSON.stringify({
              scope: 'ranked',
              q: 'crop forecasts',
              order: 'relevance',
              hasPdf: true,
              fromYear: prior,
              toYear: null,
              itemsShown: true,
            }),
          },
          { role: 'user', content: question },
        ],
      });
    await expect(run(2020)).rejects.toThrow();
    expect((await run(2021)).plan.fromYear).toBe(2021);
  });
  it('recovers bilingual vector hits, rechecks PDF access and rebuilds citations without storing metadata', async () => {
    const { run, rankedSources, service, call, available } = fixture();
    const { plan, rows } = await run();
    expect(plan).toMatchObject({
      scope: 'ranked',
      ids: [article.id],
      hasPdf: true,
    });
    expect(
      rankedSources.mock.calls.every(
        ([actor, , filter]) => actor === 'reader' && filter.hasPdf === true,
      ),
    ).toBe(true);
    expect(JSON.stringify(call.mock.calls)).not.toContain(article.authors);
    const saved =
      EVIDENCE_PREFIX +
      JSON.stringify({ plan, digest: fingerprint(rows), answer: '' });
    expect(saved).not.toContain(article.title);
    const snapshot = decodeSnapshot(saved)!;
    expect(snapshot.plan).toEqual(plan);
    expect(
      (await service.present('reader', plan, rows))?.candidates[0].reason,
    ).toContain('Artificial intelligence');
    expect(viewEvidence(snapshot, []).notice).toBe('changed');
    available.mockResolvedValue(new Set());
    expect(await service.present('reader', plan, rows)).toBeUndefined();
    expect(
      decodeSnapshot(saved.replace(article.id, 'invalid')),
    ).toBeUndefined();
  });
  it('uses reciprocal rank, not first-search insertion order or duplicate rows', () => {
    expect(
      fusePapers([
        ['x', 'x', 'y'],
        ['y', 'z'],
      ]),
    ).toEqual(['y', 'x', 'z']);
  });
});
