import { HttpStatus } from '@nestjs/common';
import { PrismaService } from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ObjectStorageService } from '../storage/object-storage.service.js';
import { RecordCreationUploadService } from './record-creation-upload.service.js';
import { RecordVisibility } from './record-vocabulary.js';

/**
 * The upload session of a record attachment.
 *
 * The rules it has to keep:
 *
 * - It is a plain file upload. Nothing is extracted from the object, no
 *   job is submitted, and the status it reports is the state of the FILE.
 * - It only verifies. The object has to exist and match the declared
 *   size, content type and digest; a mismatch is a conflict.
 * - An attachment may never be more widely visible than the record that
 *   carries it.
 */
describe('RecordCreationUploadService', () => {
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const uploadId = '22222222-2222-4222-8222-222222222222';
  const recordId = '33333333-3333-4333-8333-333333333333';
  const fileId = '44444444-4444-4444-8444-444444444444';
  const now = new Date('2026-12-05T00:00:00.000Z');
  const expiresAt = new Date('2026-12-06T00:00:00.000Z');
  const digest = 'a'.repeat(64);

  const uploadRow = {
    id: uploadId,
    owner_id: ownerId,
    storage_key: `record-uploads/${uploadId}`,
    file_name: 'experiment-log.csv',
    mime_type: 'text/csv',
    size_bytes: 2048n,
    sha256: digest,
    created_at: now,
    expires_at: expiresAt,
    verified_at: null,
    consumed_at: null,
    consumed_file_id: null,
    storage_deleted_at: null,
  };

  const createPrismaMock = () => {
    const tx = {
      $queryRaw: vi.fn(),
      record_creation_uploads: { update: vi.fn() },
      record_files: { create: vi.fn().mockResolvedValue({ id: fileId }) },
    };

    return {
      tx,
      $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
      $queryRaw: vi.fn(),
      record_creation_uploads: { update: vi.fn() },
      record_files: { create: vi.fn().mockResolvedValue({ id: fileId }) },
    };
  };

  const createStorageMock = () => ({
    run: vi.fn(async (operation: (storage: unknown) => Promise<unknown>) =>
      operation({
        createUploadUrl: vi.fn().mockResolvedValue({
          url: 'https://storage.test/signed',
          headers: { 'content-type': 'text/csv' },
        }),
      }),
    ),
    verifyUpload: vi.fn().mockResolvedValue(true),
  });

  type PrismaMock = ReturnType<typeof createPrismaMock>;
  type StorageMock = ReturnType<typeof createStorageMock>;

  const setup = (prismaMock: PrismaMock, storageMock: StorageMock) =>
    new RecordCreationUploadService(
      prismaMock as unknown as PrismaService,
      storageMock as unknown as ObjectStorageService,
    );

  beforeEach(() => {
    vi.resetAllMocks();
  });

  describe('the status of a session', () => {
    it('reports a session that has not been verified yet as pending', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.$queryRaw.mockResolvedValue([
        { ...uploadRow, expired: false },
      ]);
      const service = setup(prismaMock, createStorageMock());

      const status = await service.getUpload(ownerId, uploadId);

      expect(status).toMatchObject({
        uploadId,
        fileName: 'experiment-log.csv',
        mimeType: 'text/csv',
        sizeBytes: 2048,
        status: 'PENDING',
        verifiedAt: null,
      });
    });

    it('reports the file and nothing else', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.$queryRaw.mockResolvedValue([
        { ...uploadRow, expired: false },
      ]);
      const service = setup(prismaMock, createStorageMock());

      const status = await service.getUpload(ownerId, uploadId);

      // There is no metadata to report: nothing is extracted from a record
      // attachment, so the status carries the file and the session state.
      expect(Object.keys(status).sort()).toEqual([
        'expiresAt',
        'fileName',
        'mimeType',
        'sizeBytes',
        'status',
        'uploadId',
        'verifiedAt',
      ]);
    });

    it('reports a verified session as verified', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.$queryRaw.mockResolvedValue([
        { ...uploadRow, expired: false, verified_at: now },
      ]);
      const service = setup(prismaMock, createStorageMock());

      const status = await service.getUpload(ownerId, uploadId);

      expect(status.status).toBe('VERIFIED');
      expect(status.verifiedAt).toBe(now.toISOString());
    });

    it('reports an expired session as expired', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.$queryRaw.mockResolvedValue([{ ...uploadRow, expired: true }]);
      const service = setup(prismaMock, createStorageMock());

      const status = await service.getUpload(ownerId, uploadId);

      expect(status.status).toBe('EXPIRED');
    });

    it('refuses a session that belongs to somebody else', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.$queryRaw.mockResolvedValue([]);
      const service = setup(prismaMock, createStorageMock());

      await expect(service.getUpload(ownerId, uploadId)).rejects.toMatchObject({
        status: HttpStatus.NOT_FOUND,
        code: domainErrorCodes.records.recordUploadNotFound,
      });
    });
  });

  describe('the confirmation', () => {
    it('verifies an object that matches what was declared', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.$queryRaw.mockResolvedValue([
        { ...uploadRow, expired: false },
      ]);
      prismaMock.tx.$queryRaw
        .mockResolvedValueOnce([uploadRow])
        .mockResolvedValueOnce([{ now, expired: false }]);
      const storageMock = createStorageMock();
      const service = setup(prismaMock, storageMock);

      await service.confirmUpload(ownerId, uploadId);

      expect(storageMock.verifyUpload).toHaveBeenCalledWith(
        {
          key: uploadRow.storage_key,
          contentType: 'text/csv',
          sizeBytes: 2048,
          sha256: digest,
        },
        false,
      );
      expect(prismaMock.tx.record_creation_uploads.update).toHaveBeenCalledWith(
        {
          where: { id: uploadId },
          data: { verified_at: expect.any(Date) },
        },
      );
    });

    it('refuses an object whose digest does not match', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.$queryRaw.mockResolvedValue([
        { ...uploadRow, expired: false },
      ]);
      const storageMock = createStorageMock();
      storageMock.verifyUpload.mockResolvedValue(false);
      const service = setup(prismaMock, storageMock);

      await expect(
        service.confirmUpload(ownerId, uploadId),
      ).rejects.toMatchObject({
        status: HttpStatus.CONFLICT,
        code: domainErrorCodes.storage.fileConflict,
      });
      expect(
        prismaMock.tx.record_creation_uploads.update,
      ).not.toHaveBeenCalled();
    });

    it('does not extract anything from the object', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.$queryRaw.mockResolvedValue([
        { ...uploadRow, expired: false },
      ]);
      prismaMock.tx.$queryRaw
        .mockResolvedValueOnce([uploadRow])
        .mockResolvedValueOnce([{ now, expired: false }]);
      const service = setup(prismaMock, createStorageMock());

      await service.confirmUpload(ownerId, uploadId);

      // No extraction job, no full-text row, no metadata table: the
      // confirmation only marks the session verified.
      expect(
        (prismaMock.tx as Record<string, unknown>)['background_jobs'],
      ).toBeUndefined();
      expect(
        (prismaMock.tx as Record<string, unknown>)[
          'article_full_text_extractions'
        ],
      ).toBeUndefined();
      expect(prismaMock.tx.record_files.create).not.toHaveBeenCalled();
    });

    it('refuses an expired session', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.$queryRaw.mockResolvedValue([{ ...uploadRow, expired: true }]);
      const service = setup(prismaMock, createStorageMock());

      await expect(
        service.confirmUpload(ownerId, uploadId),
      ).rejects.toMatchObject({
        status: HttpStatus.GONE,
        code: domainErrorCodes.records.recordUploadExpired,
      });
    });
  });

  describe('the consumption', () => {
    it('attaches the file to the record', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.tx.$queryRaw
        .mockResolvedValueOnce([{ ...uploadRow, verified_at: now }])
        .mockResolvedValueOnce([{ now, expired: false }]);
      const service = setup(prismaMock, createStorageMock());

      await service.consumeVerifiedUpload(
        prismaMock.tx as never,
        ownerId,
        uploadId,
        recordId,
        RecordVisibility.PRIVATE,
        RecordVisibility.PRIVATE,
      );

      expect(prismaMock.tx.record_files.create).toHaveBeenCalledWith({
        data: {
          record_id: recordId,
          uploaded_by: ownerId,
          storage_key: uploadRow.storage_key,
          file_name: 'experiment-log.csv',
          mime_type: 'text/csv',
          size_bytes: 2048n,
          sha256: digest,
          visibility: RecordVisibility.PRIVATE,
        },
      });
      // The session points at the file it became. The database's
      // `ck_record_creation_upload_consumption` requires a consumed
      // session to name its file, and a session that named no file would
      // let the same upload be consumed twice.
      expect(prismaMock.tx.record_creation_uploads.update).toHaveBeenCalledWith(
        {
          where: { id: uploadId },
          data: { consumed_at: expect.any(Date), consumed_file_id: fileId },
        },
      );
    });

    it('refuses a file that is more widely visible than the record', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.tx.$queryRaw
        .mockResolvedValueOnce([{ ...uploadRow, verified_at: now }])
        .mockResolvedValueOnce([{ now, expired: false }]);
      const service = setup(prismaMock, createStorageMock());

      await expect(
        service.consumeVerifiedUpload(
          prismaMock.tx as never,
          ownerId,
          uploadId,
          recordId,
          RecordVisibility.PRIVATE,
          RecordVisibility.FPTU_COMMUNITY,
        ),
      ).rejects.toMatchObject({
        status: HttpStatus.BAD_REQUEST,
        code: domainErrorCodes.records.recordFileVisibilityTooBroad,
      });
      expect(prismaMock.tx.record_files.create).not.toHaveBeenCalled();
    });

    it('refuses a session that was never verified', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.tx.$queryRaw
        .mockResolvedValueOnce([uploadRow])
        .mockResolvedValueOnce([{ now, expired: false }]);
      const service = setup(prismaMock, createStorageMock());

      await expect(
        service.consumeVerifiedUpload(
          prismaMock.tx as never,
          ownerId,
          uploadId,
          recordId,
          RecordVisibility.PRIVATE,
          RecordVisibility.PRIVATE,
        ),
      ).rejects.toMatchObject({
        status: HttpStatus.CONFLICT,
        code: domainErrorCodes.records.recordUploadNotVerified,
      });
    });

    it('refuses a session that was already consumed', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.tx.$queryRaw
        .mockResolvedValueOnce([
          { ...uploadRow, verified_at: now, consumed_at: now },
        ])
        .mockResolvedValueOnce([{ now, expired: false }]);
      const service = setup(prismaMock, createStorageMock());

      await expect(
        service.consumeVerifiedUpload(
          prismaMock.tx as never,
          ownerId,
          uploadId,
          recordId,
          RecordVisibility.PRIVATE,
          RecordVisibility.PRIVATE,
        ),
      ).rejects.toMatchObject({
        status: HttpStatus.CONFLICT,
        code: domainErrorCodes.records.recordUploadConsumed,
      });
    });
  });
});
