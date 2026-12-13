import 'reflect-metadata';
import { HttpStatus } from '@nestjs/common';
import { PrismaService } from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import { describe, expect, it, vi } from 'vitest';
import { ChatProvisioningService } from '../chat/chat-provisioning.service.js';
import { ChatRoomEventsService } from '../chat/chat-room-events.service.js';
import { DiscoveryService } from '../discovery/discovery.service.js';
import { GroupMembersService } from './group-members.service.js';

const groupId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const callerId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const memberId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

/**
 * A Prisma double for the group membership service.
 *
 * The policy helper asks the database whether the caller may manage the
 * group, so `$queryRaw` is what answers the authorization.
 */
function setup() {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([{ allowed: true }]),
    research_groups: { findUnique: vi.fn().mockResolvedValue(null) },
    group_members: {
      findUnique: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
    },
  };
  const prisma = {
    $transaction: vi.fn(async (run: (client: typeof tx) => Promise<unknown>) =>
      run(tx),
    ),
  };
  const discovery = {
    findUserCandidates: vi.fn().mockResolvedValue({
      items: [],
      meta: { page: 1, limit: 20, total: 0 },
    }),
  };
  const service = new GroupMembersService(
    prisma as unknown as PrismaService,
    discovery as unknown as DiscoveryService,
    {} as unknown as ChatProvisioningService,
    {} as unknown as ChatRoomEventsService,
  );

  return { service, tx, discovery };
}

describe('Group member candidates', () => {
  it('reads the candidates from the search index', async () => {
    const { service, discovery } = setup();

    await service.findCandidates(
      groupId,
      { q: 'trần', page: 1, limit: 20 },
      callerId,
    );

    expect(discovery.findUserCandidates).toHaveBeenCalledWith(
      callerId,
      { q: 'trần', page: 1, limit: 20 },
      [],
    );
  });

  it('leaves out the active members but keeps the archived ones', async () => {
    const { service, tx, discovery } = setup();
    tx.group_members.findMany.mockResolvedValue([{ user_id: memberId }]);

    await service.findCandidates(
      groupId,
      { q: 'trần', page: 1, limit: 20 },
      callerId,
    );

    expect(tx.group_members.findMany).toHaveBeenCalledWith({
      where: { group_id: groupId, archived_at: null },
      select: { user_id: true },
    });
    expect(discovery.findUserCandidates).toHaveBeenCalledWith(
      callerId,
      expect.anything(),
      [memberId],
    );
  });

  it('refuses a caller without group management authority', async () => {
    const { service, tx, discovery } = setup();
    tx.$queryRaw.mockResolvedValue([{ allowed: false }]);

    await expect(
      service.findCandidates(
        groupId,
        { q: 'trần', page: 1, limit: 20 },
        callerId,
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      code: domainErrorCodes.groups.accessDenied,
    });
    expect(discovery.findUserCandidates).not.toHaveBeenCalled();
  });
});
