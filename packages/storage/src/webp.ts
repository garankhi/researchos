/**
 * What a WebP file holds besides its picture.
 *
 * A WebP file is a list of named chunks. The place and time a photo was
 * taken sit in the `EXIF` and `XMP ` chunks. Only the chunks a picture needs
 * are known here, so data under any other name counts as metadata too.
 *
 * https://developers.google.com/speed/webp/docs/riff_container
 */
const pictureChunks = new Set(['VP8 ', 'VP8L']);
const supportingChunks = new Set(['VP8X', 'ALPH', 'ANIM', 'ANMF', 'ICCP']);

const fileHeaderLength = 12;
const chunkHeaderLength = 8;
/** An `ANMF` chunk is one frame: these bytes, then chunks of its own. */
const frameHeaderLength = 16;
/** The Exif and XMP bits of the `VP8X` chunk. */
const metadataFlags = 0x08 | 0x04;

export type WebpContent = 'clean' | 'metadata' | 'invalid';

function isPictureData(name: string): boolean {
  return pictureChunks.has(name) || supportingChunks.has(name);
}

/** A chunk of odd length is followed by one byte of padding. */
function paddedLength(length: number): number {
  return length + (length % 2);
}

/**
 * Reads the names and lengths of the chunks, and never holds the file in
 * memory. It does not decode the picture.
 */
export async function inspectWebp(
  source: AsyncIterable<Uint8Array> | Iterable<Uint8Array>,
): Promise<WebpContent> {
  let header = Buffer.alloc(0);
  let declaredSize: number | undefined;
  let size = 0;
  let toSkip = 0;
  let hasPicture = false;
  let hasMetadata = false;

  for await (const part of source) {
    size += part.length;
    let position = 0;
    while (position < part.length) {
      if (toSkip > 0) {
        const skipped = Math.min(toSkip, part.length - position);
        toSkip -= skipped;
        position += skipped;
        continue;
      }

      const wanted =
        (declaredSize === undefined ? fileHeaderLength : chunkHeaderLength) -
        header.length;
      const bytes = part.subarray(position, position + wanted);
      header = Buffer.concat([header, bytes]);
      position += bytes.length;
      if (bytes.length < wanted) break;

      const name = header.toString('latin1', 0, 4);
      const length = header.readUInt32LE(4);
      if (declaredSize === undefined) {
        if (name !== 'RIFF' || header.toString('latin1', 8) !== 'WEBP') {
          return 'invalid';
        }
        declaredSize = length + chunkHeaderLength;
      } else {
        hasPicture ||= pictureChunks.has(name);
        hasMetadata ||= !isPictureData(name);
        // The chunks inside a frame are read like all others.
        toSkip = name === 'ANMF' ? frameHeaderLength : paddedLength(length);
      }
      header = Buffer.alloc(0);
    }
  }

  const isComplete =
    size === declaredSize && toSkip === 0 && header.length === 0;
  if (!isComplete || !hasPicture) return 'invalid';
  return hasMetadata ? 'metadata' : 'clean';
}

/**
 * Copies a WebP file without its metadata. The picture stays as it is, byte
 * for byte. Call it for a file that {@link inspectWebp} did not refuse.
 */
export function removeWebpMetadata(file: Uint8Array): Buffer {
  const body = keepPictureData(Buffer.from(file).subarray(fileHeaderLength));
  return toChunk('RIFF', Buffer.concat([Buffer.from('WEBP'), body]));
}

function keepPictureData(chunks: Buffer): Buffer {
  const kept: Buffer[] = [];
  let position = 0;
  while (position < chunks.length) {
    const name = chunks.toString('latin1', position, position + 4);
    const length = chunks.readUInt32LE(position + 4);
    const start = position + chunkHeaderLength;
    const body = chunks.subarray(start, start + length);
    if (name === 'ANMF') {
      const frame = keepPictureData(body.subarray(frameHeaderLength));
      kept.push(
        toChunk(name, Buffer.concat([body.subarray(0, frameHeaderLength), frame])),
      );
    } else if (isPictureData(name)) {
      if (name === 'VP8X') body[0] &= ~metadataFlags;
      kept.push(toChunk(name, body));
    }
    position = start + paddedLength(length);
  }
  return Buffer.concat(kept);
}

function toChunk(name: string, body: Buffer): Buffer {
  const header = Buffer.alloc(chunkHeaderLength);
  header.write(name, 'latin1');
  header.writeUInt32LE(body.length, 4);
  return Buffer.concat([header, body, Buffer.alloc(body.length % 2)]);
}
