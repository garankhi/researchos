import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fitWithin,
  openImage,
  redrawAsWebp,
  UnreadableImageError,
  WebpEncodeError,
} from './webp-image';
import type { WebpEncodeRequest } from './webp-encoder.worker';

/** What the encoder answers, one entry per try. */
let answers: (ArrayBuffer | null | 'does not start')[];
let requests: WebpEncodeRequest[];
let running: number;

/** A browser that cannot write WebP. The real one is tried in the stories. */
beforeEach(() => {
  answers = [];
  requests = [];
  running = 0;
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({
        drawImage: vi.fn(),
        getImageData: () => ({ data: new Uint8ClampedArray(4) }),
      }),
      toBlob: (callback: (blob: Blob) => void) =>
        callback(new Blob([], { type: 'image/png' })),
    }),
  });
  vi.stubGlobal(
    'Worker',
    class {
      onmessage?: (event: { data: ArrayBuffer | null }) => void;
      onerror?: () => void;
      constructor() {
        running += 1;
      }
      postMessage(request: WebpEncodeRequest) {
        requests.push(request);
        const answer = answers.shift()!;
        queueMicrotask(() =>
          answer === 'does not start'
            ? this.onerror?.()
            : this.onmessage?.({ data: answer }),
        );
      }
      terminate() {
        running -= 1;
      }
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

const photo = { width: 8000, height: 6000 } as ImageBitmap;
const file = new Uint8Array([1, 2, 3]).buffer;

describe('redrawing an image', () => {
  it('scales down to the longest side and never enlarges', () => {
    expect(fitWithin(8000, 2000, 4096)).toEqual({ width: 4096, height: 1024 });
    expect(fitWithin(300, 200, 480)).toEqual({ width: 300, height: 200 });
    expect(fitWithin(10000, 1, 480)).toEqual({ width: 480, height: 1 });
  });

  it('uses the encoder when the browser cannot write WebP', async () => {
    answers = [file];
    const image = await redrawAsWebp(photo, { maxSide: 4096, quality: 0.9 });
    expect(image).toMatchObject({ width: 4096, height: 3072 });
    expect(image.blob.type).toBe('image/webp');
    expect(image.blob.size).toBe(3);
    expect(requests).toMatchObject([{ quality: 90 }]);
    expect(running).toBe(0);
  });

  it('tries a smaller image when the device cannot take the large one', async () => {
    answers = [null, file];
    const image = await redrawAsWebp(photo, { maxSide: 4096, quality: 0.9 });
    expect(image).toMatchObject({ width: 2048, height: 1536 });
    expect(running).toBe(0);
  });

  it('gives up when a small image fails too', async () => {
    answers = ['does not start', 'does not start'];
    await expect(
      redrawAsWebp(photo, { maxSide: 4096, quality: 0.9 }),
    ).rejects.toThrow(WebpEncodeError);
    expect(requests).toHaveLength(2);

    answers = [null];
    await expect(
      redrawAsWebp(photo, { maxSide: 1024, quality: 0.9 }),
    ).rejects.toThrow(WebpEncodeError);
    expect(requests).toHaveLength(3);
    expect(running).toBe(0);
  });

  it('refuses a file type before reading it', async () => {
    await expect(
      openImage(new File(['x'], 'photo.heic', { type: 'image/heic' })),
    ).rejects.toThrow(UnreadableImageError);
  });
});
