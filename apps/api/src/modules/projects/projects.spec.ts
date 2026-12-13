import 'reflect-metadata';
import { HttpStatus } from '@nestjs/common';
import {
  ExpectedRoleType,
  MilestoneStage,
  MilestoneStatus,
  PrismaService,
  ProjectMemberRole,
  ProjectStatus,
  ProjectType,
} from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import { describe, expect, it, vi } from 'vitest';
import { ChatProvisioningService } from '../chat/chat-provisioning.service.js';
import { ChatRoomEventsService } from '../chat/chat-room-events.service.js';
import { DiscoveryService } from '../discovery/discovery.service.js';
import { ProjectMilestonesService } from './project-milestones.service.js';
import { isStageChangeAllowed } from './project-milestone-stage.js';
import { ProjectsService } from './projects.service.js';

const projectId = '11111111-1111-4111-8111-111111111111';
const groupId = '22222222-2222-4222-8222-222222222222';
const leadId = '33333333-3333-4333-8333-333333333333';
const memberId = '44444444-4444-4444-8444-444444444444';
const outsiderId = '55555555-5555-4555-8555-555555555555';
const milestoneId = '66666666-6666-4666-8666-666666666666';
const directionId = '77777777-7777-4777-8777-777777777777';
const conversationId = '88888888-8888-4888-8888-888888888888';

/**
 * A project row as the service reads it.
 *
 * Leadership lives in the membership table, so the project row carries no
 * leader — the leader rows come with it.
 */
function projectRow(overrides: Record<string, unknown> = {}) {
  return {
    id: projectId,
    code: 'AI-2026-01',
    title: 'Federated learning for clinical imaging',
    description: null,
    project_type: ProjectType.COLLABORATIVE_RESEARCH,
    group_id: groupId,
    direction_id: null,
    funding_source: null,
    budget_amount: null,
    start_date: null,
    end_date: null,
    status: ProjectStatus.IN_PROGRESS,
    archived_at: null,
    created_at: new Date('2026-01-01T00:00:00Z'),
    project_members: [leaderRow()],
    ...overrides,
  };
}

/**
 * The leader membership row of a project.
 *
 * The primary leader is the leader row with the oldest `joined_at`, so
 * the row is read with the oldest join first.
 */
function leaderRow(overrides: Record<string, unknown> = {}) {
  return {
    project_id: projectId,
    user_id: leadId,
    role: ExpectedRoleType.CO_PI,
    membership_role: ProjectMemberRole.PROJECT_LEADER,
    joined_at: new Date('2026-01-01T00:00:00Z'),
    users: { full_name: 'Nguyễn Văn A' },
    ...overrides,
  };
}

/**
 * A milestone row as the service reads it.
 */
