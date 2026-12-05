import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, PrismaService } from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import type { UploadRequest } from '@researchos/storage';
import { CodedHttpException } from '../../common/errors/error-codes.js';
import { ObjectStorageService } from '../storage/object-storage.service.js';
import type {
  CreateRecordUploadDto,
  RecordUploadResponseDto,
  RecordUploadStatusDto,
} from './dto/record-creation-upload.dto.js';
import { RecordVisibility } from './record-vocabulary.js';

/**
 * One row of `record_creation_uploads`, as the service reads it.
 */
type RecordUpload = Prisma.record_creation_uploadsGetPayload<undefined>;

/**
 * The upload session of a record attachment.
 *
 * The session is deliberately a **plain file upload**. It prepares a
 * presigned URL, checks that the object landed and matches the declared
 * digest, and is then consumed into `record_files`. That is the whole
 * flow.
 *
 * It is NOT the Article PDF flow, and the difference is the point:
 *
 * - An Article PDF is a WORK. The outputs flow reads the title, the
 *   authors, the abstract and the publication date out of the file so
 *   the researcher does not have to type them, and it extracts the text
 *   for search.
 * - A record attachment is EVIDENCE for a claim the researcher writes by
 *   hand. There is nothing to auto-fill, and running a PDF pipeline over
 *   arbitrary research documents would be wrong.
 *
 * So this service submits no job, extracts nothing, and writes no
 * full-text row. The status it reports is the state of the FILE.
 */
