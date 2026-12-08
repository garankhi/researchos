import { HttpStatus, Injectable } from '@nestjs/common';
import { PrismaService } from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import { CodedHttpException } from '../../common/errors/error-codes.js';
import {
  VerifiedObjectStagingService,
  type VerifiedDownload,
} from './verified-object-staging.service.js';

/**
 * The download of an output file.
 *
 * The policy question — may this reader have this file? — is answered by
 * the database function `can_view_output_file`, and the question the
 * stager answers is a different one: are the stored bytes what the
 * platform recorded?
 */
@Injectable()
export class OutputDownloadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly staging: VerifiedObjectStagingService,
  ) {}

  async prepareDownload(
    userId: string,
    fileId: string,
    signal: AbortSignal,
  ): Promise<VerifiedDownload> {
    const [file] = await this.prisma.$queryRaw<
      Array<{
        storage_key: string;
        file_name: string;
        size_bytes: bigint;
        sha256: string;
        allowed: boolean;
      }>
    >`
      SELECT storage_key, file_name, size_bytes, sha256,
             can_view_output_file(${userId}::uuid, id) AS allowed
      FROM output_files
      WHERE id = ${fileId}::uuid
    `;
    if (!file) {
      throw new CodedHttpException(
        domainErrorCodes.storage.fileNotFound,
        HttpStatus.NOT_FOUND,
      );
    }
    if (!file.allowed) {
      throw new CodedHttpException(
        domainErrorCodes.storage.fileAccessDenied,
        HttpStatus.FORBIDDEN,
      );
    }
    signal.throwIfAborted();

    const download = await this.staging.stage(file, signal);

    // A large object can take time to verify. Use the current policy again
    // before handing any bytes to the controller.
    const [access] = await this.prisma.$queryRaw<{ allowed: boolean }[]>`
      SELECT can_view_output_file(${userId}::uuid, ${fileId}::uuid) AS allowed
    `;
    if (!access?.allowed) {
      await download.cleanup();
      throw new CodedHttpException(
        domainErrorCodes.storage.fileAccessDenied,
        HttpStatus.FORBIDDEN,
      );
    }
    signal.throwIfAborted();

    return download;
  }
}