function milestoneRow(overrides: Record<string, unknown> = {}) {
  return {
    id: milestoneId,
    project_id: projectId,
    title: 'Submit the ethics application',
    due_date: new Date('2026-06-30T00:00:00Z'),
    status: MilestoneStatus.ON_TRACK,
    stage: MilestoneStage.IDEA,
    owner_id: null,
    position: 0,
    notes: null,
    updated_at: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

/**
 * The reach answer the helper reads.
 *
 * The helper asks one question, and the answer is the triple of RES-213:
 * the lead, a project member, and a member of the owning group.
 */
function reachAnswer(overrides: Record<string, unknown> = {}) {
  return {
    project_exists: true,
    is_lead: false,
    is_member: false,
    is_group_member: false,
    ...overrides,
  };
}

/**
 * A Prisma double for the projects service.
 *
 * The service reads through the module client and writes through a
 * transaction, so both are mocked and the transaction hands the same
 * client back.
 */
function setupProjects() {
  const tx = {
    // The notification staging writes through raw SQL in the same
    // transaction as the membership change.
    $executeRaw: vi.fn(),
    research_projects: {
      findUnique: vi.fn().mockResolvedValue(projectRow()),
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn().mockResolvedValue(0),
      findMany: vi.fn().mockResolvedValue([]),
    },
    research_groups: { findUnique: vi.fn().mockResolvedValue({ id: groupId }) },
    group_directions: {
      findFirst: vi.fn().mockResolvedValue({ id: directionId }),
    },
    project_members: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue(null),
      // The leader check asks for a `PROJECT_LEADER` row of the caller.
      findFirst: vi
        .fn()
        .mockImplementation(({ where }: { where: any }) =>
          where?.membership_role === ProjectMemberRole.PROJECT_LEADER &&
          where?.user_id === leadId
            ? Promise.resolve({ user_id: leadId })
            : Promise.resolve(null),
        ),
      count: vi.fn().mockResolvedValue(0),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    users: { findUnique: vi.fn().mockResolvedValue({ id: memberId }) },
  };

  const prisma = {
    $queryRaw: vi.fn().mockResolvedValue([reachAnswer()]),
    $transaction: vi.fn(async (run: (client: typeof tx) => Promise<unknown>) =>
      run(tx),
    ),
    research_projects: tx.research_projects,
    research_groups: tx.research_groups,
    group_directions: tx.group_directions,
    project_members: tx.project_members,
    users: tx.users,
  };

  const chat = {
    ensureScopeConversation: vi.fn().mockResolvedValue(conversationId),
    addParticipant: vi.fn(),
    removeParticipant: vi.fn(),
    setRole: vi.fn(),
    archiveScopeConversation: vi.fn(),
    conversationIdFor: vi.fn().mockResolvedValue(null),
  };

  const chatEvents = {
    announceMemberAdded: vi.fn(),
    announceMemberRemoved: vi.fn(),
  };

  const service = new ProjectsService(
    prisma as unknown as PrismaService,
    {} as unknown as DiscoveryService,
    chat as unknown as ChatProvisioningService,
    chatEvents as unknown as ChatRoomEventsService,
  );

  return { service, tx, prisma, chat, chatEvents };
}

/**
 * A Prisma double for the milestone service.
 */
function setupMilestones() {
  const tx = {
    research_projects: {
      findUnique: vi.fn().mockResolvedValue(projectRow()),
    },
    project_members: {
      findFirst: vi
        .fn()
        .mockImplementation(({ where }: { where: any }) =>
          where?.membership_role === ProjectMemberRole.PROJECT_LEADER &&
          where?.user_id === leadId
            ? Promise.resolve({ user_id: leadId })
            : Promise.resolve(null),
        ),
    },
    project_milestones: {
      findMany: vi.fn().mockResolvedValue([milestoneRow()]),
      findFirst: vi.fn().mockResolvedValue(milestoneRow()),
      findUnique: vi.fn().mockResolvedValue(milestoneRow()),
      create: vi.fn().mockResolvedValue(milestoneRow()),
      update: vi.fn().mockResolvedValue(milestoneRow()),
      delete: vi.fn().mockResolvedValue(milestoneRow()),
    },
  };

  const prisma = {
    $queryRaw: vi.fn().mockResolvedValue([reachAnswer()]),
    $transaction: vi.fn(async (run: (client: typeof tx) => Promise<unknown>) =>
      run(tx),
    ),
    research_projects: tx.research_projects,
    project_members: tx.project_members,
    project_milestones: tx.project_milestones,
  };

  const service = new ProjectMilestonesService(
    prisma as unknown as PrismaService,
  );

  return { service, tx, prisma };
}

describe('the project creation', () => {
  it('makes the caller the leader of the project it creates', async () => {
    const { service, tx } = setupProjects();
    tx.research_projects.create.mockResolvedValue(projectRow());

    await service.create(
      {
        code: 'AI-2026-01',
        title: 'Federated learning for clinical imaging',
        projectType: ProjectType.COLLABORATIVE_RESEARCH,
        groupId,
      },
      leadId,
    );

    // Leadership lives in the membership table, so the creator is written
    // as the project's first leader in the same statement.
    expect(tx.research_projects.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          group_id: groupId,
          project_members: {
            create: {
              user_id: leadId,
              role: ExpectedRoleType.CO_PI,
              membership_role: ProjectMemberRole.PROJECT_LEADER,
            },
          },
        }),
      }),
    );
  });

  it('provisions the chat room of the project it creates', async () => {
    const { service, tx, chat } = setupProjects();
    tx.research_projects.create.mockResolvedValue(projectRow());

    await service.create(
      {
        code: 'AI-2026-01',
        title: 'Federated learning for clinical imaging',
        projectType: ProjectType.COLLABORATIVE_RESEARCH,
      },
      leadId,
    );

    // The room and the project commit together, and the creator is the
    // only member, so they own the room.
    expect(chat.ensureScopeConversation).toHaveBeenCalledWith(tx, {
      scope: 'PROJECT',
      scopeId: projectId,
      title: 'Project: Federated learning for clinical imaging',
      ownerIds: [leadId],
      memberIds: [],
    });
  });

  it('rolls the project back when its chat room cannot be provisioned', async () => {
    const { service, tx, chat } = setupProjects();
    tx.research_projects.create.mockResolvedValue(projectRow());
    chat.ensureScopeConversation.mockRejectedValue(
      new Error('chat room failed'),
    );

    await expect(
      service.create(
        {
          code: 'AI-2026-01',
          title: 'Federated learning for clinical imaging',
          projectType: ProjectType.COLLABORATIVE_RESEARCH,
        },
        leadId,
      ),
    ).rejects.toThrow('chat room failed');
  });

  it('refuses a duplicate project code', async () => {
    const { service, tx } = setupProjects();
    tx.research_projects.findFirst.mockResolvedValue({ id: projectId });

    await expect(
      service.create(
        {
          code: 'AI-2026-01',
          title: 'Federated learning for clinical imaging',
          projectType: ProjectType.COLLABORATIVE_RESEARCH,
        },
        leadId,
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.CONFLICT,
      code: domainErrorCodes.projects.projectCodeAlreadyExists,
    });
    expect(tx.research_projects.create).not.toHaveBeenCalled();
  });

  it('refuses a group that does not exist', async () => {
    const { service, tx } = setupProjects();
    tx.research_groups.findUnique.mockResolvedValue(null);

    await expect(
      service.create(
        {
          code: 'AI-2026-01',
          title: 'Federated learning for clinical imaging',
          projectType: ProjectType.COLLABORATIVE_RESEARCH,
          groupId,
        },
        leadId,
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.BAD_REQUEST,
      code: domainErrorCodes.projects.projectGroupInvalid,
    });
    expect(tx.research_projects.create).not.toHaveBeenCalled();
  });

  it('refuses a direction that belongs to another group', async () => {
    const { service, tx } = setupProjects();
    tx.group_directions.findFirst.mockResolvedValue(null);

    await expect(
      service.create(
        {
          code: 'AI-2026-01',
          title: 'Federated learning for clinical imaging',
          projectType: ProjectType.COLLABORATIVE_RESEARCH,
          groupId,
          directionId,
        },
        leadId,
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.BAD_REQUEST,
      code: domainErrorCodes.projects.projectGroupInvalid,
    });
    expect(tx.research_projects.create).not.toHaveBeenCalled();
  });

  it('refuses a direction given without a group', async () => {
    const { service, tx } = setupProjects();

    await expect(
      service.create(
        {
          code: 'AI-2026-01',
          title: 'Federated learning for clinical imaging',
          projectType: ProjectType.COLLABORATIVE_RESEARCH,
          directionId,
        },
        leadId,
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.BAD_REQUEST,
      code: domainErrorCodes.projects.projectGroupInvalid,
    });
    expect(tx.research_projects.create).not.toHaveBeenCalled();
  });
});

