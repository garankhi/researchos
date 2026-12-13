import 'reflect-metadata';
import { HttpStatus } from '@nestjs/common';
import { PrismaService, ProjectStatus } from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import { describe, expect, it, vi } from 'vitest';
import { ChatProvisioningService } from '../chat/chat-provisioning.service.js';
import { ChatRoomEventsService } from '../chat/chat-room-events.service.js';
import { DiscoveryService } from '../discovery/discovery.service.js';
import { ProjectsService } from './projects.service.js';

const projectId = '11111111-1111-4111-8111-111111111111';
const leadId = '22222222-2222-4222-8222-222222222222';
const callerId = '33333333-3333-4333-8333-333333333333';
const memberId = '44444444-4444-4444-8444-444444444444';

/**
 * A project row as the service reads it.
 */
function projectRow(overrides: Record<string, unknown> = {}) {
  return {
    id: projectId,
    code: 'AI-2026-01',
    title: 'Federated learning for clinical imaging',
    description: null,
    project_type: 'COLLABORATIVE_RESEARCH',
    group_id: null,
    direction_id: null,
    funding_source: null,
    budget_amount: null,
    start_date: null,
    end_date: null,
    status: ProjectStatus.IN_PROGRESS,
    archived_at: null,
    created_at: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

/**
 * A Prisma double for the projects service.
 *
 * The service reads and writes through a transaction, so the transaction
 * hands the same client back.
 */
function setup() {
  const tx = {
    research_projects: { findUnique: vi.fn().mockResolvedValue(projectRow()) },
    project_members: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue(null),
      findFirst: vi.fn().mockResolvedValue(null),
    },
    users: {
      findUnique: vi.fn().mockResolvedValue({ id: memberId }),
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
  // The candidate read never touches the chat room, so the double is empty.
  const service = new ProjectsService(
    prisma as unknown as PrismaService,
    discovery as unknown as DiscoveryService,
    {} as unknown as ChatProvisioningService,
    {} as unknown as ChatRoomEventsService,
  );

  return { service, tx, discovery };
}

/**
 * Makes the caller the lead of the project.
 */
function makeLead(tx: ReturnType<typeof setup>['tx']) {
  tx.project_members.findFirst.mockImplementation(
    ({ where }: { where: { user_id: string } }) =>
      where?.user_id === leadId
        ? Promise.resolve({ user_id: leadId })
        : Promise.resolve(null),
  );
}

describe('Project member candidates', () => {
  it('reads the candidates from the search index', async () => {
    const { service, tx, discovery } = setup();
    makeLead(tx);

    await service.findMemberCandidates(
      projectId,
      { q: 'trần', page: 1, limit: 20 },
      leadId,
    );

    expect(discovery.findUserCandidates).toHaveBeenCalledWith(
      leadId,
      { q: 'trần', page: 1, limit: 20 },
      [],
    );
  });

  it('leaves out every member of the project', async () => {
    const { service, tx, discovery } = setup();
    makeLead(tx);
    tx.project_members.findMany.mockResolvedValue([{ user_id: memberId }]);

    await service.findMemberCandidates(
      projectId,
      { q: 'trần', page: 1, limit: 20 },
      leadId,
    );

    expect(tx.project_members.findMany).toHaveBeenCalledWith({
      where: { project_id: projectId },
      select: { user_id: true },
    });
    expect(discovery.findUserCandidates).toHaveBeenCalledWith(
      leadId,
      expect.anything(),
      [memberId],
    );
  });

  it('refuses a caller who does not lead the project', async () => {
    const { service, discovery } = setup();

    await expect(
      service.findMemberCandidates(
        projectId,
        { q: 'trần', page: 1, limit: 20 },
        callerId,
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      code: domainErrorCodes.projects.projectLeadOnly,
    });
    expect(discovery.findUserCandidates).not.toHaveBeenCalled();
  });
});
