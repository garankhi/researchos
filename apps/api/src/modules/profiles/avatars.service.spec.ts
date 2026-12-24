import { Readable } from 'node:stream';
import { HttpStatus } from '@nestjs/common';
import { PrismaService } from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CodedHttpException } from '../../common/errors/error-codes.js';
import { ObjectStorageService } from '../storage/object-storage.service.js';
import { AvatarsService } from './avatars.service.js';
import {
  maxAvatarBytes,
  type ConfirmAvatarUploadDto,
  type CreateAvatarUploadDto,
} from './dto/avatar-upload.dto.js';

const userId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const otherUserId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

const sha256 = 'a'.repeat(64);

/** A WebP file with the given chunks after its header. */
function webp(chunks: string): Buffer {
  const file = Buffer.from(`RIFF\0\0\0\0WEBP${chunks}`, 'latin1');
  file.writeUInt32LE(file.length - 8, 4);
  return file;
}

const picture = 'VP8 \x04\0\0\0data';
const cleanAvatar = webp(picture);

function createUpload(
  overrides: Partial<CreateAvatarUploadDto> = {},
): CreateAvatarUploadDto {
  return {
    fileName: 'avatar.webp',
    mimeType: 'image/webp',
    sizeBytes: 1024,
    sha256,
    ...overrides,
  };
}

function setup() {
  const profiles = {
    findUnique: vi.fn().mockResolvedValue(null),
    upsert: vi.fn().mockResolvedValue({}),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
  const prisma = {
    researcher_profiles: profiles,
  };

  const adapter = {
    createUploadUrl: vi.fn().mockResolvedValue({
      url: 'https://storage.local/upload',
      headers: { 'content-type': 'image/webp' },
    }),
    headObject: vi.fn().mockResolvedValue({
      sizeBytes: 1024,
      contentType: 'image/webp',
      sha256,
    }),
    getObject: vi.fn(async () => Readable.from([cleanAvatar])),
    deleteObject: vi.fn().mockResolvedValue(undefined),
  };
  const storage = { adapter } as unknown as ObjectStorageService;

  const service = new AvatarsService(
    prisma as unknown as PrismaService,
    storage,
  );
  return { service, profiles, adapter };
}

describe('Avatar uploads', () => {
  beforeEach(() => {
    process.env.S3_UPLOAD_TOKEN_SECRET =
      process.env.S3_UPLOAD_TOKEN_SECRET ?? 'a'.repeat(48);
  });

  it('issues a presigned PUT and a confirmation token', async () => {
    const { service, adapter } = setup();

    const prepared = await service.prepareUpload(userId, createUpload());

    expect(prepared.uploadUrl).toBe('https://storage.local/upload');
    expect(prepared.uploadToken).toBeTruthy();
    expect(adapter.createUploadUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        key: expect.stringMatching(new RegExp(`^avatars/${userId}/`)),
        contentType: 'image/webp',
        sizeBytes: 1024,
        sha256,
      }),
    );
  });

  it('refuses an image type the platform does not accept', async () => {
    const { service } = setup();

    await expect(
      service.prepareUpload(userId, createUpload({ mimeType: 'image/png' })),
    ).rejects.toMatchObject({
      status: HttpStatus.BAD_REQUEST,
      message: domainErrorCodes.profiles.avatarInvalidType,
    });
  });

  it('refuses an image larger than the accepted maximum', async () => {
    const { service } = setup();

    await expect(
      service.prepareUpload(
        userId,
        createUpload({ sizeBytes: maxAvatarBytes + 1 }),
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.BAD_REQUEST,
      message: domainErrorCodes.profiles.avatarSizeExceeded,
    });
  });

  it('records the uploaded object as the avatar of the caller', async () => {
    const { service, profiles } = setup();

    const prepared = await service.prepareUpload(userId, createUpload());
    await service.confirmUpload(userId, {
      uploadToken: prepared.uploadToken,
    } as ConfirmAvatarUploadDto);

    expect(profiles.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { user_id: userId },
        update: {
          avatar_storage_key: expect.stringMatching(
            new RegExp(`^avatars/${userId}/`),
          ),
        },
      }),
    );
  });

  it.each([
    [
      'carries the place a photo was taken',
      webp(`${picture}EXIF\x04\0\0\0GPS `),
    ],
    ['is not a WebP image', Buffer.from('\x89PNG\r\n\x1a\n', 'latin1')],
  ])('refuses and deletes an object that %s', async (_, object) => {
    const { service, profiles, adapter } = setup();
    adapter.getObject.mockResolvedValue(Readable.from([object]));

    const prepared = await service.prepareUpload(userId, createUpload());
    await expect(
      service.confirmUpload(userId, {
        uploadToken: prepared.uploadToken,
      } as ConfirmAvatarUploadDto),
    ).rejects.toMatchObject({
      status: HttpStatus.BAD_REQUEST,
      message: domainErrorCodes.profiles.avatarInvalidType,
    });

    const { key } = adapter.createUploadUrl.mock.calls[0][0];
    expect(adapter.deleteObject).toHaveBeenCalledWith(key);
    expect(profiles.upsert).not.toHaveBeenCalled();
  });

  it('refuses a confirmation whose token belongs to another researcher', async () => {
    const { service, profiles } = setup();

    const prepared = await service.prepareUpload(otherUserId, createUpload());

    await expect(
      service.confirmUpload(userId, {
        uploadToken: prepared.uploadToken,
      } as ConfirmAvatarUploadDto),
    ).rejects.toBeInstanceOf(CodedHttpException);
    expect(profiles.upsert).not.toHaveBeenCalled();
  });

  it('deletes the replaced avatar so the bucket keeps no orphan', async () => {
    const { service, profiles, adapter } = setup();
    profiles.findUnique.mockResolvedValue({
      avatar_storage_key: 'avatars/old/old.webp',
    });

    const prepared = await service.prepareUpload(userId, createUpload());
    await service.confirmUpload(userId, {
      uploadToken: prepared.uploadToken,
    } as ConfirmAvatarUploadDto);

    expect(adapter.deleteObject).toHaveBeenCalledWith('avatars/old/old.webp');
  });
});