describe('the project reach rule', () => {
  it('lets the project lead reach the project', async () => {
    const { service, prisma } = setupProjects();
    prisma.$queryRaw.mockResolvedValue([reachAnswer({ is_lead: true })]);

    await expect(service.findOne(projectId, leadId)).resolves.toMatchObject({
      id: projectId,
      isCallerLead: true,
    });
  });

  it('lets a project member reach the project', async () => {
    const { service, prisma } = setupProjects();
    prisma.$queryRaw.mockResolvedValue([reachAnswer({ is_member: true })]);

    await expect(service.findOne(projectId, memberId)).resolves.toMatchObject({
      id: projectId,
    });
  });

  it('lets a member of the owning group reach the project', async () => {
    const { service, prisma } = setupProjects();
    prisma.$queryRaw.mockResolvedValue([
      reachAnswer({ is_group_member: true }),
    ]);

    await expect(service.findOne(projectId, outsiderId)).resolves.toMatchObject(
      {
        id: projectId,
      },
    );
  });

  it('refuses a caller who reaches the project by none of the three ways', async () => {
    const { service } = setupProjects();

    await expect(service.findOne(projectId, outsiderId)).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      code: domainErrorCodes.projects.projectAccessDenied,
    });
  });
});

describe('the project list', () => {
  it('keeps a cancelled project out of the default list', async () => {
    const { service, tx } = setupProjects();

    await service.findAll({ page: 1, limit: 20 }, leadId);

    expect(tx.research_projects.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          AND: expect.arrayContaining([
            { status: { not: ProjectStatus.CANCELLED } },
          ]),
        }),
      }),
    );
  });

  it('returns a cancelled project when the caller asks for it', async () => {
    const { service, tx } = setupProjects();

    await service.findAll(
      { page: 1, limit: 20, status: ProjectStatus.CANCELLED },
      leadId,
    );

    const call = tx.research_projects.findMany.mock.calls[0][0];
    const conditions = call.where.AND as unknown[];

    expect(conditions).toEqual(
      expect.arrayContaining([{ status: ProjectStatus.CANCELLED }]),
    );
    expect(conditions).not.toEqual(
      expect.arrayContaining([{ status: { not: ProjectStatus.CANCELLED } }]),
    );
  });
});

