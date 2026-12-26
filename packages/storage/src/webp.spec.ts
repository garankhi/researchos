import { describe, expect, it } from 'vitest';
import { inspectWebp, removeWebpMetadata } from './webp.js';

function chunk(name: string, body: string | Buffer): Buffer {
  const bytes = Buffer.from(body as string, 'latin1');
  const header = Buffer.alloc(8);
  header.write(name, 'latin1');
  header.writeUInt32LE(bytes.length, 4);
  return Buffer.concat([header, bytes, Buffer.alloc(bytes.length % 2)]);
}

function webp(...chunks: Buffer[]): Buffer {
  return chunk('RIFF', Buffer.concat([Buffer.from('WEBP'), ...chunks]));
}

/** The flags announce a color profile, transparency, Exif and XMP. */
const extended = chunk('VP8X', Buffer.from('3c0000005702008f0100', 'hex'));
const profile = chunk('ICCP', 'colors');
const picture = chunk('VP8 ', 'odd');
const exif = chunk('EXIF', 'GPS 10.8411N 106.8098E');
/** One frame of an animation: a 16-byte header, then chunks of its own. */
function frame(...chunks: Buffer[]): Buffer {
  return chunk('ANMF', Buffer.concat([Buffer.alloc(16, 1), ...chunks]));
}
const animation = chunk('ANIM', 'loops!');
const xmp = chunk('XMP ', '<exif:GPSLatitude>10</exif:GPSLatitude>');

/** Hands the file over in small parts, as a network stream may. */
function inspect(file: Buffer, partLength = 5) {
  const parts: Buffer[] = [];
  for (let at = 0; at < file.length; at += partLength) {
    parts.push(file.subarray(at, at + partLength));
  }
  return inspectWebp(parts);
}

describe('WebP metadata', () => {
  it.each([
    ['a plain picture', webp(picture)],
    ['a lossless picture', webp(chunk('VP8L', 'pixels'))],
    ['a color profile', webp(extended, profile, picture)],
    ['an animation', webp(extended, animation, frame(picture), frame(picture))],
  ])('accepts %s', async (_, file) => {
    for (const partLength of [1, 5, 1000]) {
      await expect(inspect(file, partLength)).resolves.toBe('clean');
    }
  });

  it.each([
    ['Exif', webp(extended, picture, exif)],
    ['XMP', webp(extended, picture, xmp)],
    ['data under an unknown name', webp(picture, chunk('NOTE', 'GPS'))],
    // A file may skip the header that announces the metadata.
    ['Exif that is not announced', webp(exif, picture)],
    ['Exif inside a frame', webp(extended, animation, frame(picture, exif))],
  ])('finds %s', async (_, file) => {
    for (const partLength of [1, 5, 1000]) {
      await expect(inspect(file, partLength)).resolves.toBe('metadata');
    }
  });

  it.each([
    ['an empty file', Buffer.alloc(0)],
    ['another image type', Buffer.from('\x89PNG\r\n\x1a\n0000000000', 'latin1')],
    ['a file without a picture', webp(extended)],
    ['a frame without a picture', webp(extended, animation, frame())],
    ['a file that was cut off', webp(picture, exif).subarray(0, -3)],
    ['data after the end', Buffer.concat([webp(picture), exif])],
    ['a chunk longer than the file', webp(Buffer.from('VP8 \xff\xff\xff\xff', 'latin1'))],
  ])('refuses %s', async (_, file) => {
    await expect(inspect(file)).resolves.toBe('invalid');
  });

  it('removes the metadata and keeps the picture byte for byte', async () => {
    const file = webp(extended, profile, picture, exif, xmp);
    const before = Buffer.from(file);

    const cleaned = removeWebpMetadata(file);

    await expect(inspect(cleaned)).resolves.toBe('clean');
    expect(cleaned.toString('latin1')).not.toContain('GPS');
    // The header still announces the color profile and the transparency.
    const announced = chunk('VP8X', Buffer.from('300000005702008f0100', 'hex'));
    expect(cleaned).toEqual(webp(announced, profile, picture));
    expect(file).toEqual(before);
  });

  it('removes the metadata inside the frames of an animation', () => {
    const plain = chunk('VP8X', Buffer.alloc(10));
    const file = webp(plain, animation, frame(picture, exif), frame(picture));
    expect(removeWebpMetadata(file)).toEqual(
      webp(plain, animation, frame(picture), frame(picture)),
    );
  });
});