describe('Avatar reads', () => {
  beforeEach(() => {
    process.env.S3_UPLOAD_TOKEN_SECRET =
      process.env.S3_UPLOAD_TOKEN_SECRET ?? 'a'.repeat(48);
  });

  it('opens the avatar of a confirmed researcher for any caller', async () => {
    const { service, profiles } = setup();
    profiles.findUnique.mockResolvedValue({
      avatar_storage_key: 'avatars/abc.webp',
      profile_confirmed_at: new Date(),
    });

    await expect(service.openAvatarFor(userId, otherUserId)).resolves.toEqual({
      key: 'avatars/abc.webp',
      mimeType: 'image/webp',
    });
  });

  it('refuses the avatar of an unconfirmed researcher to another caller', async () => {
    const { service, profiles } = setup();
    profiles.findUnique.mockResolvedValue({
      avatar_storage_key: 'avatars/abc.webp',
      profile_confirmed_at: null,
    });

    await expect(
      service.openAvatarFor(userId, otherUserId),
    ).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      message: domainErrorCodes.profiles.profileAccessDenied,
    });
  });

  it('reports a researcher without an avatar as absent', async () => {
    const { service, profiles } = setup();
    profiles.findUnique.mockResolvedValue({
      avatar_storage_key: null,
      profile_confirmed_at: new Date(),
    });

    await expect(
      service.openAvatarFor(userId, otherUserId),
    ).rejects.toMatchObject({
      status: HttpStatus.NOT_FOUND,
      message: domainErrorCodes.profiles.avatarNotFound,
    });
  });
});