describe('the project membership', () => {
  it('lets the lead add a member and returns the roster payload', async () => {
    const { service, tx } = setupProjects();
    tx.project_members.create.mockResolvedValue({
      project_id: projectId,
      user_id: memberId,
      role: ExpectedRoleType.CO_PI,
      membership_role: ProjectMemberRole.MEMBER,
      joined_at: new Date('2026-05-01T00:00:00Z'),
      users: {
        full_name: 'Nguyễn Văn A',
        email: 'nguyenvana@fpt.edu.vn',
        department_unit: 'Software Engineering',
        researcher_profiles: null,
      },
    });

    const result = await service.addMember(
      projectId,
      { userId: memberId, role: ExpectedRoleType.CO_PI },
      leadId,
    );

    expect(result).toMatchObject({
      projectId,
      userId: memberId,
      role: ExpectedRoleType.CO_PI,
      membershipRole: ProjectMemberRole.MEMBER,
      fullName: 'Nguyễn Văn A',
      avatarUrl: null,
    });
  });

  it('adds the member to the chat room and stages the notification', async () => {
    const { service, tx, chat, chatEvents } = setupProjects();
    tx.project_members.create.mockResolvedValue({
      project_id: projectId,
      user_id: memberId,
      role: ExpectedRoleType.CO_PI,
      membership_role: ProjectMemberRole.MEMBER,
      joined_at: new Date('2026-05-01T00:00:00Z'),
      users: {
        full_name: 'Nguyễn Văn A',
        email: 'nguyenvana@fpt.edu.vn',
        department_unit: 'Software Engineering',
        researcher_profiles: null,
      },
    });
    chat.conversationIdFor.mockResolvedValue(conversationId);

    await service.addMember(
      projectId,
      { userId: memberId, role: ExpectedRoleType.CO_PI },
      leadId,
    );

    // The participant and the membership commit together; a plain member
    // keeps the MEMBER role of the room.
    expect(chat.addParticipant).toHaveBeenCalledWith(
      tx,
      'PROJECT',
      projectId,
      memberId,
    );
    expect(chat.setRole).not.toHaveBeenCalled();
    // The socket announcement happens after the transaction commits, so
    // the new member's sockets join the room only for a real membership.
    expect(chatEvents.announceMemberAdded).toHaveBeenCalledWith(
      memberId,
      conversationId,
    );
    // The event key carries the join timestamp, so a re-add is a new event.
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    // A tagged template reaches the client as the strings array followed
    // by the interpolated values.
    const [strings, ...values] = tx.$executeRaw.mock.calls[0];
    expect(strings.join('?')).toContain('notification_events');
    expect(values).toContain(
      `project-member-added:${projectId}:${memberId}:2026-05-01T00:00:00.000Z`,
    );
    expect(values).toContain('PROJECT_MEMBER_ADDED');
    // The payload is one JSON string, so the room id is read off it.
    const payload = values.find(
      (value): value is string =>
        typeof value === 'string' && value.includes('recipientId'),
    );
    expect(JSON.parse(payload ?? '{}')).toMatchObject({
      recipientId: memberId,
      link: `/projects/${projectId}`,
      chatConversationId: conversationId,
    });
  });

  it('promotes a newly added project leader to the room owner', async () => {
    const { service, tx, chat } = setupProjects();
    tx.project_members.create.mockResolvedValue({
      project_id: projectId,
      user_id: memberId,
      role: ExpectedRoleType.CO_PI,
      membership_role: ProjectMemberRole.PROJECT_LEADER,
      joined_at: new Date('2026-05-01T00:00:00Z'),
      users: {
        full_name: 'Nguyễn Văn A',
        email: 'nguyenvana@fpt.edu.vn',
        department_unit: 'Software Engineering',
        researcher_profiles: null,
      },
    });

    await service.addMember(
      projectId,
      {
        userId: memberId,
        role: ExpectedRoleType.CO_PI,
        membershipRole: ProjectMemberRole.PROJECT_LEADER,
      },
      leadId,
    );

    expect(chat.setRole).toHaveBeenCalledWith(
      tx,
      'PROJECT',
      projectId,
      memberId,
      'OWNER',
    );
  });

  it('adds a member with the authority the payload asks for', async () => {
    const { service, tx } = setupProjects();
    tx.project_members.create.mockResolvedValue({
      project_id: projectId,
      user_id: memberId,
      role: ExpectedRoleType.CO_PI,
      membership_role: ProjectMemberRole.PROJECT_LEADER,
      joined_at: new Date('2026-05-01T00:00:00Z'),
      users: {
        full_name: 'Nguyễn Văn A',
        email: 'nguyenvana@fpt.edu.vn',
        department_unit: 'Software Engineering',
        researcher_profiles: null,
      },
    });

    await service.addMember(
      projectId,
      {
        userId: memberId,
        role: ExpectedRoleType.CO_PI,
        membershipRole: ProjectMemberRole.PROJECT_LEADER,
      },
      leadId,
    );

    expect(tx.project_members.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          membership_role: ProjectMemberRole.PROJECT_LEADER,
        }),
      }),
    );
  });

  it('refuses a member who is not the lead', async () => {
    const { service, tx } = setupProjects();
    tx.project_members.findUnique.mockResolvedValue(
      leaderRow({
        user_id: memberId,
        membership_role: ProjectMemberRole.MEMBER,
      }),
    );

    await expect(
      service.addMember(
        projectId,
        { userId: outsiderId, role: ExpectedRoleType.CO_PI },
        memberId,
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      code: domainErrorCodes.projects.projectLeadOnly,
    });
    expect(tx.project_members.create).not.toHaveBeenCalled();
  });

  it('refuses a duplicate membership', async () => {
    const { service, tx } = setupProjects();
    tx.project_members.findUnique.mockResolvedValue({
      project_id: projectId,
      user_id: memberId,
      role: ExpectedRoleType.CO_PI,
      membership_role: ProjectMemberRole.MEMBER,
      joined_at: new Date(),
    });

    await expect(
      service.addMember(
        projectId,
        { userId: memberId, role: ExpectedRoleType.CO_PI },
        leadId,
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.CONFLICT,
      code: domainErrorCodes.projects.projectMemberAlreadyExists,
    });
  });

  it('refuses to remove the last leader of a project', async () => {
    const { service, tx } = setupProjects();
    tx.project_members.findUnique.mockResolvedValue(leaderRow());
    tx.project_members.count.mockResolvedValue(0);

    await expect(
      service.removeMember(projectId, leadId, leadId),
    ).rejects.toMatchObject({
      status: HttpStatus.CONFLICT,
      code: domainErrorCodes.projects.projectLeadRemovalDenied,
    });
    expect(tx.project_members.delete).not.toHaveBeenCalled();
  });

  it('refuses to demote the last leader of a project', async () => {
    const { service, tx } = setupProjects();
    tx.project_members.findUnique.mockResolvedValue(leaderRow());
    tx.project_members.count.mockResolvedValue(0);

    await expect(
      service.updateMember(
        projectId,
        leadId,
        {
          role: ExpectedRoleType.CO_PI,
          membershipRole: ProjectMemberRole.MEMBER,
        },
        leadId,
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.CONFLICT,
      code: domainErrorCodes.projects.projectLeadRemovalDenied,
    });
    expect(tx.project_members.update).not.toHaveBeenCalled();
  });

  it('removes a leader when another leader is left', async () => {
    const { service, tx, chat } = setupProjects();
    tx.project_members.findUnique.mockResolvedValue(leaderRow());
    tx.project_members.count.mockResolvedValue(1);
    tx.project_members.delete.mockResolvedValue(leaderRow());

    await expect(
      service.removeMember(projectId, leadId, leadId),
    ).resolves.toMatchObject({ userId: leadId });
    expect(tx.project_members.delete).toHaveBeenCalled();
    // The participant leaves with the membership, and the removal is
    // staged for the person who just lost access.
    expect(chat.removeParticipant).toHaveBeenCalledWith(
      tx,
      'PROJECT',
      projectId,
      leadId,
    );
    const [, ...values] = tx.$executeRaw.mock.calls[0];
    expect(values).toContain('PROJECT_MEMBER_REMOVED');
    expect(
      values.some(
        (value) =>
          typeof value === 'string' &&
          value.startsWith(`project-member-removed:${projectId}:${leadId}:`),
      ),
    ).toBe(true);
  });

  it('mirrors a membership role change onto the chat role', async () => {
    const { service, tx, chat } = setupProjects();
    tx.project_members.findUnique.mockResolvedValue(
      leaderRow({ membership_role: ProjectMemberRole.MEMBER }),
    );
    tx.project_members.update.mockResolvedValue(
      leaderRow({ membership_role: ProjectMemberRole.PROJECT_LEADER }),
    );

    await service.updateMember(
      projectId,
      memberId,
      {
        role: ExpectedRoleType.CO_PI,
        membershipRole: ProjectMemberRole.PROJECT_LEADER,
      },
      leadId,
    );

    expect(chat.setRole).toHaveBeenCalledWith(
      tx,
      'PROJECT',
      projectId,
      memberId,
      'OWNER',
    );
  });

  it('archives the chat room with the project', async () => {
    const { service, tx, chat } = setupProjects();
    tx.research_projects.update.mockResolvedValue(projectRow());

    await service.archive(projectId, leadId);

    expect(chat.archiveScopeConversation).toHaveBeenCalledWith(
      tx,
      'PROJECT',
      projectId,
    );
  });

  it('reads the roster of a project the caller reaches', async () => {
    const { service, prisma } = setupProjects();
    prisma.$queryRaw.mockResolvedValue([reachAnswer({ is_member: true })]);

    await expect(service.findMembers(projectId, memberId)).resolves.toEqual([]);
  });
});