@Injectable()
export class RecordCreationUploadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorageService,
  ) {}

  /**
   * Prepares a private upload session for the caller.
   *
   * The session is owner-scoped: only the caller may read its status,
   * confirm it or attach it to a record.
   */
  async createUpload(
    ownerId: string,
    input: CreateRecordUploadDto,
  ): Promise<RecordUploadResponseDto> {
    const uploadId = randomUUID();
    const key = `record-uploads/${uploadId}`;
    const sha256 = input.sha256.toLowerCase();
    const upload = await this.storage.run((storage) =>
      storage.createUploadUrl({
        key,
        contentType: input.mimeType,
        sizeBytes: input.sizeBytes,
        sha256,
      }),
    );
    const [session] = await this.prisma.$queryRaw<{ expires_at: Date }[]>`
      INSERT INTO record_creation_uploads (
        id, owner_id, storage_key, file_name, mime_type, size_bytes, sha256, expires_at
      ) VALUES (
        ${uploadId}::uuid, ${ownerId}::uuid, ${key}, ${input.fileName}, ${input.mimeType},
        ${BigInt(input.sizeBytes)}, ${sha256}, CURRENT_TIMESTAMP + interval '24 hours'
      ) RETURNING expires_at
    `;
    return {
      uploadId,
      uploadUrl: upload.url,
      headers: upload.headers,
      expiresAt: session!.expires_at.toISOString(),
    };
  }

  /**
   * The state of the caller's upload session.
   */
  async getUpload(
    ownerId: string,
    uploadId: string,
  ): Promise<RecordUploadStatusDto> {
    const upload = await this.findOwnerUpload(ownerId, uploadId);
    return this.toStatus(upload);
  }

  /**
   * Verifies that the object landed and matches what was declared.
   *
   * The check is the whole of the confirmation: the object has to exist,
   * to have the declared size and content type, and to carry the
   * declared digest. A mismatch is a conflict, and nothing is marked
   * verified.
   *
   * No job is submitted here. There is nothing to extract from a record
   * attachment, so there is nothing for a worker to do.
   */
  async confirmUpload(
    ownerId: string,
    uploadId: string,
  ): Promise<RecordUploadStatusDto> {
    const upload = await this.findOwnerUpload(ownerId, uploadId);
    if (upload.consumed_at) return this.toStatus(upload);
    this.assertUnexpired(upload.expired);
    if (upload.verified_at) return this.toStatus(upload);

    const matched = await this.storage.verifyUpload(
      this.toStorageRequest(upload),
      false,
    );
    if (!matched) {
      throw new CodedHttpException(
        domainErrorCodes.storage.fileConflict,
        HttpStatus.CONFLICT,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      const current = await this.lockOwnerUpload(tx, ownerId, uploadId);
      if (current.consumed_at || current.verified_at) return;
      this.assertUnexpired(current.expired);
      await tx.record_creation_uploads.update({
        where: { id: current.id },
        data: { verified_at: current.now },
      });
    });

    return this.getUpload(ownerId, upload.id);
  }

  /**
   * Consumes a verified upload into the durable file of a record.
   *
   * The caller is the same transaction that creates the record, so a
   * record and its attachment appear together or not at all.
   *
   * The file's visibility may never be broader than the record's own
   * audience: a finding that only its owner may read cannot carry a
   * file the whole community may read.
   */
  async consumeVerifiedUpload(
    tx: Prisma.TransactionClient,
    ownerId: string,
    uploadId: string,
    recordId: string,
    recordVisibility: RecordVisibility,
    fileVisibility: RecordVisibility,
  ): Promise<void> {
    const upload = await this.lockOwnerUpload(tx, ownerId, uploadId);
    this.assertUsable(upload, upload.expired);

    if (isBroaderThan(fileVisibility, recordVisibility)) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordFileVisibilityTooBroad,
        HttpStatus.BAD_REQUEST,
      );
    }

    const file = await tx.record_files.create({
      data: {
        record_id: recordId,
        uploaded_by: ownerId,
        storage_key: upload.storage_key,
        file_name: upload.file_name,
        mime_type: upload.mime_type,
        size_bytes: upload.size_bytes,
        sha256: upload.sha256,
        visibility: fileVisibility,
      },
    });
    // The session points at the file it became. The two are written
    // together: the database's `ck_record_creation_upload_consumption`
    // requires a consumed session to name its file, and a session that
    // named no file would let the same upload be consumed twice.
    await tx.record_creation_uploads.update({
      where: { id: upload.id },
      data: { consumed_at: upload.now, consumed_file_id: file.id },
    });
  }

  private async findOwnerUpload(
    ownerId: string,
    uploadId: string,
  ): Promise<RecordUpload & { expired: boolean }> {
    const [upload] = await this.prisma.$queryRaw<
      (RecordUpload & { expired: boolean })[]
    >`
      SELECT u.*, u.expires_at <= statement_timestamp() OR u.storage_deleted_at IS NOT NULL AS expired
      FROM record_creation_uploads u
      WHERE u.id = ${uploadId}::uuid AND u.owner_id = ${ownerId}::uuid
    `;
    if (!upload) this.throwNotFound();
    return upload;
  }

  private async lockOwnerUpload(
    tx: Prisma.TransactionClient,
    ownerId: string,
    uploadId: string,
  ): Promise<RecordUpload & { expired: boolean; now: Date }> {
    const [upload] = await tx.$queryRaw<RecordUpload[]>`
      SELECT * FROM record_creation_uploads
      WHERE id = ${uploadId}::uuid AND owner_id = ${ownerId}::uuid
      FOR UPDATE
    `;
    if (!upload) this.throwNotFound();

    // Read the database clock after acquiring the row lock, including time
    // spent waiting for it.
    const [clock] = await tx.$queryRaw<{ now: Date; expired: boolean }[]>`
      WITH clock AS (SELECT clock_timestamp() AS now)
      SELECT now, ${upload.expires_at}::timestamptz <= now AS expired FROM clock
    `;
    return {
      ...upload,
      now: clock!.now,
      expired: clock!.expired || upload.storage_deleted_at !== null,
    };
  }

  private throwNotFound(): never {
    throw new CodedHttpException(
      domainErrorCodes.records.recordUploadNotFound,
      HttpStatus.NOT_FOUND,
    );
  }

  private assertUnexpired(expired: boolean): void {
    if (expired) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordUploadExpired,
        HttpStatus.GONE,
      );
    }
  }

  private assertUsable(upload: RecordUpload, expired: boolean): void {
    if (upload.consumed_at) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordUploadConsumed,
        HttpStatus.CONFLICT,
      );
    }
    this.assertUnexpired(expired);
    if (!upload.verified_at) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordUploadNotVerified,
        HttpStatus.CONFLICT,
      );
    }
  }

  private toStorageRequest(upload: RecordUpload): UploadRequest {
    return {
      key: upload.storage_key,
      contentType: upload.mime_type,
      sizeBytes: Number(upload.size_bytes),
      sha256: upload.sha256,
    };
  }

  private toStatus(
    upload: RecordUpload & { expired: boolean },
  ): RecordUploadStatusDto {
    let status: RecordUploadStatusDto['status'] = 'PENDING';
    if (upload.consumed_at) status = 'CONSUMED';
    else if (upload.expired) status = 'EXPIRED';
    else if (upload.verified_at) status = 'VERIFIED';

    return {
      uploadId: upload.id,
      fileName: upload.file_name,
      mimeType: upload.mime_type as RecordUploadStatusDto['mimeType'],
      sizeBytes: Number(upload.size_bytes),
      expiresAt: upload.expires_at.toISOString(),
      verifiedAt: upload.verified_at?.toISOString() ?? null,
      status,
    };
  }
}

/**
 * The order of the visibility tiers.
 *
 * `PRIVATE` is the narrowest and `FPTU_COMMUNITY` the widest; there is
 * no level beyond the community, because ResearchOS is an
 * FPTU-internal platform.
 */
const VISIBILITY_ORDER: readonly RecordVisibility[] = [
  RecordVisibility.PRIVATE,
  RecordVisibility.RESEARCH_GROUP,
  RecordVisibility.FPTU_COMMUNITY,
];

/**
 * Whether one audience reaches further than another.
 *
 * A record must never expose a file more widely than itself, so the file
 * may be narrower or equal, never broader.
 */
export function isBroaderThan(
  candidate: RecordVisibility,
  reference: RecordVisibility,
): boolean {
  return (
    VISIBILITY_ORDER.indexOf(candidate) > VISIBILITY_ORDER.indexOf(reference)
  );
}
