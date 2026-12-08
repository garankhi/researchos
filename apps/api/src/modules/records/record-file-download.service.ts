import { HttpStatus, Injectable } from '@nestjs/common';
import { PrismaService } from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import { CodedHttpException } from '../../common/errors/error-codes.js';
import {
  VerifiedObjectStagingService,
  type VerifiedDownload,
} from '../storage/verified-object-staging.service.js';
import { RecordsService } from './records.service.js';

/**
 * The download of a document attached to a record.
 *
 * The reach of the document is the reach of the record that carries it:
 * a file may never be more widely visible than its record, so the
 * record's audience decides who may read the bytes. The reach itself is
 * answered by `RecordsService` — the same answer the record itself
 * gives, so a reader who may read the record may read its evidence.
 */
@Injectable()
export class RecordFileDownloadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly records: RecordsService,
    private readonly staging: VerifiedObjectStagingService,
  ) {}

  async prepareDownload(
    userId: string,
    recordId: string,
    fileId: string,
    signal: AbortSignal,
  ): Promise<VerifiedDownload> {
    const file = await this.prisma.record_files.findFirst({
      where: { id: fileId.toLowerCase(), record_id: recordId.toLowerCase() },
      select: {
        storage_key: true,
        file_name: true,
        size_bytes: true,
        sha256: true,
        is_available: true,
        access_group_id: true,
      },
    });

    if (!file) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordFileNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    // A detached document is gone as far as the reader is concerned, even
    // though the payload is still in the storage.
    if (!file.is_available) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordFileNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    await this.records.assertCanViewRecord(recordId, userId);
    signal.throwIfAborted();

    const download = await this.staging.stage(file, signal);

    // The reach is checked again after the verification, because a large
    // document takes time to verify and the record may have been
    // withdrawn from the community in the meantime.
    try {
      await this.records.assertCanViewRecord(recordId, userId);
    } catch (error) {
      await download.cleanup();
      throw error;
    }
    signal.throwIfAborted();

    return download;
  }
}
