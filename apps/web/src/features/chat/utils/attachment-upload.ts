import {
  prepareImageForUpload,
  type PreparedImageBytes,
} from '@/lib/image-prepare';
import { resolveApiUrl } from '@/lib/api-url';

export {
  computeSha256Hex,
  uploadBytesToPresignedUrl,
} from '@/lib/presigned-upload';

export type PreparedLocalUploadBytes = PreparedImageBytes;

export interface ImageCompressionOptions {
  maxDimension?: number;
  quality?: number;
}

/**
 * Normalizes an image the user attaches to a chat message.
 *
 * The work is done by the shared image preparation, which the avatar
 * upload uses as well: the image is decoded, scaled down and re-encoded,
 * so the bytes that reach the storage carry no metadata from the device
 * that took the picture.
 *
 * The chat keeps its own name because a chat attachment may be any file
 * the platform accepts, while an avatar is stored as one fixed type.
 */
export async function prepareFileForChatUpload(
  file: File,
  options: ImageCompressionOptions = {},
): Promise<PreparedLocalUploadBytes> {
  return prepareImageForUpload(file, options);
}

/**
 * Resolves a backend-relative authorized download path
 * (`/chat/attachments/:id/download`) against the configured API origin.
 * Never accepts or exposes raw S3 keys.
 */
export function resolveAuthorizedAttachmentUrl(downloadPath: string): string {
  return resolveApiUrl(downloadPath) ?? downloadPath;
}
