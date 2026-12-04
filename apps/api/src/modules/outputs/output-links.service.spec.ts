import { HttpStatus } from '@nestjs/common';
import { PrismaService } from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OutputLinksService } from './output-links.service.js';
import { OutputLinkType } from './output-link-vocabulary.js';

/**
 * The relations between two artifacts.
 *
 * Three rules are worth a test of their own:
 *
 * - a work cannot be linked to itself,
 * - the same assertion cannot be made twice,
 * - and a link is only visible to a reader who may read BOTH ends, because
 *   a link grants no access.
 */
describe('OutputLinksService', () => {
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const otherId = '22222222-2222-4222-8222-222222222222';
  const sourceId = '33333333-3333-4333-8333-333333333333';
  const targetId = '44444444-4444-4444-8444-444444444444';
  const linkId = '55555555-5555-4555-8555-555555555555';
  const now = new Date('2026-12-05T00:00:00.000Z');

  const baseLink = {
    id: linkId,
    source_output_id: sourceId,
    target_output_id: targetId,
    link_type: OutputLinkType.PREPRINT_OF,
    created_by: ownerId,
    note: null,
    created_at: now,
  };

  const createPrismaMock = () => ({
    $queryRaw: vi.fn().mockResolvedValue([]),
    research_outputs: {
      findUnique: vi.fn().mockResolvedValue(null),
    },
    output_links: {
      findUnique: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn(),
      delete: vi.fn(),
    },
  });

  type PrismaMock = ReturnType<typeof createPrismaMock>;

  const setup = (prismaMock: PrismaMock) =>
    new OutputLinksService(prismaMock as unknown as PrismaService);

  beforeEach(() => {
    vi.resetAllMocks();
  });

  describe('creating a link', () => {
    it('refuses a work that is linked to itself', async () => {
      const prismaMock = createPrismaMock();
      const service = setup(prismaMock);

      await expect(
        service.create(sourceId, ownerId, {
          targetOutputId: sourceId,
          linkType: OutputLinkType.PREPRINT_OF,
        }),
      ).rejects.toMatchObject({
        status: HttpStatus.BAD_REQUEST,
        code: domainErrorCodes.outputs.outputLinkSelfLink,
      });
      expect(prismaMock.output_links.create).not.toHaveBeenCalled();
    });

    it('refuses a duplicate assertion', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_outputs.findUnique.mockResolvedValue({
        id: sourceId,
        owner_id: ownerId,
      });
      prismaMock.output_links.findUnique.mockResolvedValue(baseLink);

      const service = setup(prismaMock);

      await expect(
        service.create(sourceId, ownerId, {
          targetOutputId: targetId,
          linkType: OutputLinkType.PREPRINT_OF,
        }),
      ).rejects.toMatchObject({
        status: HttpStatus.CONFLICT,
        code: domainErrorCodes.outputs.outputLinkExists,
      });
      expect(prismaMock.output_links.create).not.toHaveBeenCalled();
    });

    it('refuses a caller who does not own the source work', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_outputs.findUnique.mockResolvedValue({
        id: sourceId,
        owner_id: otherId,
      });

      const service = setup(prismaMock);

      await expect(
        service.create(sourceId, ownerId, {
          targetOutputId: targetId,
          linkType: OutputLinkType.PREPRINT_OF,
        }),
      ).rejects.toMatchObject({
        status: HttpStatus.FORBIDDEN,
        code: domainErrorCodes.outputs.outputLinkAccessDenied,
      });
    });

    it('creates the link and stores the note', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_outputs.findUnique.mockResolvedValue({
        id: sourceId,
        owner_id: ownerId,
      });
      prismaMock.output_links.create.mockResolvedValue(baseLink);

      const service = setup(prismaMock);
      const result = await service.create(sourceId, ownerId, {
        targetOutputId: targetId,
        linkType: OutputLinkType.PREPRINT_OF,
        note: '  The journal version  ',
      });

      expect(result).toMatchObject({
        id: linkId,
        otherOutputId: targetId,
        linkType: OutputLinkType.PREPRINT_OF,
        direction: 'SOURCE',
      });
      expect(prismaMock.output_links.create).toHaveBeenCalledWith({
        data: {
          source_output_id: sourceId,
          target_output_id: targetId,
          link_type: OutputLinkType.PREPRINT_OF,
          created_by: ownerId,
          note: 'The journal version',
        },
      });
    });
  });

  describe('listing the links of a work', () => {
    it('labels a link from the point of view of the work it is read from', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_outputs.findUnique.mockResolvedValue({
        id: sourceId,
        owner_id: ownerId,
      });
      prismaMock.output_links.findMany.mockResolvedValue([baseLink]);
      prismaMock.$queryRaw
        .mockResolvedValueOnce([{ allowed: true }])
        .mockResolvedValueOnce([{ id: targetId }])
        .mockResolvedValueOnce([
          { id: targetId, title: 'The published paper', doi: '10.1234/x' },
        ]);

      const service = setup(prismaMock);
      const result = await service.list(sourceId, ownerId);

      expect(result).toMatchObject([
        {
          id: linkId,
          otherOutputId: targetId,
          linkType: OutputLinkType.PREPRINT_OF,
          direction: 'SOURCE',
          otherTitle: 'The published paper',
          otherDoi: '10.1234/x',
        },
      ]);
    });

    it('reads the inverse type when the work is the target of the link', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_outputs.findUnique.mockResolvedValue({
        id: targetId,
        owner_id: ownerId,
      });
      prismaMock.output_links.findMany.mockResolvedValue([baseLink]);
      prismaMock.$queryRaw
        .mockResolvedValueOnce([{ allowed: true }])
        .mockResolvedValueOnce([{ id: sourceId }])
        .mockResolvedValueOnce([
          { id: sourceId, title: 'The preprint', doi: null },
        ]);

      const service = setup(prismaMock);
      const result = await service.list(targetId, ownerId);

      expect(result).toMatchObject([
        {
          otherOutputId: sourceId,
          // The row says PREPRINT_OF; read from the target it is the
          // published version of the preprint.
          linkType: OutputLinkType.PUBLISHED_VERSION_OF,
          direction: 'TARGET',
        },
      ]);
    });

    it('leaves out a link whose other end the caller may not read', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_outputs.findUnique.mockResolvedValue({
        id: sourceId,
        owner_id: ownerId,
      });
      prismaMock.output_links.findMany.mockResolvedValue([baseLink]);
      prismaMock.$queryRaw
        .mockResolvedValueOnce([{ allowed: true }])
        // The target is invisible to the caller.
        .mockResolvedValueOnce([]);

      const service = setup(prismaMock);

      await expect(service.list(sourceId, ownerId)).resolves.toEqual([]);
    });

    it('refuses a work the caller may not read', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_outputs.findUnique.mockResolvedValue({
        id: sourceId,
        owner_id: otherId,
      });
      prismaMock.$queryRaw.mockResolvedValue([{ allowed: false }]);

      const service = setup(prismaMock);

      await expect(service.list(sourceId, otherId)).rejects.toMatchObject({
        status: HttpStatus.FORBIDDEN,
        code: domainErrorCodes.outputs.outputAccessDenied,
      });
    });
  });

  describe('removing a link', () => {
    it('refuses a link that belongs to another work', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.output_links.findUnique.mockResolvedValue(baseLink);

      const service = setup(prismaMock);

      await expect(
        service.remove('99999999-9999-4999-8999-999999999999', linkId, ownerId),
      ).rejects.toMatchObject({
        status: HttpStatus.NOT_FOUND,
        code: domainErrorCodes.outputs.outputLinkNotFound,
      });
    });

    it('refuses a caller who does not own the source work', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.output_links.findUnique.mockResolvedValue(baseLink);
      prismaMock.research_outputs.findUnique.mockResolvedValue({
        id: sourceId,
        owner_id: otherId,
      });

      const service = setup(prismaMock);

      await expect(
        service.remove(sourceId, linkId, ownerId),
      ).rejects.toMatchObject({
        status: HttpStatus.FORBIDDEN,
        code: domainErrorCodes.outputs.outputLinkAccessDenied,
      });
      expect(prismaMock.output_links.delete).not.toHaveBeenCalled();
    });

    it('removes a link of a work the caller owns', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.output_links.findUnique.mockResolvedValue(baseLink);
      prismaMock.research_outputs.findUnique.mockResolvedValue({
        id: sourceId,
        owner_id: ownerId,
      });

      const service = setup(prismaMock);
      const result = await service.remove(sourceId, linkId, ownerId);

      expect(result.id).toBe(linkId);
      expect(prismaMock.output_links.delete).toHaveBeenCalledWith({
        where: { id: linkId },
      });
    });
  });
});
