import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import {
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import { StorageObjectNotFoundError } from '@researchos/storage';
import type { Response } from 'express';
import { CodedHttpException } from '../../common/errors/error-codes.js';
import { ObjectStorageService } from '../storage/object-storage.service.js';
import {
  readAvatarUploadIntent,
  signUploadIntent,
  type AvatarUploadIntent,
} from '../storage/upload-token.js';
import {
  isCleanWebpObject,
  verifyUploadedS3Object,
  withStorageAdapter,
} from '../storage/verify-stored-object.js';
import {
  avatarMimeTypes,
  maxAvatarBytes,
  type AvatarUploadPreparedResponseDto,
  type ConfirmAvatarUploadDto,
  type CreateAvatarUploadDto,
} from './dto/avatar-upload.dto.js';

const confirmationTtlMs = 15 * 60_000;

/**
 * An opened avatar, ready to be streamed.
 *
 * The key and the content type are what the controller needs; the bytes
 * come from the storage adapter.
 */
export interface OpenedAvatar {
  key: string;
  mimeType: string;
}

/**
 * The avatar of a researcher.
 *
 * The avatar lives in a column of the profile row rather than in a table
 * of its own: there is exactly one avatar per researcher, it belongs to
 * nobody else, and it is read with the profile everywhere else.
 *
 * ## The shape of the flow
 *
 * The bytes travel browser → bucket, never through the API. The API issues
 * a presigned PUT, the browser uploads to the bucket directly, and the API
 * verifies the object afterwards with a HEAD request before it records the
 * key. That keeps the API out of the data path for the upload, which is
 * what the output files and the chat attachments already do.
 *
 * ## Why the read is a proxy and not a presigned GET
 *
 * The read could hand out a presigned URL, the way the export download
 * does. It does not, because an avatar is read by *every* screen that
 * shows a person — a feed, a search result, a byline — and a presigned URL
 * would have to be minted per render. The proxy is also the only way to
 * keep the visibility rule honest: the avatar of an unconfirmed profile is
 * visible to its owner alone, and that rule is the same one the profile
 * read enforces. A presigned URL cannot carry a per-reader decision.
 */
@Injectable()
export class AvatarsService {
  private readonly logger = new Logger(AvatarsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorageService,
  ) {}

  /**
   * Issues a presigned PUT for the caller's avatar.
   *
   * The key is generated here and names the researcher, so one researcher
   * can never overwrite another's object even by guessing a key.
   */
  async prepareUpload(
    userId: string,
    input: CreateAvatarUploadDto,
  ): Promise<AvatarUploadPreparedResponseDto> {
    const mimeType = input.mimeType.toLowerCase();
    if (!avatarMimeTypes.includes(mimeType as never)) {
      throw new CodedHttpException(
        domainErrorCodes.profiles.avatarInvalidType,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (input.sizeBytes <= 0 || input.sizeBytes > maxAvatarBytes) {
      throw new CodedHttpException(
        domainErrorCodes.profiles.avatarSizeExceeded,
        HttpStatus.BAD_REQUEST,
      );
    }

    const intent: AvatarUploadIntent = {
      kind: 'avatar',
      userId,
      key: `avatars/${userId}/${randomUUID()}.webp`,
      fileName: input.fileName,
      mimeType,
      sizeBytes: input.sizeBytes,
      sha256: input.sha256.toLowerCase(),
      expiresAt: Date.now() + confirmationTtlMs,
    };

    const uploadToken = signUploadIntent(intent);
    const { url, headers } = await withStorageAdapter(
      this.storage.adapter,
      this.logger,
      (adapter) =>
        adapter.createUploadUrl({
          key: intent.key,
          contentType: intent.mimeType,
          sizeBytes: intent.sizeBytes,
          sha256: intent.sha256,
        }),
    );

    return { uploadUrl: url, headers, uploadToken };
  }

  /**
   * Verifies the uploaded object and records it as the caller's avatar.
   *
   * An object that is not a WebP image, or that carries metadata such as the
   * place a photo was taken, is refused and deleted.
   *
   * The previous avatar is deleted after the new one is recorded, so a
   * replaced avatar does not leave an orphan in the bucket. The delete is
   * best-effort: a leftover object costs storage, while failing the whole
   * confirmation over it would leave the caller without an avatar.
   */
  async confirmUpload(
    userId: string,
    input: ConfirmAvatarUploadDto,
  ): Promise<void> {
    const intent = readAvatarUploadIntent(input.uploadToken);
    if (intent.userId !== userId) {
      throw new CodedHttpException(
        domainErrorCodes.storage.uploadIntentInvalid,
        HttpStatus.FORBIDDEN,
      );
    }
    if (intent.expiresAt <= Date.now()) {
      throw new CodedHttpException(
        domainErrorCodes.storage.uploadIntentInvalid,
        HttpStatus.BAD_REQUEST,
      );
    }

    await verifyUploadedS3Object(this.storage.adapter, this.logger, {
      key: intent.key,
      sizeBytes: intent.sizeBytes,
      mimeType: intent.mimeType,
      sha256: intent.sha256,
    });
    const isClean = await isCleanWebpObject(
      this.storage.adapter,
      this.logger,
      intent.key,
    );
    if (!isClean) {
      await this.deleteObjectBestEffort(intent.key);
      throw new CodedHttpException(
        domainErrorCodes.profiles.avatarInvalidType,
        HttpStatus.BAD_REQUEST,
      );
    }

    const previous = await this.prisma.researcher_profiles.findUnique({
      where: { user_id: userId },
      select: { avatar_storage_key: true },
    });

    await this.prisma.researcher_profiles.upsert({
      where: { user_id: userId },
      create: { user_id: userId, avatar_storage_key: intent.key },
      update: { avatar_storage_key: intent.key },
    });

    const replaced = previous?.avatar_storage_key;
    if (replaced && replaced !== intent.key) {
      await this.deleteObjectBestEffort(replaced);
    }
  }

  /**
   * Removes the caller's avatar.
   *
   * The row is cleared first and the object deleted afterwards, so a
   * failure to delete leaves an orphan rather than a row that points at a
   * missing object — the avatar simply reads as absent.
   */
  async removeAvatar(userId: string): Promise<void> {
    const profile = await this.prisma.researcher_profiles.findUnique({
      where: { user_id: userId },
      select: { avatar_storage_key: true },
    });
    const key = profile?.avatar_storage_key;
    if (!key) return;

    await this.prisma.researcher_profiles.updateMany({
      where: { user_id: userId },
      data: { avatar_storage_key: null },
    });

    await this.deleteObjectBestEffort(key);
  }

  /**
   * Opens the avatar of a researcher for streaming.
   *
   * The visibility rule is the one the profile read enforces: a confirmed
   * profile is readable by any authenticated user, an unconfirmed one only
   * by its owner. The rule is read from the same columns the profile read
   * reads, so the two cannot drift apart.
   */
  async openAvatarFor(
    targetUserId: string,
    callerId: string,
  ): Promise<OpenedAvatar> {
    const profile = await this.prisma.researcher_profiles.findUnique({
      where: { user_id: targetUserId },
      select: {
        avatar_storage_key: true,
        profile_confirmed_at: true,
      },
    });
    if (!profile?.avatar_storage_key) {
      throw new CodedHttpException(
        domainErrorCodes.profiles.avatarNotFound,
        HttpStatus.NOT_FOUND,
      );
    }
    if (targetUserId !== callerId && !profile.profile_confirmed_at) {
      throw new CodedHttpException(
        domainErrorCodes.profiles.profileAccessDenied,
        HttpStatus.FORBIDDEN,
      );
    }
    return { key: profile.avatar_storage_key, mimeType: 'image/webp' };
  }

  /**
   * Streams an avatar to the response.
   *
   * The bytes go straight from the bucket to the response — an avatar is
   * small and was already checksum-verified when it was uploaded, so
   * staging it on disk to verify it a second time would cost more than it
   * buys.
   */
  async streamAvatar(avatar: OpenedAvatar, response: Response): Promise<void> {
    response.set({
      'Content-Type': avatar.mimeType,
      'Content-Disposition': 'inline',
      'Cache-Control': 'private, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    });

    try {
      const source = await this.storage.adapter.getObject(avatar.key);
      await pipeline(source, response);
    } catch (error) {
      if (error instanceof StorageObjectNotFoundError) {
        throw new CodedHttpException(
          domainErrorCodes.profiles.avatarNotFound,
          HttpStatus.NOT_FOUND,
        );
      }
      this.logger.warn(
        `Could not stream avatar object: ${error instanceof Error ? error.name : 'unknown error'}`,
      );
      throw new ServiceUnavailableException();
    }
  }

  private async deleteObjectBestEffort(key: string): Promise<void> {
    try {
      await this.storage.adapter.deleteObject(key);
    } catch (error) {
      if (error instanceof StorageObjectNotFoundError) return;
      this.logger.warn(
        `Could not delete avatar object: ${error instanceof Error ? error.name : 'unknown error'}`,
      );
    }
  }
}
