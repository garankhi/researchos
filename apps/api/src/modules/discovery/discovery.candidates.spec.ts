import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { PrismaService, SearchEntityType } from '@researchos/database';
import { describe, expect, it, vi } from 'vitest';
import { DiscoveryService } from './discovery.service.js';

const actorId = '11111111-1111-4111-8111-111111111111';
const researcherId = '22222222-2222-4222-8222-222222222222';
const memberId = '33333333-3333-4333-8333-333333333333';

interface RawSql {
  strings: string[];
  values: unknown[];
}

/**
 * A Prisma double for the discovery service.
 *
 * The candidate query runs a count first and a page second, so the two
 * answers are queued in that order.
 */
function createPrismaMock() {
  const tx = {
    $executeRawUnsafe: vi.fn().mockResolvedValue(0),
    $queryRaw: vi.fn(),
  };
  const prisma = {
    tx,
    $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
  };
  return prisma;
}

/**
 * The SQL text of a raw-query call.
 */
function sqlOf(call: unknown[]): RawSql {
  return call[0] as RawSql;
}

/**
 * The SQL text of a raw-query call, as one string.
 */
function sqlText(call: unknown[]): string {
  return sqlOf(call).strings.join(' ');
}

/**
 * A researcher row of the index, as the candidate query returns it.
 */
function candidateRow(overrides: Record<string, unknown> = {}) {
  return {
    entity_id: researcherId,
    title: 'TS. Nguyễn Văn A',
    authors_text: 'Nguyễn Văn A',
    avatar_storage_key: null,
    rank: 0.5,
    ...overrides,
  };
}

describe('DiscoveryService.findUserCandidates', () => {
  it('reads the RESEARCHER slice of the search index', async () => {
    const prisma = createPrismaMock();
    prisma.tx.$queryRaw
      .mockResolvedValueOnce([{ total: 1n }])
      .mockResolvedValueOnce([candidateRow()]);
    const service = new DiscoveryService(
      prisma as unknown as PrismaService,
    );

    await service.findUserCandidates(actorId, {
      q: 'nguyen',
      page: 1,
      limit: 20,
    });

    expect(prisma.tx.$queryRaw).toHaveBeenCalledTimes(2);

    const countSql = sqlText(prisma.tx.$queryRaw.mock.calls[0]);
    expect(countSql).toContain('visible_search_index(');
    expect(countSql).toContain('websearch_to_tsquery(');
    expect(sqlOf(prisma.tx.$queryRaw.mock.calls[0]).values).toContain(
      SearchEntityType.RESEARCHER,
    );

    const pageSql = sqlText(prisma.tx.$queryRaw.mock.calls[1]);
    expect(pageSql).toContain('visible_search_index(');
    expect(pageSql).toContain('websearch_to_tsquery(');
    expect(pageSql).toContain('ts_rank(v.doc, q)::float8 AS rank');
    expect(sqlOf(prisma.tx.$queryRaw.mock.calls[1]).values).toContain(
      SearchEntityType.RESEARCHER,
    );
  });

  it('never reads the users table', async () => {
    const prisma = createPrismaMock();
    prisma.tx.$queryRaw
      .mockResolvedValueOnce([{ total: 1n }])
      .mockResolvedValueOnce([candidateRow()]);
    const service = new DiscoveryService(
      prisma as unknown as PrismaService,
    );

    await service.findUserCandidates(actorId, {
      q: 'nguyen',
      page: 1,
      limit: 20,
    });

    for (const call of prisma.tx.$queryRaw.mock.calls) {
      const text = sqlText(call);
      expect(text).not.toMatch(/\busers\b/);
      expect(text).not.toMatch(/\bfull_name\b/);
      expect(text).not.toMatch(/\bemail\b/);
    }
  });

  it('leaves out the members of the container and the caller', async () => {
    const prisma = createPrismaMock();
    prisma.tx.$queryRaw
      .mockResolvedValueOnce([{ total: 1n }])
      .mockResolvedValueOnce([candidateRow()]);
    const service = new DiscoveryService(
      prisma as unknown as PrismaService,
    );

    await service.findUserCandidates(
      actorId,
      { q: 'nguyen', page: 1, limit: 20 },
      [memberId],
    );

    for (const call of prisma.tx.$queryRaw.mock.calls) {
      const text = sqlText(call);
      expect(text).toContain('v.entity_id NOT IN');
      const values = sqlOf(call).values;
      expect(values).toContain(memberId);
      expect(values).toContain(actorId);
    }
  });

  it('refuses a term shorter than two characters without running a query', async () => {
    const prisma = createPrismaMock();
    const service = new DiscoveryService(
      prisma as unknown as PrismaService,
    );

    await expect(
      service.findUserCandidates(actorId, { q: ' a ', page: 1, limit: 20 }),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.tx.$queryRaw).not.toHaveBeenCalled();
  });

  it('returns an empty page when the offset is past the total', async () => {
    const prisma = createPrismaMock();
    prisma.tx.$queryRaw.mockResolvedValueOnce([{ total: 2n }]);
    const service = new DiscoveryService(
      prisma as unknown as PrismaService,
    );

    const result = await service.findUserCandidates(actorId, {
      q: 'nguyen',
      page: 5,
      limit: 20,
    });

    expect(prisma.tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      items: [],
      meta: {
        page: 5,
        limit: 20,
        total: 2,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: true,
      },
    });
  });

  it('maps a row onto the bare name and the served avatar path', async () => {
    const prisma = createPrismaMock();
    prisma.tx.$queryRaw
      .mockResolvedValueOnce([{ total: 1n }])
      .mockResolvedValueOnce([
        candidateRow({ avatar_storage_key: 'avatars/nguyen.png' }),
      ]);
    const service = new DiscoveryService(
      prisma as unknown as PrismaService,
    );

    const result = await service.findUserCandidates(actorId, {
      q: 'nguyen',
      page: 1,
      limit: 20,
    });

    expect(result.items[0]).toEqual({
      id: researcherId,
      fullName: 'Nguyễn Văn A',
      avatarUrl: `/profiles/${researcherId}/avatar`,
    });
    expect(result.meta).toMatchObject({ page: 1, limit: 20, total: 1 });
  });

  it('falls back to the index title when the row has no bare name', async () => {
    const prisma = createPrismaMock();
    prisma.tx.$queryRaw
      .mockResolvedValueOnce([{ total: 1n }])
      .mockResolvedValueOnce([candidateRow({ authors_text: null })]);
    const service = new DiscoveryService(
      prisma as unknown as PrismaService,
    );

    const result = await service.findUserCandidates(actorId, {
      q: 'nguyen',
      page: 1,
      limit: 20,
    });

    expect(result.items[0].fullName).toBe('TS. Nguyễn Văn A');
  });

  it('reads the total and the page in one snapshot', async () => {
    const prisma = createPrismaMock();
    prisma.tx.$queryRaw
      .mockResolvedValueOnce([{ total: 1n }])
      .mockResolvedValueOnce([candidateRow()]);
    const service = new DiscoveryService(
      prisma as unknown as PrismaService,
    );

    await service.findUserCandidates(actorId, {
      q: 'nguyen',
      page: 1,
      limit: 20,
    });

    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'RepeatableRead',
    });
  });
});