describe('the milestone board', () => {
  it('reads the whole board in one query, ordered by stage then slot', async () => {
    const { service, prisma, tx } = setupMilestones();
    prisma.$queryRaw.mockResolvedValue([reachAnswer({ is_member: true })]);

    await service.findAll(projectId, memberId);

    expect(tx.project_milestones.findMany).toHaveBeenCalledWith({
      where: { project_id: projectId },
      orderBy: [{ stage: 'asc' }, { position: 'asc' }, { id: 'asc' }],
    });
  });

  it('refuses a caller who reaches the project by none of the three ways', async () => {
    const { service, tx } = setupMilestones();

    await expect(service.findAll(projectId, outsiderId)).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      code: domainErrorCodes.projects.projectAccessDenied,
    });
    expect(tx.project_milestones.findMany).not.toHaveBeenCalled();
  });

  it('lets a member move a card forward', async () => {
    const { service, prisma, tx } = setupMilestones();
    prisma.$queryRaw.mockResolvedValue([reachAnswer({ is_member: true })]);
    tx.project_milestones.findFirst.mockResolvedValue(milestoneRow());
    tx.project_milestones.findMany.mockResolvedValue([]);
    tx.project_milestones.update.mockResolvedValue(
      milestoneRow({ stage: MilestoneStage.PROPOSAL, position: 0 }),
    );

    await expect(
      service.move(
        projectId,
        milestoneId,
        { stage: MilestoneStage.PROPOSAL, position: 0 },
        memberId,
      ),
    ).resolves.toMatchObject({
      id: milestoneId,
      stage: MilestoneStage.PROPOSAL,
      position: 0,
    });
  });

  it('refuses a member who wants to create a card', async () => {
    const { service, tx } = setupMilestones();

    await expect(
      service.create(
        projectId,
        {
          title: 'Submit the ethics application',
          dueDate: '2026-06-30',
          stage: MilestoneStage.IDEA,
        },
        memberId,
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      code: domainErrorCodes.projects.projectMilestoneNotManageable,
    });
    expect(tx.project_milestones.create).not.toHaveBeenCalled();
  });

  it('refuses a member who wants to delete a card', async () => {
    const { service, tx } = setupMilestones();

    await expect(
      service.remove(projectId, milestoneId, memberId),
    ).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      code: domainErrorCodes.projects.projectMilestoneNotManageable,
    });
    expect(tx.project_milestones.delete).not.toHaveBeenCalled();
  });

  it('lets a member self-report the health of a card', async () => {
    const { service, prisma, tx } = setupMilestones();
    prisma.$queryRaw.mockResolvedValue([reachAnswer({ is_member: true })]);
    tx.project_milestones.update.mockResolvedValue(
      milestoneRow({ status: MilestoneStatus.DELAYED }),
    );

    await expect(
      service.update(
        projectId,
        milestoneId,
        { status: MilestoneStatus.DELAYED },
        memberId,
      ),
    ).resolves.toMatchObject({ status: MilestoneStatus.DELAYED });
  });

  it('refuses to move a card on an archived project', async () => {
    const { service, prisma, tx } = setupMilestones();
    prisma.$queryRaw.mockResolvedValue([reachAnswer({ is_member: true })]);
    tx.research_projects.findUnique.mockResolvedValue(
      projectRow({ archived_at: new Date('2026-06-01T00:00:00Z') }),
    );

    await expect(
      service.move(
        projectId,
        milestoneId,
        { stage: MilestoneStage.PROPOSAL, position: 0 },
        memberId,
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.CONFLICT,
      code: domainErrorCodes.projects.projectArchived,
    });
  });
});

