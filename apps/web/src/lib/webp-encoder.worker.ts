import encode from '@jsquash/webp/encode';

export interface WebpEncodeRequest {
  /** The pixels as RGBA, four bytes each. */
  pixels: ArrayBuffer;
  width: number;
  height: number;
  /** Between 0 and 100. */
  quality: number;
}

/** The WebP file, or `null` when the encoder failed. */
export type WebpEncodeAnswer = ArrayBuffer | null;

self.onmessage = async ({ data }: MessageEvent<WebpEncodeRequest>) => {
  const { pixels, width, height, quality } = data;
  let answer: WebpEncodeAnswer = null;
  try {
    answer = await encode(
      new ImageData(new Uint8ClampedArray(pixels), width, height),
      { quality },
    );
  } catch {
    // The page only needs to know that there is no file. It decides
    // whether a smaller image is worth a second try.
  }
  self.postMessage(answer, { transfer: answer ? [answer] : [] });
};
