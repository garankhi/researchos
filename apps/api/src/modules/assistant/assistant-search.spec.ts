import type { Prisma, PrismaService } from '@researchos/database';
import { AssistantList } from './assistant-list.js';
import { limits } from './assistant-limits.js';
import { describe, it, expect, vi } from 'vitest';
import { DiscoveryService } from '../discovery/discovery.service.js';
import type { RecordsService } from '../records/records.service.js';
import { SearchTab } from '../discovery/dto/search-query.dto.js';
import type { OutputsService } from '../outputs/outputs.service.js';
import {
  anyWord,
  AssistantSearch,
  literalSearch,
  parsePlan,
} from './assistant-search.js';
import { parseAgentPlan } from './assistant-evidence.js';

describe('ResearchOS search', () => {
  it('loads published calls only for groups still visible to this reader', async () => {
    const group = { id: 'lab', kind: 'GROUP', title: 'Lab', excerpt: '' };
    const query = vi
      .fn((_q: Prisma.Sql): object[] => [])
      .mockReturnValueOnce([{ id: group.id, name: group.title }])
      .mockReturnValueOnce([])
      .mockReturnValueOnce([{ groupId: group.id, name: 'An Vo', leads: true }])
      .mockReturnValueOnce([
        { groupId: group.id, title: 'Mapping', status: 'CLOSED' },
      ]);
    const db = {
      $transaction: (run: (tx: unknown) => unknown) =>
        run({ $executeRaw: vi.fn(), $queryRaw: query }),
    } as unknown as PrismaService;
    const service = new AssistantSearch(
      {} as DiscoveryService,
      {} as RecordsService,
      {} as OutputsService,
      new AssistantList(db),
      db,
    );
    const details = await service.groupDetails('reader', [
      group,
      { ...group, id: 'hidden' },
    ]);
    expect(details).toMatchObject([
      {
        members: [{ name: 'An Vo', leads: true }],
        opportunities: [{ title: 'Mapping', status: 'CLOSED' }],
      },
    ]);
    const sql = query.mock.calls[3][0];
    expect(sql.text).toContain('FROM research_opportunities op');
    expect(sql.text).toContain('op.published_at IS NOT NULL');
    expect(sql.text).toContain('op.archived_at IS NULL');
    expect(sql.text).toContain("op.status <> 'DRAFT'");
    expect(sql.values).toContain('reader');
    expect(sql.values).toContain(group.id);
    expect(sql.values).not.toContain('hidden');
  });

  it.each([SearchTab.OPPORTUNITY, 'all'] as const)(
    'finds published calls by keyword in %s even after they leave the discovery index',
    async (scope) => {
      const row = {
        id: 'post',
        title: 'Field survey',
        excerpt: 'CLOSED',
        year: 2025,
      };
      const read = vi.fn((_query: Prisma.Sql) => [row]);
      const db = {
        $transaction: (run: (tx: unknown) => unknown) =>
          run({ $executeRaw: vi.fn(), $queryRaw: read }),
      } as unknown as PrismaService;
      const empty = async () => ({ items: [] });
      const service = new AssistantSearch(
        { search: empty } as unknown as DiscoveryService,
        { findAll: empty } as unknown as RecordsService,
        {} as OutputsService,
        new AssistantList(db),
      );
      const q = 'field OR survey';
      expect(await service.sources('reader', { scope, q })).toEqual([
        { ...row, kind: 'OPPORTUNITY' },
      ]);
      const sql = read.mock.calls[0][0];
      expect(sql.text).toContain('FROM research_opportunities op');
      expect(sql.text).toContain('reader.is_active');
      expect(sql.text).toContain("op.status <> 'DRAFT'");
      expect(sql.text).toContain('op.archived_at IS NULL');
      expect(sql.text).toContain('websearch_to_tsquery');
      expect(sql.text).not.toContain(q);
      expect(sql.values).toContain(q);
      expect(sql.values.at(-1)).toBe(
        scope === 'all' ? limits.searchPerScope : limits.searchResults,
      );
    },
  );
  it.each([
    ['river sensor nodes', 'river or sensor or nodes'],
    ['Reef soundscape', 'reef or soundscape'],
    ['cảm biến sông', 'cảm or biến or sông'],
    ['AI in river', undefined],
    ['CellWatch', undefined],
    ['"river sensor" nodes', undefined],
    ['river OR sensor', undefined],
    ['river -sensor', undefined],
    ['10.1234/reef.2024.001', undefined],
    ['paper doi:10.1234/reef.2024.001', undefined],
    ['a'.repeat(98) + ' ' + 'b'.repeat(99), undefined],
    ['a1b c2d e3f g4h i5j k6l m7n', 'a1b or c2d or e3f or g4h or i5j or k6l'],
  ])('loosens %s only if it is a plain phrase', (q, expected) => {
    expect(anyWord(q)).toBe(expected);
  });
  it('looks up records for each alternative, best match first', async () => {
    const record = (id: string) => ({ id, title: id, claim: null });
    const findAll = vi.fn(
      async (_actor: string, { search }: { search?: string }) => ({
        items:
          search === 'dialect'
            ? [record('one'), record('both')]
            : search === 'speech'
              ? [record('both')]
              : [],
      }),
    );
    const service = new AssistantSearch(
      {} as DiscoveryService,
      { findAll } as unknown as RecordsService,
      {} as OutputsService,
      {} as AssistantList,
    );
    const rows = await service.sources('reader', {
      scope: 'record',
      q: 'dialect or speech',
    });
    expect(rows.map(({ id }) => id)).toEqual(['both', 'one']);
    expect(findAll).toHaveBeenCalledTimes(2);
  });
  it('reads project details only through the visible index', async () => {
    const read = vi.fn((_query: Prisma.Sql) => [
      {
        id: 'p',
        title: 'Rover',
        description: null,
        status: 'IN_PROGRESS',
        groupName: null,
      },
    ]);
    const service = new AssistantSearch(
      {} as DiscoveryService,
      {} as RecordsService,
      {} as OutputsService,
      {} as AssistantList,
      {
        $transaction: (run: (tx: unknown) => unknown) =>
          run({ $executeRaw: vi.fn(), $queryRaw: read }),
      } as unknown as PrismaService,
    );
    const row = (id: string, kind: string) => ({
      id,
      kind,
      title: '',
      excerpt: '',
    });
    expect(
      await service.projectDetails('reader', [
        row('hidden', 'PROJECT'),
        row('p', 'PROJECT'),
        row('g', 'GROUP'),
      ]),
    ).toMatchObject([{ id: 'p', status: 'IN_PROGRESS' }]);
    const sql = read.mock.calls[0][0];
    expect(sql.text).toContain('visible_search_index');
    expect(sql.text).toContain("lab.entity_type = 'GROUP'");
    expect(sql.text).not.toMatch(/budget|funding|member/);
    expect(sql.values).not.toContain('g');
    expect(await service.projectDetails('reader', [row('g', 'GROUP')])).toEqual(
      [],
    );
    expect(read).toHaveBeenCalledOnce();
  });
  it.each([
    'Tìm giúp tôi các bài báo về solar',
    'Nhà nghiên cứu Nguyễn Văn A',
    'Nhóm nghiên cứu thống kê Bayes',
    'Find projects about solar energy',
    'Show me opportunities related to robotics',
    'Bản ghi về dữ liệu',
    '機械学習',
  ])('keeps explicit offline searches literal: %s', (q) =>
    expect(literalSearch(q)).toEqual({ scope: 'all', q }),
  );
  it.each(['  ', 'x', '%_', 'q'.repeat(201), 'new\nline'])(
    'requires a valid keyword for offline search: %s',
    (q) => expect(literalSearch(q)).toBeUndefined(),
  );
  it('rejects invented tools, excessive keywords and supplied identities', () => {
    for (const input of [
      'not json',
      '{"scope":"sql","q":"hello"}',
      '{"scope":"research","q":"xx","actor":"other"}',
      '{"scope":"all","q":"%_"}',
      JSON.stringify({ scope: 'all', q: 'a'.repeat(201) }),
    ])
      expect(parsePlan(input)).toBeUndefined();
  });
  it('executes bounded lookups as the current caller and projects only display fields', async () => {
    const search = vi.fn().mockResolvedValue({ items: [] });
    const findAll = vi.fn().mockResolvedValue({
      items: [
        {
          id: 'r',
          title: 'Visible',
          claim: 'a'.repeat(limits.excerptChars + 1),
          files: ['private'],
          ownerId: 'hidden',
        },
      ],
    });
    const service = new AssistantSearch(
      { search } as unknown as DiscoveryService,
      { findAll } as unknown as RecordsService,
      {} as OutputsService,
      { sources: async () => [] } as unknown as AssistantList,
    );
    const rows = await service.sources('reader', { scope: 'all', q: 'solar' });
    expect(search).toHaveBeenCalledTimes(4);
    for (const tab of Object.values(SearchTab).filter(
      (tab) => tab !== SearchTab.OPPORTUNITY,
    ))
      expect(search).toHaveBeenCalledWith('reader', {
        q: 'solar',
        tab,
        page: 1,
        limit: limits.searchPerScope,
      });
    expect(findAll).toHaveBeenCalledWith('reader', {
      search: 'solar',
      page: 1,
      limit: limits.searchPerScope,
    });
    expect(rows).toEqual([
      {
        id: 'r',
        kind: 'RESEARCH_RECORD',
        title: 'Visible',
        excerpt: 'a'.repeat(limits.excerptChars),
      },
    ]);
  });
  it.each([SearchTab.RESEARCH, 'all'] as const)(
    'omits PDF text from %s keyword and title retries when restricted',
    async (scope) => {
      const queries: string[] = [];
      const db = {
        $transaction: async (work: (tx: unknown) => unknown) =>
          work({
            $executeRawUnsafe: vi.fn(),
            $queryRaw: async (statement: Prisma.Sql) => {
              queries.push(statement.text);
              if (statement.text.includes('querytree'))
                return [
                  { enabled: true, phrase: false, pq: 'cloud', qf: 'cloud' },
                ];
              return [{ total: 0n }];
            },
          }),
      } as unknown as PrismaService;
      const service = new AssistantSearch(
        new DiscoveryService(db),
        { findAll: async () => ({ items: [] }) } as unknown as RecordsService,
        {} as OutputsService,
        { sources: async () => [] } as unknown as AssistantList,
      );
      const lookup = { scope, q: 'Cloud observation methods' };
      await service.sources('reader', { ...lookup, metadataOnly: true });
      expect(queries.join(' ')).toContain('visible_search_index');
      expect(queries.join(' ')).not.toMatch(/querytree|article_full_text/);
      queries.length = 0;
      await service.sources('reader', lookup);
      expect(queries.join(' ')).toContain('article_full_text');
    },
  );
  it('recovers a hyphenated phrase without accepting isolated words, stale revisions or revoked releases', async () => {
    const titles = [
      'On deep-learning methods.',
      'Deep neural learning methods',
      'deep learning methodsX',
      'Xdeep-learning methods',
      'Deep–Learning Methods',
      'Learning methods',
    ];
    const search = vi.fn(async (_actor: string, { q }: { q: string }) => ({
      items:
        q === 'learning'
          ? titles.map((title, i) => ({
              entityType: 'OUTPUT',
              entityId: String(i),
              revisionId: 'v1',
              title,
              body: null,
            }))
          : [],
    }));
    const visibleReleaseDetails = vi
      .fn()
      .mockResolvedValueOnce([
        { id: '0', revision: 'v1' },
        { id: '4', revision: 'v2' },
      ])
      .mockResolvedValueOnce([]);
    const service = new AssistantSearch(
      { search } as unknown as DiscoveryService,
      {} as RecordsService,
      { visibleReleaseDetails } as unknown as OutputsService,
      {} as AssistantList,
    );
    const plan = {
      scope: SearchTab.RESEARCH,
      q: 'deep learning methods',
    } as const;
    expect(
      (await service.sources('reader', plan)).map((row) => row.id),
    ).toEqual(['0']);
    expect(search).toHaveBeenLastCalledWith('reader', {
      tab: SearchTab.RESEARCH,
      q: 'learning',
      page: 1,
      limit: limits.searchResults,
    });
    expect(visibleReleaseDetails).toHaveBeenCalledWith('reader', ['0', '4']);
    expect(await service.sources('other', plan)).toEqual([]);
    expect(visibleReleaseDetails).toHaveBeenLastCalledWith('other', ['0', '4']);
    expect(search).toHaveBeenCalledTimes(4);
  });
  it('does not retry successful searches, operators or non-research scopes', async () => {
    const search = vi
      .fn()
      .mockResolvedValueOnce({
        items: [
          {
            entityId: 'a',
            entityType: 'OUTPUT',
            title: 'A B',
            revisionId: 'r',
          },
        ],
      })
      .mockResolvedValue({ items: [] });
    const service = new AssistantSearch(
      { search } as unknown as DiscoveryService,
      {} as RecordsService,
      { visibleReleaseDetails: async () => [] } as unknown as OutputsService,
      {} as AssistantList,
    );
    for (const q of [
      'soil salinity',
      'soil OR salinity',
      'soil -salinity',
      '"soil salinity"',
      'x y',
    ])
      await service.sources('reader', { scope: SearchTab.RESEARCH, q });
    await service.sources('reader', {
      scope: SearchTab.PROJECT,
      q: 'soil salinity',
    });
    expect(search).toHaveBeenCalledTimes(6);
  });
  it.each([
    ['Ecology Letters', 'Ecology Letters', 2],
    ['Bay Press', 'Bay Press', 2],
    ['https://doi.org/10.5656/FOO.1', '10.5656/foo.1', 0],
    ['doi:10.5656/FOO.1', '10.5656/foo.1', 0],
  ] as const)(
    'uses published article metadata for %s and checks the same release again',
    async (q, keyword, attempts) => {
      const search = vi.fn(async () => ({ items: [] }));
      const row = {
        kind: 'OUTPUT',
        id: 'a',
        revision: 'released',
        title: 'River systems',
        excerpt: 'Estuary conditions',
      };
      const sources = vi.fn(async () => [{ ...row }]);
      const visibleReleaseDetails = vi
        .fn()
        .mockResolvedValueOnce([
          { id: row.id, revision: row.revision, year: 2021 },
        ])
        .mockResolvedValueOnce([{ id: row.id, revision: 'other' }])
        .mockResolvedValueOnce([]);
      const service = new AssistantSearch(
        { search } as unknown as DiscoveryService,
        {} as RecordsService,
        { visibleReleaseDetails } as unknown as OutputsService,
        { sources } as unknown as AssistantList,
      );
      const plan = { scope: SearchTab.RESEARCH, q } as const;
      expect(await service.sources('viewer', plan)).toEqual([
        { ...row, year: 2021, ...(attempts ? {} : { doi: keyword }) },
      ]);
      expect(search).toHaveBeenCalledTimes(attempts);
      expect(sources).toHaveBeenCalledTimes(1);
      expect(sources).toHaveBeenCalledWith(
        'viewer',
        expect.objectContaining({
          keyword,
          entity: 'papers',
          offset: 0,
          limit: limits.searchResults,
        }),
      );
      expect(await service.sources('viewer', plan)).toEqual([]);
      expect(await service.sources('other', plan)).toEqual([]);
      expect(visibleReleaseDetails).toHaveBeenLastCalledWith('other', [row.id]);
    },
  );
  it('never expands an exact DOI to full-text, records or calls in all scopes', async () => {
    const search = vi.fn(async () => ({ items: [] }));
    const sources = vi.fn(async () => []);
    const service = new AssistantSearch(
      { search } as unknown as DiscoveryService,
      { findAll: search } as unknown as RecordsService,
      {} as OutputsService,
      { sources } as unknown as AssistantList,
    );
    expect(
      await service.sources('reader', {
        scope: 'all',
        q: 'https://doi.org/10.5656/FOO.1',
      }),
    ).toEqual([]);
    expect(search).not.toHaveBeenCalled();
    expect(sources).toHaveBeenCalledOnce();
    expect(sources).toHaveBeenCalledWith(
      'reader',
      expect.objectContaining({ entity: 'papers', keyword: '10.5656/foo.1' }),
    );
  });

  it('requires the visible release to match and discloses only the output group', async () => {
    const search = vi.fn().mockResolvedValue({
      items: [
        {
          entityType: 'OUTPUT',
          entityId: 'work',
          revisionId: 'r1',
          title: 'AI',
          authorsText: 'Test',
          body: 'Example',
        },
      ],
    });
    const visibleReleaseDetails = vi
      .fn()
      .mockResolvedValueOnce([
        {
          id: 'work',
          revision: 'r1',
          year: 2020,
          outputGroup: 'Visible group',
        },
      ])
      .mockResolvedValueOnce([{ id: 'work', revision: 'r2', year: 2021 }])
      .mockResolvedValueOnce([]);
    const service = new AssistantSearch(
      { search } as unknown as DiscoveryService,
      {} as RecordsService,
      { visibleReleaseDetails } as unknown as OutputsService,
      {} as AssistantList,
    );
    const plan = { scope: SearchTab.RESEARCH, q: 'AI' } as const;
    expect(await service.sources('reader', plan)).toEqual([
      {
        id: 'work',
        kind: 'OUTPUT',
        title: 'AI',
        authors: 'Test',
        revision: 'r1',
        excerpt: 'Example',
        year: 2020,
        outputGroup: 'Visible group',
      },
    ]);
    expect(visibleReleaseDetails).toHaveBeenCalledWith('reader', ['work']);
    expect(await service.sources('reader', plan)).toEqual([]);
    expect(await service.sources('other', plan)).toEqual([]);
  });
  it('rechecks membership on every call without reusing a previous result', async () => {
    let allowed = true;
    const search = vi.fn(async (actor: string) => ({
      items:
        actor === 'member' && allowed
          ? [
              {
                entityId: 'p',
                entityType: 'PROJECT',
                title: 'Solar',
                body: null,
                ownerId: 'private',
                fullTextMatch: { fileId: 'private' },
              },
            ]
          : [],
    }));
    const service = new AssistantSearch(
      { search } as unknown as DiscoveryService,
      {} as RecordsService,
      {} as OutputsService,
      {} as AssistantList,
    );
    const plan = { scope: SearchTab.PROJECT, q: 'solar' } as const;
    expect(await service.sources('member', plan)).toEqual([
      { id: 'p', kind: 'PROJECT', title: 'Solar', excerpt: '' },
    ]);
    expect(await service.sources('other', plan)).toEqual([]);
    allowed = false;
    expect(await service.sources('member', plan)).toEqual([]);
    expect(search).toHaveBeenCalledTimes(3);
  });
});

it('replays a saved answer with the room it had when it was written', async () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({
    kind: 'OUTPUT',
    id: i,
  }));
  const service = new AssistantSearch(
    {} as DiscoveryService,
    {} as RecordsService,
    {} as OutputsService,
    { sources: async () => rows } as unknown as AssistantList,
  );
  const plan = {
    scope: 'agent' as const,
    q: '',
    subPlans: [
      { scope: 'list' as const, q: '' as const, listing: {} as never },
    ],
  };
  // Answers from before the limit was raised do not name one.
  expect(await service.sources('reader', plan)).toHaveLength(16);
  expect(
    await service.sources('reader', { ...plan, room: limits.agentSources }),
  ).toHaveLength(limits.agentSources);
  expect(parseAgentPlan({ ...plan, subPlans: [], room: 24 }, true)?.room).toBe(
    24,
  );
  expect(
    parseAgentPlan({ ...plan, subPlans: [], room: 99 }, true),
  ).toBeUndefined();
});
