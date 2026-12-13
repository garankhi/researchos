import { Test } from '@nestjs/testing';
import { PrismaService } from '@researchos/database';
import { describe, expect, it, vi } from 'vitest';
import { ChatProvisioningService } from '../chat/chat-provisioning.service.js';
import { AccessService } from '../identity/access.service.js';
import { GroupDiscoveryScope } from './dto/list-discoverable-groups.query.dto.js';
import { GroupsService } from './groups.service.js';

describe('GroupsService.discover with a search term', () => {
  const callerId = '11111111-1111-4111-8111-111111111111';
  const topicId = '22222222-2222-4222-8222-222222222222';

  const groupRow = (id: string, code: string) => ({
    id,
    code,
    name: `Group ${code}`,
    description: null,
    is_active: true,
    archived_at: null,
    created_at: new Date('2026-11-07T08:00:00.000Z'),
    updated_at: new Date('2026-11-07T08:00:00.000Z'),
  });

  const createPrismaMock = () => {
    const tx = {
      $executeRawUnsafe: vi.fn().mockResolvedValue(0),
      $queryRaw: vi.fn(),
    };

    return {
      tx,
      research_groups: {
        findMany: vi.fn(),
        count: vi.fn(),
      },
      research_interests: {
        findMany: vi.fn().mockResolvedValue([{ topic_id: topicId }]),
      },
      $queryRaw: vi.fn(),
      $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
    };
  };

  const setupService = async (
    prismaMock: ReturnType<typeof createPrismaMock>,
  ) => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        GroupsService,
        { provide: PrismaService, useValue: prismaMock },
        {
          provide: AccessService,
          useValue: { effectiveRoles: vi.fn() },
        },
        {
          provide: ChatProvisioningService,
          useValue: { ensureScopeConversation: vi.fn() },
        },
      ],
    }).compile();

    return moduleRef.get(GroupsService);
  };

  it('reads the matches from the search index', async () => {
    const prismaMock = createPrismaMock();
    prismaMock.tx.$queryRaw
      .mockResolvedValueOnce([{ total: 2n }])
      .mockResolvedValueOnce([
        { ...groupRow('g-1', 'MATCH'), matched_interest_count: 2 },
        { ...groupRow('g-2', 'OTHER'), matched_interest_count: 0 },
      ]);

    const service = await setupService(prismaMock);
    const result = await service.discover(
      { scope: GroupDiscoveryScope.ALL, page: 1, limit: 20, q: 'machine' },
      callerId,
    );

    expect(result.items.map((item) => item.code)).toEqual(['MATCH', 'OTHER']);
    expect(result.meta.total).toBe(2);
  });

  it('searches the group slice of the index', async () => {
    const prismaMock = createPrismaMock();
    prismaMock.tx.$queryRaw
      .mockResolvedValueOnce([{ total: 0n }])
      .mockResolvedValueOnce([]);

    const service = await setupService(prismaMock);
    await service.discover(
      { scope: GroupDiscoveryScope.ALL, page: 1, limit: 20, q: 'machine' },
      callerId,
    );

    const count = prismaMock.tx.$queryRaw.mock.calls[0][0];
    expect(count.text).toContain('visible_search_index');
    expect(count.text).toContain('websearch_to_tsquery');
    expect(count.text).toContain("v.entity_type = 'GROUP'");
  });

  it('ranks the matches by text relevance', async () => {
    const prismaMock = createPrismaMock();
    prismaMock.tx.$queryRaw
      .mockResolvedValueOnce([{ total: 1n }])
      .mockResolvedValueOnce([
        { ...groupRow('g-1', 'MATCH'), matched_interest_count: 0 },
      ]);

    const service = await setupService(prismaMock);
    await service.discover(
      { scope: GroupDiscoveryScope.ALL, page: 1, limit: 20, q: 'machine' },
      callerId,
    );

    const page = prismaMock.tx.$queryRaw.mock.calls[1][0];
    expect(page.text).toContain('ts_rank(v.doc, q) DESC');
  });

  it('labels the groups that match an interest without promoting them', async () => {
    const prismaMock = createPrismaMock();
    prismaMock.tx.$queryRaw
      .mockResolvedValueOnce([{ total: 2n }])
      .mockResolvedValueOnce([
        { ...groupRow('g-1', 'FIRST'), matched_interest_count: 0 },
        { ...groupRow('g-2', 'SECOND'), matched_interest_count: 3 },
      ]);

    const service = await setupService(prismaMock);
    const result = await service.discover(
      { scope: GroupDiscoveryScope.ALL, page: 1, limit: 20, q: 'machine' },
      callerId,
    );

    /**
     * The relevance order is kept as the index returned it. The interest
     * match is a label on the card, not a reason to move a group up.
     */
    expect(result.items.map((item) => item.code)).toEqual(['FIRST', 'SECOND']);
    expect(result.items[0].matchesInterests).toBe(false);
    expect(result.items[1].matchesInterests).toBe(true);
    expect(result.items[1].matchedInterestCount).toBe(3);
  });

  it('searches the mine scope the same way', async () => {
    const prismaMock = createPrismaMock();
    prismaMock.tx.$queryRaw
      .mockResolvedValueOnce([{ total: 1n }])
      .mockResolvedValueOnce([
        { ...groupRow('g-1', 'MINE'), matched_interest_count: 0 },
      ]);

    const service = await setupService(prismaMock);
    const result = await service.discover(
      { scope: GroupDiscoveryScope.MINE, page: 1, limit: 20, q: 'machine' },
      callerId,
    );

    expect(result.items.map((item) => item.code)).toEqual(['MINE']);
    // The ordinary list is not read — the index is the only source.
    expect(prismaMock.research_groups.findMany).not.toHaveBeenCalled();
  });

  it('paginates the matches', async () => {
    const prismaMock = createPrismaMock();
    prismaMock.tx.$queryRaw
      .mockResolvedValueOnce([{ total: 42n }])
      .mockResolvedValueOnce([
        { ...groupRow('g-21', 'PAGE-2'), matched_interest_count: 0 },
      ]);

    const service = await setupService(prismaMock);
    const result = await service.discover(
      { scope: GroupDiscoveryScope.ALL, page: 2, limit: 20, q: 'machine' },
      callerId,
    );

    const page = prismaMock.tx.$queryRaw.mock.calls[1][0];
    expect(page.values).toContain(20);
    expect(page.text).toContain('OFFSET');
    expect(result.meta.page).toBe(2);
    expect(result.meta.total).toBe(42);
  });

  it('answers an empty page when the page is past the last one', async () => {
    const prismaMock = createPrismaMock();
    prismaMock.tx.$queryRaw.mockResolvedValueOnce([{ total: 3n }]);

    const service = await setupService(prismaMock);
    const result = await service.discover(
      { scope: GroupDiscoveryScope.ALL, page: 5, limit: 20, q: 'machine' },
      callerId,
    );

    expect(result.items).toEqual([]);
    expect(result.meta.total).toBe(3);
    // The page query is not sent when the count already answers it.
    expect(prismaMock.tx.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('rejects a term the index cannot match', async () => {
    const prismaMock = createPrismaMock();
    const service = await setupService(prismaMock);

    await expect(
      service.discover(
        { scope: GroupDiscoveryScope.ALL, page: 1, limit: 20, q: 'a' },
        callerId,
      ),
    ).rejects.toThrow();
  });
});
