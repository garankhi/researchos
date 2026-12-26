import type {
  WebpEncodeAnswer,
  WebpEncodeRequest,
} from './webp-encoder.worker';

export const webpMimeType = 'image/webp';

/**
 * The image types a person may pick. JPEG comes first on purpose: Safari
 * turns an iPhone photo (HEIC) into the first type of the `accept` list.
 */
export const redrawableImageTypes = ['image/jpeg', 'image/png', webpMimeType];

/** The longest side of the second try, when a device ran out of memory. */
const retrySide = 2048;

/** The file is not a JPEG, PNG or WebP image the browser can read. */
export class UnreadableImageError extends Error {}

/** The browser could not turn the pixels into a WebP file. */
export class WebpEncodeError extends Error {}

export interface RedrawOptions {
  /** The longest side the result may have. A smaller image keeps its size. */
  maxSide: number;
  /** Between 0 and 1. */
  quality: number;
  /** Painted behind the image. Without it, transparent parts stay so. */
  background?: string;
}

export interface RedrawnImage {
  blob: Blob;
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

/** Reads a picked file. The caller closes the bitmap. */
export async function openImage(file: File): Promise<ImageBitmap> {
  if (!redrawableImageTypes.includes(file.type)) {
    throw new UnreadableImageError(`Not an accepted type: ${file.type}`);
  }
  try {
    return await createImageBitmap(file);
  } catch (error) {
    throw new UnreadableImageError('Could not read the image', {
      cause: error,
    });
  }
}

/**
 * Draws an image again as a new WebP file.
 *
 * Only the pixels survive, so the result carries nothing the original
 * file said about the place, the time or the camera.
 */
export async function redrawAsWebp(
  bitmap: ImageBitmap,
  options: RedrawOptions,
): Promise<RedrawnImage> {
  try {
    return await drawOnce(bitmap, options);
  } catch (error) {
    if (Math.max(bitmap.width, bitmap.height) <= retrySide) throw error;
    if (options.maxSide <= retrySide) throw error;
    return drawOnce(bitmap, { ...options, maxSide: retrySide });
  }
}

async function drawOnce(
  bitmap: ImageBitmap,
  { maxSide, quality, background }: RedrawOptions,
): Promise<RedrawnImage> {
  const { width, height } = fitWithin(bitmap.width, bitmap.height, maxSide);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  try {
    const context = canvas.getContext('2d');
    if (!context) throw new WebpEncodeError('No canvas context');
    if (background) {
      context.fillStyle = background;
      context.fillRect(0, 0, width, height);
    }
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, webpMimeType, quality),
    );
    if (blob?.type === webpMimeType) return { blob, width, height };

    // Safari, and every browser on an iPhone, hands back a PNG instead.
    const { data } = context.getImageData(0, 0, width, height);
    return {
      blob: await encodeInWorker({
        pixels: data.buffer,
        width,
        height,
        quality: Math.round(quality * 100),
      }),
      width,
      height,
    };
  } catch (error) {
    if (error instanceof WebpEncodeError) throw error;
    throw new WebpEncodeError('Could not draw the image', { cause: error });
  } finally {
    // Safari counts the canvas against a small limit until it is collected.
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Encodes away from the page, so the page keeps responding.
 *
 * Every image gets its own worker. The memory of a WebAssembly module never
 * shrinks, and ending the worker is the only way to hand it back.
 */
function encodeInWorker(request: WebpEncodeRequest): Promise<Blob> {
  const worker = new Worker(
    new URL('./webp-encoder.worker.ts', import.meta.url),
    { type: 'module' },
  );
  return new Promise<Blob>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<WebpEncodeAnswer>) =>
      data
        ? resolve(new Blob([data], { type: webpMimeType }))
        : reject(new WebpEncodeError('The encoder failed'));
    // Also reached when the encoder could not be downloaded.
    worker.onerror = () =>
      reject(new WebpEncodeError('The encoder did not start'));
    worker.postMessage(request, [request.pixels]);
  }).finally(() => worker.terminate());
}
