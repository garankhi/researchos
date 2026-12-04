import { ApiProperty } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/**
 * The image types an avatar may have.
 *
 * The list is closed on purpose. The client normalizes every upload to
 * WebP before it is sent, so a PNG or a JPEG is a client that did not run
 * the normalization — accepting it would leave an object in the bucket that
 * is not in the shape the platform expects.
 */
export const avatarMimeTypes = ['image/webp'] as const;

export type AvatarMimeType = (typeof avatarMimeTypes)[number];

/**
 * The largest avatar the platform accepts, in bytes.
 *
 * An avatar is shown in a 24-pixel combobox row and in a 100-pixel profile
 * header. Two megabytes is far more than either needs, so the limit exists
 * to keep a single upload from being a denial of service rather than to
 * police the image itself.
 */
export const maxAvatarBytes = 2 * 1024 * 1024;

/**
 * The request that prepares an avatar upload.
 *
 * The client computes the SHA-256 of the bytes it is about to send and
 * declares it here. The API signs the digest into the presigned URL, so the
 * bucket refuses an object whose content does not match the declaration.
 */
export class CreateAvatarUploadDto {
  @ApiProperty({
    description:
      'Name of the image file. Recorded for the confirmation only — the stored object is served under a generated key.',
    example: 'avatar.webp',
  })
  @IsString({ message: 'avatar_file_name_invalid' })
  @IsNotEmpty({ message: 'avatar_file_name_required' })
  @MaxLength(255, { message: 'avatar_file_name_too_long' })
  fileName: string;

  @ApiProperty({
    description:
      'MIME type of the image. Only `image/webp` is accepted, because the client normalizes every avatar to WebP before uploading it.',
    example: 'image/webp',
    enum: avatarMimeTypes,
  })
  @IsString({ message: 'avatar_mime_type_invalid' })
  @IsIn(avatarMimeTypes, { message: 'avatar_mime_type_unsupported' })
  mimeType!: string;

  @ApiProperty({
    description: 'Size of the image in bytes. Must not exceed 2 MiB.',
    example: 48213,
  })
  @IsInt({ message: 'avatar_size_invalid' })
  @Min(1, { message: 'avatar_size_invalid' })
  @Max(maxAvatarBytes, { message: 'avatar_size_too_large' })
  sizeBytes: number;

  @ApiProperty({
    description:
      'Lowercase 64-character hex SHA-256 digest of the image bytes. The bucket verifies the object against it.',
    example: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  })
  @IsString({ message: 'avatar_sha256_invalid' })
  @Matches(/^[a-f\d]{64}$/i, { message: 'avatar_sha256_invalid' })
  sha256: string;
}

/**
 * The request that confirms an avatar upload.
 *
 * The token is the one the preparation returned. It names the object, the
 * declared metadata and the owner, so the confirmation needs nothing else.
 */
export class ConfirmAvatarUploadDto {
  @ApiProperty({
    description:
      'Signed upload token returned by the preparation call. It names the uploaded object and its owner.',
    example: 'eyJraW5kIjoiYXZhdGFyIn0.c2lnbmF0dXJl',
  })
  @IsString({ message: 'avatar_upload_token_invalid' })
  @IsNotEmpty({ message: 'avatar_upload_token_required' })
  uploadToken: string;
}

/**
 * The prepared upload.
 *
 * The URL points at the bucket, not at the API: the browser PUTs the bytes
 * straight to the object storage, so the API never carries the payload.
 */
export class AvatarUploadPreparedResponseDto {
  @ApiProperty({
    description:
      'Presigned PUT URL of the object storage. The image bytes are sent to this URL directly.',
    example: 'https://storage.local/researchos-local/avatars/abc',
  })
  uploadUrl: string;

  @ApiProperty({
    description:
      'Headers the PUT request must carry. The signed content type and checksum are part of the signature, so a request without them is refused.',
    example: { 'content-type': 'image/webp' },
  })
  headers: Record<string, string>;

  @ApiProperty({
    description:
      'Signed token the confirmation call carries. It names the uploaded object, its declared metadata and its owner.',
    example: 'eyJraW5kIjoiYXZhdGFyIn0.c2lnbmF0dXJl',
  })
  uploadToken: string;
}
