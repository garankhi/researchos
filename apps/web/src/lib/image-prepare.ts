/**
 * Makes a chat image smaller in the browser before it is uploaded.
 *
 * The image is decoded, scaled down and encoded again. A file that would not
 * get smaller is sent as it is. An upload that must never carry the metadata
 * of the original uses `redrawAsWebp` instead.
 */

import { computeSha256Hex } from './presigned-upload';

export interface ImageCompressionOptions {
  /** The longest edge the image may have after scaling. */
  maxDimension?: number;
  /** The encoder quality, between 0 and 1. */
  quality?: number;
}

/**
 * The image types the platform can decode and re-encode.
 * An animated GIF is excluded from the compression path — a canvas would
 * keep only the first frame — so it passes through untouched.
 */
export const compressibleImageMimeTypes = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

/**
 * The type every normalized image is stored as.
 */
export const normalizedImageMimeType = 'image/webp';

export interface PreparedImageBytes {
  blob: Blob;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  width: number | null;
  height: number | null;
}

function replaceFileExtension(fileName: string, nextExt: string): string {
  const dot = fileName.lastIndexOf('.');
  const base = dot > 0 ? fileName.slice(0, dot) : fileName;
  return `${base}.${nextExt}`;
}

/**
 * Decodes, scales and re-encodes an image, then digests it.
 *
 * The digest is computed over the bytes that are actually sent, so the
 * checksum the server verifies against is the checksum of the object that
 * reaches the bucket.
 *
 * A file the browser cannot decode is passed through untouched: the
 * platform refuses an image it does not understand, and a clear failure
 * beats a corrupted upload.
 */
export async function prepareImageForUpload(
  file: File,
  options: ImageCompressionOptions = {},
): Promise<PreparedImageBytes> {
  const maxDimension = options.maxDimension ?? 1920;
  const quality = options.quality ?? 0.84;
  const lowerMime = file.type.toLowerCase();

  let finalBlob: Blob = file;
  let finalName = file.name;
  let finalMime = lowerMime || 'application/octet-stream';
  let width: number | null = null;
  let height: number | null = null;

  const canCompress =
    (compressibleImageMimeTypes as readonly string[]).includes(lowerMime) &&
    lowerMime !== 'image/gif' &&
    typeof document !== 'undefined' &&
    typeof createImageBitmap === 'function';

  if (canCompress) {
    try {
      const bitmap = await createImageBitmap(file);
      const origW = bitmap.width;
      const origH = bitmap.height;
      const scale = Math.min(1, maxDimension / Math.max(origW, origH, 1));
      const targetW = Math.max(1, Math.round(origW * scale));
      const targetH = Math.max(1, Math.round(origH * scale));
      width = targetW;
      height = targetH;

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        ctx.drawImage(bitmap, 0, 0, targetW, targetH);
        bitmap.close?.();

        const preferredMime =
          lowerMime === 'image/jpeg' ? 'image/jpeg' : normalizedImageMimeType;
        const compressed = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), preferredMime, quality),
        );

        if (compressed && (compressed.size < file.size || scale < 1)) {
          finalBlob = compressed;
          finalMime = compressed.type || preferredMime;
          finalName = replaceFileExtension(
            file.name,
            finalMime === 'image/jpeg' ? 'jpg' : 'webp',
          );
        } else {
          width = origW;
          height = origH;
        }
      } else {
        bitmap.close?.();
        width = origW;
        height = origH;
      }
    } catch {
      // Fall back to the original file bytes if the browser cannot decode it.
    }
  }

  const buffer = await finalBlob.arrayBuffer();
  const sha256 = await computeSha256Hex(buffer);

  return {
    blob: finalBlob,
    fileName: finalName,
    mimeType: finalMime,
    sizeBytes: buffer.byteLength,
    sha256,
    width,
    height,
  };
}
