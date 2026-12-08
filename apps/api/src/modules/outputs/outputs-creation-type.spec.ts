import { BadRequestException, HttpStatus } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { OutputType, PrismaService } from '@researchos/database';
import { describe, expect, it, vi } from 'vitest';
import { ProvenanceService } from '../provenance/provenance.service.js';
import { RecordsService } from '../records/records.service.js';
import { ArticleCreationUploadService } from '../storage/article-creation-upload.service.js';
import { OutputsController } from './outputs.controller.js';
import { OutputsService } from './outputs.service.js';
import type { CreateArticleDto } from './dto/create-article.dto.js';

/**
 * The kind of work a creation may carry.
 *
 * A work created inside the platform is one of five kinds — Paper
 * (article), Dataset, Software, Report, Patent. The wider vocabulary of
 * import types exists to categorise OpenAlex pulls, and it must NOT
 * become the creation menu.
 *
 * The column is a plain `varchar(50)`, so the service has to hold the
 * line itself: the DTO narrows the field, and the service checks it again
 * before it reaches the column.
 */
describe('the output type of a work created inside the platform', () => {
  const callerId = '11111111-1111-4111-8111-111111111111';
  const outputId = '33333333-3333-4333-8333-333333333333';
  const revisionId = '44444444-4444-4444-8444-444444444444';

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
   * advisory lock, the previous submission — and a positional mock would
   * break whenever one of them changed.
   */
  const answerCreationQueries = (
    prismaMock: ReturnType<typeof createPrismaMock>,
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
        return [{ now: new Date('2026-12-05T00:00:00.000Z') }];
      }
      // The advisory lock, and any other bookkeeping query.
      return [];
    });
  };

  // The helper takes the raw string on purpose: some of the cases below
  // name a type the platform must refuse, and a DTO type would make those
  // unrepresentable. The cast is where the "this is not a legal DTO"
  // boundary is drawn, and it is deliberate.
  const createArticle = (outputType?: string) =>
    ({
      title: 'A created work',
      authors: [{ displayName: 'Author' }],
      publicationDate: '2026-01-01',
      outputType,
    }) as unknown as CreateArticleDto;

  const THE_FIVE = [
    OutputType.ARTICLE,
    OutputType.DATASET,
    OutputType.SOFTWARE,
    OutputType.REPORT,
    OutputType.PATENT,
  ];

  it('writes each of the five creation types to the revision', async () => {
    for (const outputType of THE_FIVE) {
      const prismaMock = createPrismaMock();
      answerCreationQueries(prismaMock);

      const controller = await setupController(prismaMock);
      await controller.createArticle(
        callerId,
        createArticle(outputType),
        `key-${outputType}`,
      );

      expect(prismaMock.tx.output_revisions.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ output_type: outputType }),
        }),
      );
    }
  });

  it('defaults to an Article when the type is not named', async () => {
    const prismaMock = createPrismaMock();
    answerCreationQueries(prismaMock);

    const controller = await setupController(prismaMock);
    await controller.createArticle(callerId, createArticle(), 'key-default');

    expect(prismaMock.tx.output_revisions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ output_type: OutputType.ARTICLE }),
      }),
    );
  });

  it('refuses a type of the import vocabulary', async () => {
    // `BOOK_CHAPTER` and `RETRACTION` are legitimate output types
    // elsewhere — the import path and the revision editor accept them —
    // but they are not something a person may create here.
    for (const outputType of [
      OutputType.BOOK_CHAPTER,
      OutputType.RETRACTION,
      OutputType.PREPRINT,
      OutputType.POSTER,
    ]) {
      const prismaMock = createPrismaMock();
      answerCreationQueries(prismaMock);

      const controller = await setupController(prismaMock);

      await expect(
        controller.createArticle(
          callerId,
          createArticle(outputType),
          `key-refused-${outputType}`,
        ),
      ).rejects.toMatchObject({
        status: HttpStatus.BAD_REQUEST,
      });

      // The refusal names the field and the code, so the frontend can put
      // the message next to the input that caused it.
      await expect(
        controller.createArticle(
          callerId,
          createArticle(outputType),
          `key-refused-again-${outputType}`,
        ),
      ).rejects.toSatisfy(
        (error: unknown) =>
          error instanceof BadRequestException &&
          JSON.stringify(error.getResponse()).includes('output_type_invalid'),
      );

      expect(prismaMock.tx.output_revisions.create).not.toHaveBeenCalled();
    }
  });

  it('refuses a type that is not an output type at all', async () => {
    const prismaMock = createPrismaMock();
    answerCreationQueries(prismaMock);

    const controller = await setupController(prismaMock);

    await expect(
      controller.createArticle(
        callerId,
        createArticle('SOMETHING_ELSE'),
        'key-unknown',
      ),
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof BadRequestException &&
        JSON.stringify(error.getResponse()).includes('output_type_invalid'),
    );

    expect(prismaMock.tx.output_revisions.create).not.toHaveBeenCalled();
  });

  it('treats a submission naming another type as another submission', async () => {
    // The kind is part of the fingerprint, so a replay under the same
    // idempotency key that names a different kind is a different
    // submission and must be refused rather than silently returning the
    // first work.
    const prismaMock = createPrismaMock();
    answerCreationQueries(prismaMock);
    prismaMock.tx.research_outputs.findUnique.mockResolvedValue({
      id: outputId,
      create_request_hash: 'a-different-hash',
    });

    const controller = await setupController(prismaMock);

    await expect(
      controller.createArticle(
        callerId,
        createArticle(OutputType.DATASET),
        'key-replayed',
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.CONFLICT,
    });

    expect(prismaMock.tx.output_revisions.create).not.toHaveBeenCalled();
  });

  it('gives a different fingerprint to each of the five types', async () => {
    const hashes = new Set<string>();

    for (const outputType of THE_FIVE) {
      const prismaMock = createPrismaMock();
      answerCreationQueries(prismaMock);

      const controller = await setupController(prismaMock);
      await controller.createArticle(
        callerId,
        createArticle(outputType),
        `key-hash-${outputType}`,
      );

      const created = prismaMock.tx.research_outputs.create.mock.calls[0][0];
      hashes.add(created.data.create_request_hash);
    }

    expect(hashes.size).toBe(THE_FIVE.length);
  });
});
