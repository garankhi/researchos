import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { domainErrorCodes } from '@researchos/error-codes';
import { StorageObjectNotFoundError } from '@researchos/storage';
import { CodedHttpException } from '../../common/errors/error-codes.js';
import { ObjectStorageService } from './object-storage.service.js';

const maxStagedBytes = 5n * 1024n ** 3n;
const maxActiveDownloads = 8;

/**
 * The metadata of a stored object, as the stager needs it.
 *
 * The digest is part of it because the stager verifies the bytes against
 * it: a download that has not been verified is a download of something
 * else.
 */
export interface StoredObjectMetadata {
  storage_key: string;
  file_name: string;
  size_bytes: bigint;
  sha256: string;
}

/**
 * A verified object, staged on disk and ready to be streamed.
 */
export interface VerifiedDownload {
  path: string;
  fileName: string;
  sizeBytes: bigint;
  /** Removes the staged copy and releases the reserved capacity. */
  cleanup(): Promise<void>;
}

/**
 * Stages a stored object on disk and verifies it before it is served.
 *
 * The download of every private file in the platform goes through here:
 * an Article's PDF and a record's attached document are both objects in
 * a private bucket, and both are verified before a byte reaches the
 * reader.
 *
 * ## Why the file is staged
 *
 * The object is verified by reading it — the size and the digest have to
 * match what was recorded when it was uploaded — and the reader has to
 * receive exactly those bytes. Streaming the object straight to the
 * response would skip the verification, and serving from a staged copy
 * lets the check and the send be the same bytes.
 *
 * ## Why the capacity is limited
 *
 * A staged download holds disk space and an open stream. A handful of
 * concurrent multi-gigabyte downloads would fill the disk, so the
 * stager keeps a budget of staged bytes and a count of active
 * downloads, and refuses the request that would exceed either.
 */
@Injectable()
export class VerifiedObjectStagingService {
  private readonly logger = new Logger(VerifiedObjectStagingService.name);
  private reservedBytes = 0n;
  private activeDownloads = 0;

  constructor(private readonly storage: ObjectStorageService) {}

  /**
   * Verifies the stored object and stages it on disk.
   *
   * The caller decides whether the reader may have the file — this
   * method only answers "is this what we recorded, and where are its
   * bytes".
   */
  async stage(
    file: StoredObjectMetadata,
    signal: AbortSignal,
  ): Promise<VerifiedDownload> {
    if (
      this.activeDownloads >= maxActiveDownloads ||
      this.reservedBytes + file.size_bytes > maxStagedBytes
    ) {
      throw new ServiceUnavailableException();
    }
    this.activeDownloads += 1;
    this.reservedBytes += file.size_bytes;

    let directory: string | undefined;
    let cleanupPromise: Promise<void> | undefined;
    const cleanup = () =>
      (cleanupPromise ??= (async () => {
        try {
          if (directory) {
            await rm(directory, {
              recursive: true,
              force: true,
              maxRetries: 3,
            });
          }
          this.reservedBytes -= file.size_bytes;
        } catch (error) {
          // Keep accounting for bytes that may still be on disk.
          this.logger.warn(
            `Could not clean up a download: ${error instanceof Error ? error.name : 'unknown error'}`,
          );
        } finally {
          this.activeDownloads -= 1;
        }
      })());

    try {
      try {
        directory = await mkdtemp(join(tmpdir(), 'researchos-download-'));
      } catch (error) {
        this.logger.warn(
          `Could not create a download directory: ${error instanceof Error ? error.name : 'unknown error'}`,
        );
        throw new ServiceUnavailableException();
      }
      const path = join(directory, 'object');
      await this.stageVerifiedObject(file, path, signal);

      return {
        path,
        fileName: file.file_name,
        sizeBytes: file.size_bytes,
        cleanup,
      };
    } catch (error) {
      await cleanup();
      throw error;
    }
  }

  private async stageVerifiedObject(
    file: StoredObjectMetadata,
    path: string,
    signal: AbortSignal,
  ): Promise<void> {
    const hash = createHash('sha256');
    let size = 0n;
    const verify = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        size += BigInt(chunk.length);
        if (size > file.size_bytes) {
          callback(
            new CodedHttpException(
              domainErrorCodes.storage.fileConflict,
              HttpStatus.CONFLICT,
            ),
          );
          return;
        }
        hash.update(chunk);
        callback(null, chunk);
      },
    });

    try {
      signal.throwIfAborted();
      const source = await this.storage.adapter.getObject(
        file.storage_key,
        signal,
      );
      await pipeline(source, verify, createWriteStream(path, { mode: 0o600 }), {
        signal,
      });
    } catch (error) {
      if (signal.aborted || error instanceof CodedHttpException) {
        throw error;
      }
      if (error instanceof StorageObjectNotFoundError) {
        throw new CodedHttpException(
          domainErrorCodes.storage.fileNotFound,
          HttpStatus.NOT_FOUND,
        );
      }
      this.logger.warn(
        `Could not verify stored file: ${error instanceof Error ? error.name : 'unknown error'}`,
      );
      throw new ServiceUnavailableException();
    }

    if (
      size !== file.size_bytes ||
      hash.digest('hex') !== file.sha256.toLowerCase()
    ) {
      throw new CodedHttpException(
        domainErrorCodes.storage.fileConflict,
        HttpStatus.CONFLICT,
      );
    }
  }
}
