import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '@researchos/database';
import type { AssistantSearch } from './assistant-search.js';
import type { AssistantPdf } from './assistant-pdf.js';
import { ResearchDiscovery } from './research-discovery.js';

const first = {
  id: 'first-id',
  revision: 'first-revision',
  title: 'Cloud forecasting',
  excerpt: 'Field trials used 25 stations.',
  kind: 'OUTPUT',
  year: 2023,
};
const second = {
  ...first,
  id: 'second-id',
  revision: 'second-revision',
  title: 'Ocean observations',
  excerpt: 'Observations of clouds',
  year: 2024,
};
const profile = {
  paper: first.id,
  id: 'person-id',
  name: 'Private Name',
  works: 3,
};
const plan = {
  language: 'vi',
  queries: ['cloud', 'mây'],
  filters: [],
  order: 'relevance',
  limit: 0,
};
const ranked = {
  matches: [
    { ref: 1, criterion: 1, evidence: 2 },
    { ref: 2, criterion: 1, evidence: 1 },
  ],
};
function setup(question = 'Tìm công trình về mây') {
  const rankPapers = vi.fn(async () => []);
  const sources = vi.fn().mockResolvedValue([first, second]);
  const rankedSources = vi.fn(async (_actor: string, ids: string[]) =>
    ids.flatMap((id) => [first, second].filter((p) => p.id === id)),
  );
  const query = vi.fn().mockResolvedValue([profile]);
  const db = {
    $transaction: async (fn: (tx: unknown) => unknown) =>
      fn({ $executeRaw: vi.fn(), $queryRaw: query }),
  };
  const available = vi.fn().mockResolvedValue(new Set([first.id]));
  const call = vi
    .fn()
    .mockResolvedValueOnce(plan)
    .mockResolvedValueOnce(ranked);
  const service = new ResearchDiscovery(
    db as unknown as PrismaService,
    { sources, rankedSources } as unknown as AssistantSearch,
    { available, rankPapers } as unknown as AssistantPdf,
  );
  const controller = new AbortController();
  const run = () =>
    service.discover('viewer', question, { call }, controller.signal);
  return {
    sources,
    rankedSources,
    query,
    available,
    call,
    run,
    controller,
    service,
    rankPapers,
  };
}
describe('ResearchDiscovery', () => {
  it.each([
    ['vi', 'Tìm theo chủ đề', 'Thử cụm từ ngắn hơn'],
    ['en', 'Subject search', 'Search shorter phrases'],
  ])(
    'keeps search terms out of fresh and replayed %s steps',
    async (language, subject, shorter) => {
      const { service, call, controller } = setup();
      const marker = 'Synthetic Internal Project';
      call.mockReset().mockResolvedValueOnce(ranked);
      const found = await service.ranked(
        'viewer',
        'Find cloud papers',
        { call },
        controller.signal,
        {
          routed: { ...plan, language, queries: [marker, 'cloud'] },
        },
      );
      expect(found.plan.q).toContain(marker);
      expect(found.result.steps).toContain(subject);
      expect(found.plan.steps.join(' ')).not.toContain(marker);
      const legacy = {
        ...found.plan,
        steps: [
          subject + ' · ' + marker,
          shorter + ' · Synthetic Internal',
          marker,
        ],
      };
      const replay = await service.present('viewer', legacy, found.rows);
      expect(replay?.steps).toEqual([subject, shorter]);
      expect(replay?.candidates).toHaveLength(2);
    },
  );

  it('searches with rewritten phrases that are too long or unusable', async () => {
    const { service, call, controller, sources } = setup();
    sources.mockResolvedValue([]);
    const long = 'speech recognition ' + 'for rural dialects '.repeat(8);
    call.mockReset().mockResolvedValueOnce({ queries: [long, '--'] });
    const search = () =>
      service.ranked('viewer', 'Speech?', { call }, controller.signal, {
        routed: { ...plan, queries: ['giọng nói'] },
        metadataOnly: true,
      });
    expect((await search()).rows).toEqual([]);
    const tried = sources.mock.calls.map(([, p]) => p.listing?.keyword ?? p.q);
    expect(tried.some((q) => q.startsWith('speech recognition'))).toBe(true);
    call.mockResolvedValueOnce({ queries: ['--'] });
    expect((await search()).rows).toEqual([]);
  });

  it('applies the router restriction to both lexical and semantic discovery', async () => {
    const { service, call, controller, sources, rankPapers } = setup();
    call.mockReset().mockResolvedValueOnce(ranked);
    const found = await service.ranked(
      'viewer',
      'Research on clouds',
      { call },
      controller.signal,
      { routed: plan, metadataOnly: true },
    );
    expect(found.rows).toHaveLength(2);
    expect(sources.mock.calls.every(([, p]) => p.scope === 'list')).toBe(true);
    expect(rankPapers).not.toHaveBeenCalled();
  });
  it('deduplicates, ranks on anonymized metadata only and returns verified author profiles', async () => {
    const { run, call, query, sources } = setup();
    const result = await run();
    expect(result.candidates).toHaveLength(2);
    expect(result.candidates[0]).toMatchObject({
      paper: { id: first.id, pdfAvailable: true },
      researchers: [{ id: profile.id, name: profile.name, works: 3 }],
    });
    expect(result.candidates[0]?.reason).toContain('25 stations');
    expect(result.candidates[1].researchers).toEqual([]);
    const request = JSON.stringify(call.mock.calls[1][2]);
    expect(request).not.toMatch(
      /first-id|second-id|first-revision|person-id|Private Name|viewer/,
    );
    expect(sources.mock.calls.every(([reader]) => reader === 'viewer')).toBe(
      true,
    );
    const sql = query.mock.calls[0][0];
    expect(sql.text).toContain('profile_confirmed_at IS NOT NULL');
    expect(sql.text).toContain('can_view_output(');
    expect(sql.text).toContain('a.user_id');
    expect(sql.text).not.toMatch(/author_name_string|websearch|viewer/);
    expect(sql.values).toContain('viewer');
    expect(call).toHaveBeenCalledTimes(2);
  });
  it.each([
    ['What recall does OCEAN observations report?', 'Ocean observations', true],
    ['What recall does the ocean paper report?', 'Ocean observations', false],
    ['What recall does CoralNet report?', 'CoralNet', true],
    // A single common word names nothing unless it is written as in the title.
    ['Which papers review coral bleaching?', 'Review', false],
  ])(
    'keeps a paper named in the question that the ranking overlooks: %s',
    async (question, title, named) => {
      const { run, call, sources, rankedSources } = setup(question);
      const paper = { ...second, title };
      sources.mockResolvedValue([first, paper]);
      rankedSources.mockImplementation(async (_actor, ids) =>
        [first, paper].filter((p) => ids.includes(p.id)),
      );
      call
        .mockReset()
        .mockResolvedValueOnce(plan)
        .mockResolvedValueOnce({ matches: [] });
      const result = await run();
      expect(result.candidates.map((c) => c.paper.id)).toEqual(
        named ? [second.id] : [],
      );
    },
  );
  it('does not add a named paper to other matches', async () => {
    const { run, call } = setup('Cloud papers other than Ocean observations');
    call
      .mockReset()
      .mockResolvedValueOnce(plan)
      .mockResolvedValueOnce({ matches: [ranked.matches[0]] });
    const result = await run();
    expect(result.candidates.map((c) => c.paper.id)).toEqual([first.id]);
  });
  it('rejects invented evidence, criterion, invalid refs and duplicates', async () => {
    const { run, call } = setup();
    call
      .mockReset()
      .mockResolvedValueOnce(plan)
      .mockResolvedValueOnce({
        matches: [
          { ref: 1, criterion: 1, evidence: 99 },
          { ref: 1, criterion: 99, evidence: 1 },
          { ref: 3, criterion: 1, evidence: 1 },
          { ref: 1, criterion: 1, evidence: 'invented text' },
          ranked.matches[1],
          ranked.matches[1],
        ],
      });
    const result = await run();
    expect(result.candidates.map((c) => c.paper.id)).toEqual([second.id]);
  });
  it('drops changed revisions, revoked papers and stale researcher profiles', async () => {
    const { run, rankedSources, query } = setup();
    rankedSources
      .mockResolvedValueOnce([first, second])
      .mockResolvedValue([{ ...first, revision: 'new' }]);
    query.mockResolvedValueOnce([profile]).mockResolvedValue([]);
    expect((await run()).candidates).toEqual([]);
  });
  it('orders by current counts only for a requested author ranking', async () => {
    const { run, call, query } = setup();
    call
      .mockReset()
      .mockResolvedValueOnce({ ...plan, order: 'authorWorks' })
      .mockResolvedValueOnce(ranked);
    query
      .mockResolvedValueOnce([
        profile,
        { ...profile, paper: second.id, works: 1 },
      ])
      .mockResolvedValue([{ ...profile, paper: second.id, works: 8 }]);
    const result = await run();
    expect(result.candidates.map((c) => c.paper.id)).toEqual([second.id]);
    expect(result.candidates[0].reason).toContain('8');
  });
  it('recovers non-contiguous topics while keeping the question and filters for ranking', async () => {
    const { run, sources, call } = setup();
    call
      .mockReset()
      .mockResolvedValueOnce({
        ...plan,
        queries: ['cloud forecasting over mountainous terrain'],
        filters: [{ key: 'hasPdf', value: 'true' }],
      })
      .mockResolvedValueOnce(ranked);
    sources.mockImplementation(async (_actor, p) =>
      p.listing?.keyword === 'cloud forecasting' ? [first] : [],
    );
    const result = await run();
    expect(result.candidates.map((c) => c.paper.id)).toEqual([first.id]);
    expect(call).toHaveBeenCalledTimes(2);
    expect(
      sources.mock.calls.every(
        ([, p]) => p.scope === 'research' || p.listing.hasPdf === true,
      ),
    ).toBe(true);
  });
  it('refines once only when searches return nothing, preserving the original filters', async () => {
    const { run, sources, call } = setup();
    call
      .mockReset()
      .mockResolvedValueOnce({
        ...plan,
        filters: [{ key: 'hasPdf', value: 'true' }],
      })
      .mockResolvedValueOnce({ queries: ['clouds'] })
      .mockResolvedValueOnce(ranked);
    sources.mockImplementation(async (_actor, p) =>
      p.listing?.keyword === 'clouds' ? [first] : [],
    );
    expect((await run()).candidates).toHaveLength(1);
    expect(call).toHaveBeenCalledTimes(3);
    expect(
      sources.mock.calls.every(
        ([, p]) => p.scope === 'research' || p.listing.hasPdf === true,
      ),
    ).toBe(true);
  });
  it.each(['plan', 'refinement'])(
    'keeps the usable phrases when one in the %s is too long',
    async (stage) => {
      const { run, sources, call } = setup();
      const queries = ['cloud '.repeat(30), 'clouds'];
      call.mockReset();
      if (stage === 'plan') call.mockResolvedValueOnce({ ...plan, queries });
      else call.mockResolvedValueOnce(plan).mockResolvedValueOnce({ queries });
      call.mockResolvedValueOnce(ranked);
      sources.mockImplementation(async (_actor, p) =>
        p.listing?.keyword === 'clouds' ? [first] : [],
      );
      expect((await run()).candidates).toHaveLength(1);
      expect(JSON.stringify(sources.mock.calls)).not.toContain('cloud cloud');
    },
  );
  it.each([
    { filters: [{ key: 'fromYear', value: '2018' }] },
    { queries: ['bad;DROP'] },
    { limit: -1 },
    { scope: 'private' },
    { filters: [{ key: 'keyword', value: 'mây' }] },
  ])('refuses malformed or unsupported planner arguments %j', async (bad) => {
    const { run, sources, call } = setup();
    call.mockReset().mockResolvedValueOnce({ ...plan, ...bad });
    await expect(run()).rejects.toThrow();
    expect(sources).not.toHaveBeenCalled();
  });
  it.each([true, false])(
    'lets the model judge papers that match only some words (metadata only %s)',
    async (metadataOnly) => {
      const { service, sources, rankPapers } = setup();
      sources.mockImplementation(async (_actor: string, p: { q: string }) =>
        p.q === 'reef or soundscape' ? [first] : [],
      );
      const call = vi.fn(async (name: string, ..._rest: unknown[]) =>
        name === 'refineResearch' ? { queries: [] } : { matches: [] },
      );
      await service.ranked(
        'reader',
        'What did the reef soundscape team record with?',
        { call } as unknown as Parameters<typeof service.ranked>[2],
        new AbortController().signal,
        {
          routed: {
            queries: ['reef soundscape'],
            order: 'relevance',
            language: 'en',
            filters: [],
            limit: 0,
          },
          metadataOnly,
        },
      );
      expect(call.mock.calls.map(([name]) => name)).toEqual([
        'refineResearch',
        'rankResearch',
      ]);
      expect(sources).toHaveBeenLastCalledWith('reader', {
        scope: 'research',
        q: 'reef or soundscape',
        ...(metadataOnly ? { metadataOnly: true } : {}),
      });
      expect(rankPapers).toHaveBeenCalledTimes(metadataOnly ? 0 : 1);
    },
  );

  it('aborts before any follow-up calls', async () => {
    const { run, sources, call, controller } = setup();
    sources.mockImplementation(async () => {
      controller.abort();
      return [first];
    });
    await expect(run()).rejects.toThrow();
    expect(call).toHaveBeenCalledTimes(1);
  });
});
