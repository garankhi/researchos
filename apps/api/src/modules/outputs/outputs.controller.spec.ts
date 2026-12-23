import { BadRequestException, HttpStatus } from '@nestjs/common';
import { domainErrorCodes } from '@researchos/error-codes';
import { Test } from '@nestjs/testing';
import {
  OutputAudience,
  OutputFileVisibility,
  OutputImportState,
  OutputScopeType,
  OutputSharingStatus,
  PrismaService,
  PublicationStatusEnum,
} from '@researchos/database';
import { describe, expect, it, vi } from 'vitest';
import { ProvenanceService } from '../provenance/provenance.service.js';
import { RecordsService } from '../records/records.service.js';
import { ArticleCreationUploadService } from '../storage/article-creation-upload.service.js';
import { ListOutputsQueryDto } from './dto/list-outputs-query.dto.js';
import { OutputsController } from './outputs.controller.js';
import { OutputsService } from './outputs.service.js';

describe('OutputsController & OutputsService', () => {
  const callerId = '11111111-1111-4111-8111-111111111111';
  const otherUserId = '22222222-2222-4222-8222-222222222222';
  const outputId = '33333333-3333-4333-8333-333333333333';
  const pinnedRevId = '44444444-4444-4444-8444-444444444444';
  const groupId = '55555555-5555-4555-8555-555555555555';
  const fileId = '66666666-6666-4666-8666-666666666666';

  const mockSharedOutput = {
    id: outputId,
    doi: '10.1234/test.2026',
    owner_id: otherUserId,
    created_by: otherUserId,
    sharing_status: OutputSharingStatus.SHARED,
    current_release_id: pinnedRevId,
    scope_type: OutputScopeType.PERSONAL,
    scope_group_id: null,
    scope_project_id: null,
    audience: OutputAudience.FPTU_COMMUNITY,
    access_group_id: null,
    provenance_tag: 'PAPER',
    import_state: OutputImportState.ACCEPTED,
    last_synced_at: null,
    first_shared_at: new Date('2026-11-11T00:00:00.000Z'),
    archived_at: null,
    created_at: new Date('2026-11-10T12:00:00.000Z'),
    updated_at: new Date('2026-11-11T00:00:00.000Z'),
    output_authors: [
      {
        id: '77777777-7777-4777-8777-777777777777',
        output_id: outputId,
        user_id: otherUserId,
        author_name_string: 'Prof. Author',
        author_order: 1,
        is_corresponding_author: true,
      },
    ],
  };

  const mockPinnedRevision = {
    id: pinnedRevId,
    output_id: outputId,
    revision_no: 1,
    title: 'Pinned Research Publication',
    abstract: 'Abstract of the pinned publication',
    venue: 'Journal of Software',
    publisher: 'FPT Press',
    publication_year: 2026,
    publication_status: PublicationStatusEnum.PUBLISHED,
    output_type: 'PAPER',
    external_url: 'https://doi.org/10.1234/test.2026',
    authors_snapshot: [],
    created_by: otherUserId,
    released_by: otherUserId,
    released_at: new Date('2026-11-11T00:00:00.000Z'),
    created_at: new Date('2026-11-10T12:00:00.000Z'),
    updated_at: new Date('2026-11-11T00:00:00.000Z'),
  };

  const mockOutputTopics = [
    {
      output_id: outputId,
      revision_id: pinnedRevId,
      topic_id: '88888888-8888-4888-8888-888888888888',
      added_by: otherUserId,
      created_at: new Date('2026-11-10T12:00:00.000Z'),
      research_topics: {
        id: '88888888-8888-4888-8888-888888888888',
        name: 'Machine Learning',
        research_subfields: {
          id: '99999999-9999-4999-8999-999999999999',
          name: 'Artificial Intelligence',
          research_fields: {
            id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            name: 'Computer Science',
          },
        },
      },
    },
  ];

  const createTxMock = () => ({
    $queryRaw: vi.fn(),
    research_outputs: { findMany: vi.fn() },
    record_output_links: { findMany: vi.fn().mockResolvedValue([]) },
    output_revisions: { findMany: vi.fn() },
    output_topics: { findMany: vi.fn() },
    output_figures: { findMany: vi.fn().mockResolvedValue([]) },
    researcher_profiles: { findMany: vi.fn().mockResolvedValue([]) },
  });

  const createPrismaMock = (tx = createTxMock()) => ({
    tx,
    $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
    $queryRaw: vi.fn(),
    research_outputs: {
      findUnique: vi.fn(),
      findMany: tx.research_outputs.findMany,
    },
    record_output_links: {
      findMany: tx.record_output_links.findMany,
    },
    output_revisions: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: tx.output_revisions.findMany,
    },
    output_topics: {
      findMany: tx.output_topics.findMany,
    },
    output_figures: {
      findMany: tx.output_figures.findMany,
    },
    output_authors: {
      findMany: vi.fn(),
    },
    researcher_profiles: {
      findMany: vi.fn().mockResolvedValue([]),
    },
  });

  const setupController = async (
    prismaMock: ReturnType<typeof createPrismaMock>,
  ) => {
    const moduleRef = await Test.createTestingModule({
      controllers: [OutputsController],
      providers: [
        OutputsService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: ProvenanceService, useValue: { confirmField: vi.fn() } },
        { provide: ArticleCreationUploadService, useValue: {} },
        {
          provide: RecordsService,
          useValue: { canLinkTo: vi.fn().mockResolvedValue(true) },
        },
      ],
    }).compile();

    return {
      controller: moduleRef.get<OutputsController>(OutputsController),
      service: moduleRef.get<OutputsService>(OutputsService),
    };
  };

  describe('findAll', () => {
    it('returns a paginated list of visible outputs with pinned revisions, authors, and topics', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.tx.$queryRaw
        .mockResolvedValueOnce([{ total: 1n }])
        .mockResolvedValueOnce([{ id: outputId }])
        .mockResolvedValueOnce([{ id: outputId, allowed: true }])
        .mockResolvedValueOnce([]) // restricted files
        .mockResolvedValueOnce([]); // groups
      prismaMock.research_outputs.findMany.mockResolvedValue([
        mockSharedOutput,
      ]);
      prismaMock.output_revisions.findMany.mockResolvedValue([
        mockPinnedRevision,
      ]);
      prismaMock.output_topics.findMany.mockResolvedValue(mockOutputTopics);

      const { controller } = await setupController(prismaMock);
      const result = await controller.findAll(callerId, { page: 1, limit: 10 });

      expect(result.items).toHaveLength(1);
      expect(result.items[0].downloadablePdf).toBeUndefined();
      expect(result.items[0]).toEqual(
        expect.objectContaining({
          id: outputId,
          doi: '10.1234/test.2026',
          ownerId: otherUserId,
          sharingStatus: OutputSharingStatus.SHARED,
          currentReleaseId: pinnedRevId,
          currentRevision: expect.objectContaining({
            id: pinnedRevId,
            title: 'Pinned Research Publication',
            publicationYear: 2026,
          }),
          authors: [
            expect.objectContaining({
              authorNameString: 'Prof. Author',
              authorOrder: 1,
            }),
          ],
          topics: [
            expect.objectContaining({
              topicName: 'Machine Learning',
              subfieldName: 'Artificial Intelligence',
              fieldName: 'Computer Science',
            }),
          ],
        }),
      );
      expect(result.meta).toEqual({
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      });
    });

    it('reports whether the caller may change the audience of each listed work', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.tx.$queryRaw
        .mockResolvedValueOnce([{ total: 1n }])
        .mockResolvedValueOnce([{ id: outputId }])
        .mockResolvedValueOnce([{ id: outputId, allowed: true }])
        .mockResolvedValueOnce([]) // restricted files
        .mockResolvedValueOnce([]); // groups
      prismaMock.research_outputs.findMany.mockResolvedValue([
        mockSharedOutput,
      ]);
      prismaMock.output_revisions.findMany.mockResolvedValue([
        mockPinnedRevision,
      ]);
      prismaMock.output_topics.findMany.mockResolvedValue([]);

      const { controller } = await setupController(prismaMock);
      const result = await controller.findAll(callerId, { page: 1, limit: 10 });

      // The database decides, so the list asks it once for the whole page
      // instead of assuming the capability is off.
      expect(result.items[0].canChangeVisibility).toBe(true);
    });

    it('reports a work whose audience the caller may not change', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.tx.$queryRaw
        .mockResolvedValueOnce([{ total: 1n }])
        .mockResolvedValueOnce([{ id: outputId }])
        .mockResolvedValueOnce([{ id: outputId, allowed: false }])
        .mockResolvedValueOnce([]) // restricted files
        .mockResolvedValueOnce([]); // groups
      prismaMock.research_outputs.findMany.mockResolvedValue([
        mockSharedOutput,
      ]);
      prismaMock.output_revisions.findMany.mockResolvedValue([
        mockPinnedRevision,
      ]);
      prismaMock.output_topics.findMany.mockResolvedValue([]);

      const { controller } = await setupController(prismaMock);
      const result = await controller.findAll(callerId, { page: 1, limit: 10 });

      expect(result.items[0].canChangeVisibility).toBe(false);
    });

    it('filters shared releases before paginating Home and fetches only authorized release PDFs', async () => {
      const sharedAt = '2026-11-11T00:00:00.123456Z';
      const olderOutputId = '33333333-3333-4333-8333-333333333332';
      const prismaMock = createPrismaMock();
      prismaMock.tx.$queryRaw
        .mockResolvedValueOnce([{ total: 2n }])
        .mockResolvedValueOnce([
          { id: outputId, sharedAt },
          { id: olderOutputId, sharedAt },
        ])
        .mockResolvedValueOnce([
          { output_id: outputId, id: fileId, file_name: 'paper.pdf' },
        ])
        .mockResolvedValueOnce([{ id: outputId, allowed: true }])
        .mockResolvedValueOnce([]) // restricted files
        .mockResolvedValueOnce([]); // groups
      prismaMock.tx.research_outputs.findMany.mockResolvedValue([
        mockSharedOutput,
      ]);
      prismaMock.tx.output_revisions.findMany.mockResolvedValue([
        mockPinnedRevision,
      ]);
      prismaMock.tx.output_topics.findMany.mockResolvedValue([]);

      const { controller } = await setupController(prismaMock);
      const result = await controller.findHomeFeed(callerId, { limit: 1 });

      const [[count], [page], [pdf]] = prismaMock.tx.$queryRaw.mock.calls;
      for (const query of [count, page]) {
        expect(query.sql).toContain('can_view_output');
        expect(query.sql).toContain("o.sharing_status = 'SHARED'");
        expect(query.sql).toContain('release.released_at IS NOT NULL');
      }
      expect(page.sql).toContain('ORDER BY o.first_shared_at DESC, o.id DESC');
      expect(page.values).toContain(2);
      expect(pdf.join('')).toContain('rf.revision_id = o.current_release_id');
      expect(pdf.join('')).toContain('can_view_output_file');
      expect(pdf.join('')).toContain("lower(f.mime_type) = 'application/pdf'");
      expect(prismaMock.tx.research_outputs.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: { in: [outputId] } } }),
      );
      expect(result.items[0].downloadablePdf).toEqual({
        id: fileId,
        fileName: 'paper.pdf',
      });
      expect(result.meta).toEqual({
        total: 2,
        nextCursor: `${sharedAt}~${outputId}`,
      });
    });

    it('continues Home after the cursor even when that work is archived', async () => {
      const sharedAt = '2026-11-11T00:00:00.123456Z';
      const archivedOutputId = '33333333-3333-4333-8333-333333333334';
      const prismaMock = createPrismaMock();
      prismaMock.tx.$queryRaw
        .mockResolvedValueOnce([{ total: 1n }])
        .mockResolvedValueOnce([{ id: outputId, sharedAt }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: outputId, allowed: true }])
        .mockResolvedValueOnce([]) // restricted files
        .mockResolvedValueOnce([]); // groups
      prismaMock.tx.research_outputs.findMany.mockResolvedValue([
        mockSharedOutput,
      ]);
      prismaMock.tx.output_revisions.findMany.mockResolvedValue([
        mockPinnedRevision,
      ]);
      prismaMock.tx.output_topics.findMany.mockResolvedValue([]);

      const { controller } = await setupController(prismaMock);
      const result = await controller.findHomeFeed(callerId, {
        limit: 1,
        cursor: `${sharedAt}~${archivedOutputId}`,
      });

      const [[count], [page]] = prismaMock.tx.$queryRaw.mock.calls;
      expect(count.sql).not.toContain('timestamptz');
      expect(page.sql).toContain('(o.first_shared_at, o.id) <');
      expect(page.sql).not.toContain('OFFSET');
      expect(page.values).toContain(sharedAt);
      expect(page.values).toContain(archivedOutputId);
      expect(result.items.map((item) => item.id)).toEqual([outputId]);
      expect(result.meta).toEqual({ total: 1 });
      expect(result.meta.nextCursor).toBeUndefined();
    });

    it('rejects a malformed Home cursor before querying the database', async () => {
      const prismaMock = createPrismaMock();
      const { controller } = await setupController(prismaMock);

      await expect(
        controller.findHomeFeed(callerId, {
          limit: 12,
          cursor: `2026-02-30T00:00:00.123456Z~${outputId}`,
        }),
      ).rejects.toThrow(BadRequestException);
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it('returns empty list and meta when no outputs match', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.tx.$queryRaw.mockResolvedValueOnce([{ total: 0n }]);

      const { controller } = await setupController(prismaMock);
      const result = await controller.findAll(callerId, { page: 1, limit: 20 });

      expect(result).toEqual({
        items: [],
        meta: {
          page: 1,
          limit: 20,
          total: 0,
          totalPages: 0,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
    });

    it('rejects invalid sort param with BadRequestException', async () => {
      const prismaMock = createPrismaMock();
      const { controller } = await setupController(prismaMock);

      await expect(
        controller.findAll(callerId, { sort: 'invalidSort' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('filters by author without dropping the visibility predicate', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.tx.$queryRaw
        .mockResolvedValueOnce([{ total: 0n }])
        .mockResolvedValueOnce([]);

      const { controller } = await setupController(prismaMock);
      await controller.findAll(callerId, {
        page: 1,
        limit: 20,
        authorId: callerId,
      } as ListOutputsQueryDto);

      const sql = JSON.stringify(prismaMock.tx.$queryRaw.mock.calls[0][0]);
      // The author filter finds co-authored works the caller does not own;
      // `can_view_output` still decides which rows are visible at all.
      expect(sql).toContain('output_authors oa');
      expect(sql).toContain('can_view_output');
      expect(prismaMock.tx.$queryRaw.mock.calls[0][0].values).toContain(
        callerId,
      );
    });

    it('omits the author condition when the filter is absent', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.tx.$queryRaw
        .mockResolvedValueOnce([{ total: 0n }])
        .mockResolvedValueOnce([]);

      const { controller } = await setupController(prismaMock);
      await controller.findAll(callerId, { page: 1, limit: 20 });

      expect(
        JSON.stringify(prismaMock.tx.$queryRaw.mock.calls[0][0]),
      ).not.toContain('output_authors');
    });

    it('filters by the kind of the current revision of a work', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.tx.$queryRaw
        .mockResolvedValueOnce([{ total: 0n }])
        .mockResolvedValueOnce([]);

      const { controller } = await setupController(prismaMock);
      await controller.findAll(callerId, {
        page: 1,
        limit: 20,
        outputType: 'ARTICLE',
      } as ListOutputsQueryDto);

      const sql = JSON.stringify(prismaMock.tx.$queryRaw.mock.calls[0][0]);
      // The kind lives on the revision, and the work has one current
      // revision: the released one, or the owner's own draft. The
      // filter reads the same revision the list shows, so the two can
      // never disagree about what kind a work is.
      expect(sql).toContain('output_revisions r');
      expect(sql).toContain('r.output_type');
      expect(sql).toContain('o.current_release_id');
      expect(sql).toContain('r2.released_at IS NULL');
      // The visibility predicate still decides which rows are visible.
      expect(sql).toContain('can_view_output');
      expect(prismaMock.tx.$queryRaw.mock.calls[0][0].values).toContain(
        'ARTICLE',
      );
    });

    it('omits the kind condition when the filter is absent', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.tx.$queryRaw
        .mockResolvedValueOnce([{ total: 0n }])
        .mockResolvedValueOnce([]);

      const { controller } = await setupController(prismaMock);
      await controller.findAll(callerId, { page: 1, limit: 20 });

      expect(
        JSON.stringify(prismaMock.tx.$queryRaw.mock.calls[0][0]),
      ).not.toContain('output_revisions');
    });

    it('filters a group feed by the scope, not by the affiliation banner', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.tx.$queryRaw
        .mockResolvedValueOnce([{ total: 0n }])
        .mockResolvedValueOnce([]);

      const { controller } = await setupController(prismaMock);
      await controller.findAll(callerId, {
        page: 1,
        limit: 20,
        groupId,
      } as ListOutputsQueryDto);

      const sql = JSON.stringify(prismaMock.tx.$queryRaw.mock.calls[0][0]);
      // A group's feed lists the works whose scope names that group, plus
      // the ones the group explicitly accepted.
      expect(sql).toContain('o.scope_group_id');
      // The affiliation banner is not ownership: a personal work that
      // merely carries the banner was never posted into the group, and it
      // must not appear in the group's feed.
      expect(sql).not.toContain('o.access_group_id');
    });

    it('keeps the accepted-links branch of the group feed', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.tx.$queryRaw
        .mockResolvedValueOnce([{ total: 0n }])
        .mockResolvedValueOnce([]);

      const { controller } = await setupController(prismaMock);
      await controller.findAll(callerId, {
        page: 1,
        limit: 20,
        groupId,
      } as ListOutputsQueryDto);

      const sql = JSON.stringify(prismaMock.tx.$queryRaw.mock.calls[0][0]);
      expect(sql).toContain('group_output_links gol');
      expect(sql).toContain("gol.status = 'ACCEPTED'");
    });
  });

  describe('findOne', () => {
    it('returns 404 when output does not exist', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_outputs.findUnique.mockResolvedValue(null);

      const { controller } = await setupController(prismaMock);

      await expect(
        controller.findOne('00000000-0000-0000-0000-000000000000', callerId),
      ).rejects.toMatchObject({
        status: HttpStatus.NOT_FOUND,
        code: domainErrorCodes.outputs.outputNotFound,
      });
    });

    it('returns 403 when output exists but caller has no view permission', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_outputs.findUnique.mockResolvedValue(
        mockSharedOutput,
      );
      prismaMock.$queryRaw.mockResolvedValue([{ allowed: false }]);

      const { controller } = await setupController(prismaMock);

      await expect(
        controller.findOne(outputId, callerId),
      ).rejects.toMatchObject({
        status: HttpStatus.FORBIDDEN,
        code: domainErrorCodes.outputs.outputAccessDenied,
      });
    });

    it('returns 200 with pinned revision when caller is authorized', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_outputs.findUnique.mockResolvedValue(
        mockSharedOutput,
      );
      prismaMock.$queryRaw
        .mockResolvedValueOnce([{ allowed: true }]) // can_view_output
        .mockResolvedValueOnce([{ allowed: false }]) // can_change_output_visibility
        .mockResolvedValueOnce([
          {
            output_id: outputId,
            id: groupId,
            name: 'AI & Machine Learning Lab',
          },
        ]) // groups
        .mockResolvedValueOnce([
          {
            output_id: outputId,
            id: 'f1',
            file_name: 'paper.pdf',
            mime_type: 'Application/PDF',
            size_bytes: 42n,
            request_id: 'r1',
            request_status: 'PENDING',
          },
          {
            output_id: outputId,
            id: 'f2',
            file_name: 'data.zip',
            mime_type: 'application/zip',
            size_bytes: 7n,
            request_id: null,
            request_status: null,
          },
        ]);
      prismaMock.output_revisions.findUnique.mockResolvedValue(
        mockPinnedRevision,
      );
      prismaMock.output_topics.findMany.mockResolvedValue(mockOutputTopics);

      const { controller } = await setupController(prismaMock);
      const result = await controller.findOne(outputId, callerId);

      expect(result.id).toBe(outputId);
      expect(result.currentRevision?.id).toBe(pinnedRevId);
      expect(result.currentRevision?.title).toBe('Pinned Research Publication');
      expect(result.topics).toHaveLength(1);
      expect(result.group).toEqual({
        id: groupId,
        name: 'AI & Machine Learning Lab',
      });
      expect(result.hasRestrictedPdf).toBe(true);
      expect(result.requestableFiles).toEqual([
        {
          id: 'f1',
          fileName: 'paper.pdf',
          mimeType: 'Application/PDF',
          sizeBytes: 42,
          myRequest: { id: 'r1', status: 'PENDING' },
        },
        {
          id: 'f2',
          fileName: 'data.zip',
          mimeType: 'application/zip',
          sizeBytes: 7,
          myRequest: null,
        },
      ]);
      const sql = prismaMock.$queryRaw.mock.calls[3][0].join('');
      expect(sql).toContain("f.visibility = 'PRIVATE'");
      expect(sql).toContain('NOT can_view_output_file(');
    });

    it('resolves owner working copy draft revision when owner views their own unpublished DRAFT output', async () => {
      const draftOutput = {
        ...mockSharedOutput,
        owner_id: callerId,
        sharing_status: OutputSharingStatus.DRAFT,
        current_release_id: null,
      };

      const draftRev = {
        ...mockPinnedRevision,
        id: 'draft-rev-id',
        released_at: null,
        title: 'Owner Working Copy Draft',
      };

      const prismaMock = createPrismaMock();
      prismaMock.research_outputs.findUnique.mockResolvedValue(draftOutput);
      prismaMock.$queryRaw.mockResolvedValue([{ allowed: true }]);
      prismaMock.output_revisions.findFirst.mockResolvedValue(draftRev);
      prismaMock.output_topics.findMany.mockResolvedValue([]);

      const { controller } = await setupController(prismaMock);
      const result = await controller.findOne(outputId, callerId);

      expect(result.currentReleaseId).toBeNull();
      expect(result.currentRevision?.title).toBe('Owner Working Copy Draft');
    });
  });

  describe('findRevisions', () => {
    it('returns 404 when output is missing', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_outputs.findUnique.mockResolvedValue(null);

      const { controller } = await setupController(prismaMock);

      await expect(
        controller.findRevisions(
          '00000000-0000-0000-0000-000000000000',
          callerId,
        ),
      ).rejects.toMatchObject({
        status: HttpStatus.NOT_FOUND,
        code: domainErrorCodes.outputs.outputNotFound,
      });
    });

    it('returns 403 when caller is not allowed', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_outputs.findUnique.mockResolvedValue(
        mockSharedOutput,
      );
      prismaMock.$queryRaw.mockResolvedValue([{ allowed: false }]);

      const { controller } = await setupController(prismaMock);

      await expect(
        controller.findRevisions(outputId, callerId),
      ).rejects.toMatchObject({
        status: HttpStatus.FORBIDDEN,
        code: domainErrorCodes.outputs.outputAccessDenied,
      });
    });

    it('returns revisions ordered by revision number descending', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_outputs.findUnique.mockResolvedValue(
        mockSharedOutput,
      );
      prismaMock.$queryRaw.mockResolvedValue([{ allowed: true }]);
      prismaMock.output_revisions.findMany.mockResolvedValue([
        { ...mockPinnedRevision, revision_no: 2 },
        { ...mockPinnedRevision, id: 'rev-1', revision_no: 1 },
      ]);

      const { controller } = await setupController(prismaMock);
      const result = await controller.findRevisions(outputId, callerId);

      expect(result).toHaveLength(2);
      expect(result[0].revisionNo).toBe(2);
      expect(result[1].revisionNo).toBe(1);
    });
  });

  describe('findFiles', () => {
    it('returns files visible to the caller via can_view_output_file', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_outputs.findUnique.mockResolvedValue(
        mockSharedOutput,
      );
      prismaMock.$queryRaw
        .mockResolvedValueOnce([{ allowed: true }]) // assertCanViewOutput
        .mockResolvedValueOnce([
          {
            id: fileId,
            output_id: outputId,
            file_name: 'paper.pdf',
            mime_type: 'application/pdf',
            size_bytes: 2048n,
            sha256: 'hash123',
            visibility: OutputFileVisibility.FPTU_COMMUNITY,
            access_group_id: null,
            uploaded_at: new Date('2026-11-11T00:00:00.000Z'),
            is_current_release_attachment: true,
          },
        ]);

      const { controller } = await setupController(prismaMock);
      const result = await controller.findFiles(outputId, callerId);

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual({
        id: fileId,
        outputId,
        fileName: 'paper.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 2048,
        sha256: 'hash123',
        visibility: OutputFileVisibility.FPTU_COMMUNITY,
        accessGroupId: null,
        uploadedAt: '2026-11-11T00:00:00.000Z',
        isCurrentReleaseAttachment: true,
      });
    });
  });
});
