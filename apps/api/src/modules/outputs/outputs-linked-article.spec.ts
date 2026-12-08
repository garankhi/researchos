import { HttpStatus } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { OutputType, PrismaService } from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import { describe, expect, it, vi } from 'vitest';
import { ProvenanceService } from '../provenance/provenance.service.js';
import { RecordsService } from '../records/records.service.js';
import { ArticleCreationUploadService } from '../storage/article-creation-upload.service.js';
import { OutputsController } from './outputs.controller.js';
import { OutputsService } from './outputs.service.js';
import type { CreateArticleDto } from './dto/create-article.dto.js';

/**
 * The article a work belongs to.
 *
 * A Dataset, a Software or a Report can accompany an article: the code
 * and the data of a paper, the technical report that goes with it. The
 * relation is stored as a link with the new link type LINKED_ARTICLE —
 * the source is the new work, the target is the article — and the article
 * must be an article of the current user.
 */
describe('the article a work is linked to', () => {
  const callerId = '11111111-1111-4111-8111-111111111111';
  const otherUserId = '22222222-2222-4222-8222-222222222222';
  const outputId = '33333333-3333-4333-8333-333333333333';
  const revisionId = '44444444-4444-4444-8444-444444444444';
  const linkedArticleId = '55555555-5555-4555-8555-555555555555';

  const createPrismaMock = () => {
    const tx = {
      $queryRaw: vi.fn(),
      research_outputs: {
        create: vi.fn().mockResolvedValue({ id: outputId }),
        findUnique: vi.fn().mockResolvedValue(null),
        update: vi.fn().mockResolvedValue({}),
      },
      output_revisions: {
        create: vi.fn().mockResolvedValue({ id: revisionId }),
        findUnique: vi.fn(),
        findUniqueOrThrow: vi.fn(),
        update: vi.fn().mockResolvedValue({}),
      },
      output_authors: {
        createMany: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      output_topics: {
        createMany: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      output_links: {
        create: vi.fn().mockResolvedValue({ id: 'link-id' }),
      },
      users: { count: vi.fn().mockResolvedValue(0) },
      research_topics: { count: vi.fn().mockResolvedValue(0) },
    };

    return {
      tx,
      $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
      $queryRaw: vi.fn(),
      research_outputs: {
        findUnique: vi.fn().mockResolvedValue(null),
        findMany: vi.fn(),
        update: vi.fn(),
      },
      output_revisions: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn(),
        update: vi.fn(),
      },
      output_topics: { findMany: vi.fn() },
    };
  };

  const setupController = async (
    prismaMock: ReturnType<typeof createPrismaMock>,
  ) => {
    const moduleRef = await Test.createTestingModule({
      controllers: [OutputsController],
      providers: [
        OutputsService,
        { provide: PrismaService, useValue: prismaMock },
        {
          provide: ProvenanceService,
          useValue: {
            confirmField: vi.fn(),
            recordProvenance: vi.fn(),
            isFieldLocked: vi.fn(),
          },
        },
        { provide: ArticleCreationUploadService, useValue: {} },
        {
          provide: RecordsService,
          useValue: {
            canLinkTo: vi.fn().mockResolvedValue(true),
            // The published state of a record follows the works that
            // report it, so every write path asks the records module to
            // recompute it.
            syncPublishedState: vi.fn().mockResolvedValue(undefined),
            syncPublishedStateForOutput: vi.fn().mockResolvedValue(undefined),
            linkedRecordIds: vi.fn().mockResolvedValue([]),
            findLinkedRecords: vi.fn().mockResolvedValue([]),
          },
        },
      ],
    }).compile();

    return moduleRef.get<OutputsController>(OutputsController);
  };

  /**
   * Answers the queries the service makes around the creation.
   *
   * The queries are answered by their SQL rather than by their position,
   * because the service makes several of them — the researcher check, the
   * advisory lock, the previous submission, the kind of the linked
   * article — and a positional mock would break whenever one of them
   * changed.
   */
  const answerCreationQueries = (
    prismaMock: ReturnType<typeof createPrismaMock>,
    linkedArticleType: string = OutputType.ARTICLE,
  ) => {
    prismaMock.tx.$queryRaw.mockImplementation(async (query: unknown) => {
      const sql = Array.isArray(query)
        ? query.join(' ')
        : typeof query === 'string'
          ? query
          : String((query as { text?: string })?.text ?? '');

      if (sql.includes('is_researcher')) {
        return [{ allowed: true }];
      }
      if (sql.includes('clock_timestamp')) {
        return [{ now: new Date('2026-12-08T00:00:00.000Z') }];
      }
      if (sql.includes('output_type')) {
        return [{ output_type: linkedArticleType }];
      }
      // The advisory lock, and any other bookkeeping query.
      return [];
    });
  };

  /**
   * The linked article exists and belongs to the caller.
   *
   * The idempotency lookup and the linked-article lookup both read
   * `research_outputs` by id, so the mock answers by the shape of the
   * argument: the idempotency lookup names the create key, the article
   * lookup does not.
   */
  const answerLinkedArticle = (
    prismaMock: ReturnType<typeof createPrismaMock>,
    article: { id: string; owner_id: string } | null,
  ) => {
    prismaMock.tx.research_outputs.findUnique.mockImplementation(
      async (args: { where: Record<string, unknown> }) => {
        if ('created_by_create_idempotency_key' in args.where) {
          return null;
        }
        return article;
      },
    );
  };

  const createArticle = (overrides: Partial<CreateArticleDto> = {}) =>
    ({
      title: 'A created work',
      authors: [{ displayName: 'Author' }],
      publicationDate: '2026-01-01',
      outputType: OutputType.DATASET,
      ...overrides,
    }) as unknown as CreateArticleDto;

  it('creates the link when a Dataset names an article of the caller', async () => {
    const prismaMock = createPrismaMock();
    answerCreationQueries(prismaMock);
    answerLinkedArticle(prismaMock, {
      id: linkedArticleId,
      owner_id: callerId,
    });

    const controller = await setupController(prismaMock);
    await controller.createArticle(
      callerId,
      createArticle({ linkedArticleId }),
      'key-dataset',
    );

    expect(prismaMock.tx.output_links.create).toHaveBeenCalledWith({
      data: {
        source_output_id: outputId,
        target_output_id: linkedArticleId,
        link_type: 'LINKED_ARTICLE',
        created_by: callerId,
      },
    });
  });

  it('accepts a Software and a Report as well', async () => {
    for (const outputType of [
      OutputType.DATASET,
      OutputType.SOFTWARE,
      OutputType.REPORT,
    ]) {
      const prismaMock = createPrismaMock();
      answerCreationQueries(prismaMock);
      answerLinkedArticle(prismaMock, {
        id: linkedArticleId,
        owner_id: callerId,
      });

      const controller = await setupController(prismaMock);
      await controller.createArticle(
        callerId,
        createArticle({ outputType, linkedArticleId }),
        `key-${outputType}`,
      );

      expect(prismaMock.tx.output_links.create).toHaveBeenCalledTimes(1);
    }
  });

  it('refuses a linked article on an Article and on a Patent', async () => {
    // An Article IS the article, and a Patent stands on its own, so
    // naming one there is a mistake — and a silent drop would leave the
    // caller believing the link was made.
    for (const outputType of [OutputType.ARTICLE, OutputType.PATENT]) {
      const prismaMock = createPrismaMock();
      answerCreationQueries(prismaMock);
      answerLinkedArticle(prismaMock, {
        id: linkedArticleId,
        owner_id: callerId,
      });

      const controller = await setupController(prismaMock);

      await expect(
        controller.createArticle(
          callerId,
          createArticle({ outputType, linkedArticleId }),
          `key-refused-${outputType}`,
        ),
      ).rejects.toMatchObject({
        status: HttpStatus.BAD_REQUEST,
        code: domainErrorCodes.outputs.outputLinkedArticleInvalid,
      });

      expect(prismaMock.tx.output_links.create).not.toHaveBeenCalled();
    }
  });

  it('refuses a linked article that does not exist', async () => {
    const prismaMock = createPrismaMock();
    answerCreationQueries(prismaMock);
    answerLinkedArticle(prismaMock, null);

    const controller = await setupController(prismaMock);

    await expect(
      controller.createArticle(
        callerId,
        createArticle({ linkedArticleId }),
        'key-missing',
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.NOT_FOUND,
      code: domainErrorCodes.outputs.outputLinkedArticleNotFound,
    });

    expect(prismaMock.tx.output_links.create).not.toHaveBeenCalled();
  });

  it('refuses a linked article that is not an article', async () => {
    const prismaMock = createPrismaMock();
    answerCreationQueries(prismaMock, OutputType.DATASET);
    answerLinkedArticle(prismaMock, {
      id: linkedArticleId,
      owner_id: callerId,
    });

    const controller = await setupController(prismaMock);

    await expect(
      controller.createArticle(
        callerId,
        createArticle({ linkedArticleId }),
        'key-not-an-article',
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.BAD_REQUEST,
      code: domainErrorCodes.outputs.outputLinkedArticleInvalid,
    });

    expect(prismaMock.tx.output_links.create).not.toHaveBeenCalled();
  });

  it('refuses a linked article of somebody else', async () => {
    const prismaMock = createPrismaMock();
    answerCreationQueries(prismaMock);
    answerLinkedArticle(prismaMock, {
      id: linkedArticleId,
      owner_id: otherUserId,
    });

    const controller = await setupController(prismaMock);

    await expect(
      controller.createArticle(
        callerId,
        createArticle({ linkedArticleId }),
        'key-not-owned',
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      code: domainErrorCodes.outputs.outputLinkedArticleAccessDenied,
    });

    expect(prismaMock.tx.output_links.create).not.toHaveBeenCalled();
  });

  it('writes the repository URL to the publisher link of the revision', async () => {
    const prismaMock = createPrismaMock();
    answerCreationQueries(prismaMock);

    const controller = await setupController(prismaMock);
    await controller.createArticle(
      callerId,
      createArticle({
        outputType: OutputType.SOFTWARE,
        repositoryUrl: 'https://github.com/fptu/lab-code',
      }),
      'key-software',
    );

    expect(prismaMock.tx.output_revisions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          external_url: 'https://github.com/fptu/lab-code',
        }),
      }),
    );
  });

  it('leaves the publisher link empty when no repository URL is named', async () => {
    const prismaMock = createPrismaMock();
    answerCreationQueries(prismaMock);

    const controller = await setupController(prismaMock);
    await controller.createArticle(
      callerId,
      createArticle({ outputType: OutputType.SOFTWARE }),
      'key-software-no-url',
    );

    expect(prismaMock.tx.output_revisions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ external_url: null }),
      }),
    );
  });

  it('gives a different fingerprint to each linked article', async () => {
    // The linked article is part of the submission, so a replay under the
    // same idempotency key that names another article is a different
    // submission and must be refused.
    const prismaMock = createPrismaMock();
    answerCreationQueries(prismaMock);
    answerLinkedArticle(prismaMock, {
      id: linkedArticleId,
      owner_id: callerId,
    });
    prismaMock.tx.research_outputs.findUnique.mockImplementation(
      async (args: { where: Record<string, unknown> }) => {
        if ('created_by_create_idempotency_key' in args.where) {
          return { id: outputId, create_request_hash: 'a-different-hash' };
        }
        return { id: linkedArticleId, owner_id: callerId };
      },
    );

    const controller = await setupController(prismaMock);

    await expect(
      controller.createArticle(
        callerId,
        createArticle({ linkedArticleId }),
        'key-replayed',
      ),
    ).rejects.toMatchObject({ status: HttpStatus.CONFLICT });
  });
});
