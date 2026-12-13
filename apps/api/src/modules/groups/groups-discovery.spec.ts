import { Test } from '@nestjs/testing';
import { PrismaService } from '@researchos/database';
import { describe, expect, it, vi } from 'vitest';
import { ChatProvisioningService } from '../chat/chat-provisioning.service.js';
import { AccessService } from '../identity/access.service.js';
import { GroupDiscoveryScope } from './dto/list-discoverable-groups.query.dto.js';
import { GroupsService } from './groups.service.js';

describe('GroupsService.discover', () => {
  const callerId = '11111111-1111-4111-8111-111111111111';
  const topicId = '22222222-2222-4222-8222-222222222222';
  const otherTopicId = '33333333-3333-4333-8333-333333333333';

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

  const createPrismaMock = () => ({
    research_groups: {
      findMany: vi.fn(),
      count: vi.fn(),
    },
    research_interests: {
      findMany: vi.fn(),
    },
    $queryRaw: vi.fn(),
  });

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

  describe('the all scope', () => {
    it('puts the groups matching a research interest first', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_interests.findMany.mockResolvedValue([
        { topic_id: topicId },
        { topic_id: otherTopicId },
      ]);
      prismaMock.$queryRaw
        // The matched groups, strongest match first.
        .mockResolvedValueOnce([
          { ...groupRow('g-1', 'MATCH-2'), matched_interest_count: 2 },
          { ...groupRow('g-2', 'MATCH-1'), matched_interest_count: 1 },
        ])
        // The random remainder.
        .mockResolvedValueOnce([groupRow('g-3', 'OTHER')]);
      prismaMock.research_groups.count.mockResolvedValue(3);

      const service = await setupService(prismaMock);
      const result = await service.discover(
        { scope: GroupDiscoveryScope.ALL, page: 1, limit: 20 },
        callerId,
      );

      expect(result.items.map((item) => item.code)).toEqual([
        'MATCH-2',
        'MATCH-1',
        'OTHER',
      ]);
      expect(result.items[0].matchesInterests).toBe(true);
      expect(result.items[0].matchedInterestCount).toBe(2);
      expect(result.items[2].matchesInterests).toBe(false);
    });

    it('reads only the accepted interests of the caller', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_interests.findMany.mockResolvedValue([]);
      prismaMock.$queryRaw.mockResolvedValue([]);
      prismaMock.research_groups.count.mockResolvedValue(0);

      const service = await setupService(prismaMock);
      await service.discover(
        { scope: GroupDiscoveryScope.ALL, page: 1, limit: 20 },
        callerId,
      );

      expect(prismaMock.research_interests.findMany).toHaveBeenCalledWith({
        where: { user_id: callerId, status: 'ACTIVE' },
        select: { topic_id: true },
      });
    });

    it('skips the matched draw when the caller has no interest', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_interests.findMany.mockResolvedValue([]);
      prismaMock.$queryRaw.mockResolvedValue([groupRow('g-1', 'OTHER')]);
      prismaMock.research_groups.count.mockResolvedValue(1);

      const service = await setupService(prismaMock);
      const result = await service.discover(
        { scope: GroupDiscoveryScope.ALL, page: 1, limit: 20 },
        callerId,
      );

      // One draw — the random remainder — because there is nothing to match.
      expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(1);
      expect(result.items).toHaveLength(1);
      expect(result.items[0].matchesInterests).toBe(false);
    });

    it('never offers the same group twice', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_interests.findMany.mockResolvedValue([
        { topic_id: topicId },
      ]);
      prismaMock.$queryRaw
        .mockResolvedValueOnce([
          { ...groupRow('g-1', 'MATCH'), matched_interest_count: 1 },
        ])
        .mockResolvedValueOnce([groupRow('g-2', 'OTHER')]);
      prismaMock.research_groups.count.mockResolvedValue(2);

      const service = await setupService(prismaMock);
      const result = await service.discover(
        { scope: GroupDiscoveryScope.ALL, page: 1, limit: 20 },
        callerId,
      );

      const ids = result.items.map((item) => item.id);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it('excludes the matched groups from the random draw', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_interests.findMany.mockResolvedValue([
        { topic_id: topicId },
      ]);
      prismaMock.$queryRaw
        .mockResolvedValueOnce([
          { ...groupRow('g-1', 'MATCH'), matched_interest_count: 1 },
        ])
        .mockResolvedValueOnce([groupRow('g-2', 'OTHER')]);
      prismaMock.research_groups.count.mockResolvedValue(2);

      const service = await setupService(prismaMock);
      await service.discover(
        { scope: GroupDiscoveryScope.ALL, page: 1, limit: 20 },
        callerId,
      );

      /**
       * The exclusion has to sit inside the visibility clause's
       * parentheses. When it binds only to the last `OR` branch, a
       * matched group comes back in the random draw as well.
       */
      const randomDraw = prismaMock.$queryRaw.mock.calls[1][0];
      expect(randomDraw.text).toContain('AND g.id <> ALL');
      expect(randomDraw.text.indexOf('AND g.id <> ALL')).toBeGreaterThan(
        randomDraw.text.indexOf('OR EXISTS'),
      );
      expect(randomDraw.values).toContainEqual(['g-1']);
    });

    it('marks the groups the caller belongs to', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_interests.findMany.mockResolvedValue([
        { topic_id: topicId },
      ]);
      prismaMock.$queryRaw
        .mockResolvedValueOnce([
          {
            ...groupRow('g-1', 'MATCH'),
            matched_interest_count: 1,
            is_caller_member: true,
          },
        ])
        .mockResolvedValueOnce([
          { ...groupRow('g-2', 'OTHER'), is_caller_member: false },
        ]);
      prismaMock.research_groups.count.mockResolvedValue(2);

      const service = await setupService(prismaMock);
      const result = await service.discover(
        { scope: GroupDiscoveryScope.ALL, page: 1, limit: 20 },
        callerId,
      );

      expect(result.items[0].isCallerMember).toBe(true);
      expect(result.items[1].isCallerMember).toBe(false);
    });
  });

  describe('the mine scope', () => {
    it('returns the groups the caller leads or belongs to', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_groups.count.mockResolvedValue(2);
      prismaMock.research_groups.findMany.mockResolvedValue([
        groupRow('g-1', 'LED'),
        groupRow('g-2', 'JOINED'),
      ]);

      const service = await setupService(prismaMock);
      const result = await service.discover(
        { scope: GroupDiscoveryScope.MINE, page: 1, limit: 20 },
        callerId,
      );

      expect(result.items.map((item) => item.code)).toEqual(['LED', 'JOINED']);
      expect(result.items.every((item) => item.isCallerMember)).toBe(true);
      expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
    });
  });
});