describe('the milestone stage rule', () => {
  it('allows a card to stay where it is', () => {
    expect(isStageChangeAllowed(MilestoneStage.IDEA, MilestoneStage.IDEA)).toBe(
      true,
    );
  });

  it('allows a card to advance by one stage', () => {
    expect(
      isStageChangeAllowed(MilestoneStage.IDEA, MilestoneStage.PROPOSAL),
    ).toBe(true);
  });

  it('refuses a move that skips a stage', () => {
    expect(
      isStageChangeAllowed(MilestoneStage.IDEA, MilestoneStage.APPROVED),
    ).toBe(false);
  });

  it('refuses a move that goes backwards', () => {
    expect(
      isStageChangeAllowed(MilestoneStage.PROPOSAL, MilestoneStage.IDEA),
    ).toBe(false);
  });

  it('refuses a backwards move with the stage code', async () => {
    const { service, prisma, tx } = setupMilestones();
    prisma.$queryRaw.mockResolvedValue([reachAnswer({ is_member: true })]);
    tx.project_milestones.findFirst.mockResolvedValue(
      milestoneRow({ stage: MilestoneStage.PROPOSAL }),
    );

    await expect(
      service.move(
        projectId,
        milestoneId,
        { stage: MilestoneStage.IDEA, position: 0 },
        memberId,
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.BAD_REQUEST,
      code: domainErrorCodes.projects.projectMilestoneStageInvalid,
    });
    expect(tx.project_milestones.update).not.toHaveBeenCalled();
  });

  it('refuses a skipped stage with the stage code', async () => {
    const { service, prisma, tx } = setupMilestones();
    prisma.$queryRaw.mockResolvedValue([reachAnswer({ is_member: true })]);
    tx.project_milestones.findFirst.mockResolvedValue(
      milestoneRow({ stage: MilestoneStage.IDEA }),
    );

    await expect(
      service.move(
        projectId,
        milestoneId,
        { stage: MilestoneStage.APPROVED, position: 0 },
        memberId,
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.BAD_REQUEST,
      code: domainErrorCodes.projects.projectMilestoneStageInvalid,
    });
  });

  it('maps the database stage guard onto the same code', async () => {
    const { service, prisma, tx } = setupMilestones();
    prisma.$queryRaw.mockResolvedValue([reachAnswer({ is_member: true })]);
    tx.project_milestones.findFirst.mockResolvedValue(milestoneRow());
    tx.project_milestones.findMany.mockResolvedValue([]);
    tx.project_milestones.update.mockRejectedValue({
      code: 'P2010',
      message:
        'project_milestone_stage_invalid: a milestone stage advances one step at a time',
      meta: {
        driverAdapterError: {
          cause: {
            originalCode: '23514',
            originalMessage:
              'project_milestone_stage_invalid: a milestone stage advances one step at a time',
          },
        },
      },
    });

    await expect(
      service.move(
        projectId,
        milestoneId,
        { stage: MilestoneStage.PROPOSAL, position: 0 },
        memberId,
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.BAD_REQUEST,
      code: domainErrorCodes.projects.projectMilestoneStageInvalid,
    });
  });
});
