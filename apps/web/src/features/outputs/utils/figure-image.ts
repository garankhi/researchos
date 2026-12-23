import { computeSha256Hex } from '@/lib/presigned-upload';

/** The limits the API enforces. The browser checks them before it uploads. */
export const maxFiguresPerOutput = 20;
export const maxFigureBytes = 20 * 1024 * 1024;

export const figureFileTypes = ['image/jpeg', 'image/png', 'image/webp'];

/** The only type the API stores. */
const figureMimeType = 'image/webp';
const maxImageSide = 4096;
const maxThumbnailSide = 480;

export type FigureProblem =
  'invalid_image' | 'too_large' | 'browser_unsupported' | 'limit_reached';

/** A file the browser refuses before the API sees it. */
export class FigureProblemError extends Error {
  constructor(readonly problem: FigureProblem) {
    super(problem);
  }
}

export interface PreparedFigure {
  blob: Blob;
  sha256: string;
  width: number;
  height: number;
}

/** Scales a side pair down so the longer side fits, without enlarging it. */
export function fitWithin(width: number, height: number, maxSide: number) {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

async function drawAsWebp(
  bitmap: ImageBitmap,
  maxSide: number,
  quality: number,
): Promise<PreparedFigure> {
  const { width, height } = fitWithin(bitmap.width, bitmap.height, maxSide);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new FigureProblemError('browser_unsupported');
  // A chart saved with a transparent background would lose its black lines
  // in dark mode.
  context.fillStyle = 'white';
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, width, height);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, figureMimeType, quality),
  );
  // A browser that cannot write WebP hands back a PNG instead.
  if (blob?.type !== figureMimeType) {
    throw new FigureProblemError('browser_unsupported');
  }
  return {
    blob,
    sha256: await computeSha256Hex(await blob.arrayBuffer()),
    width,
    height,
  };
}

/**
 * Turns a picked file into the image and the thumbnail the API stores.
 *
 * Both are always redrawn, even from a WebP file, because the original may
 * carry the place and time a photo was taken.
 */
export async function prepareFigure(
  file: File,
): Promise<{ image: PreparedFigure; thumbnail: PreparedFigure }> {
  if (!figureFileTypes.includes(file.type)) {
    throw new FigureProblemError('invalid_image');
  }
  if (file.size > maxFigureBytes) throw new FigureProblemError('too_large');

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new FigureProblemError('invalid_image');
  }
  try {
    const image = await drawAsWebp(bitmap, maxImageSide, 0.9);
    if (image.blob.size > maxFigureBytes) {
      throw new FigureProblemError('too_large');
    }
    return {
      image,
      thumbnail: await drawAsWebp(bitmap, maxThumbnailSide, 0.8),
    };
  } finally {
    bitmap.close();
  }
}
