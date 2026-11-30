import { createHash } from 'node:crypto';
import type { StorageAdapter } from '@researchos/storage';

export class PdfSourceIntegrityError extends Error {
  constructor() {
    super('PDF source does not match its verified metadata');
    this.name = 'PdfSourceIntegrityError';
  }
}

export async function readVerifiedPdfSource(
  storage: StorageAdapter,
  storageKey: string,
  sizeBytes: number,
  expectedSha256: string,
  signal: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
  const stream = await storage.getObject(storageKey, signal);
  const abortStream = () => stream.destroy(new Error('PDF read timed out'));
  signal.addEventListener('abort', abortStream, { once: true });
  const bytes = new Uint8Array(sizeBytes);
  const sha256 = createHash('sha256');
  let offset = 0;

  try {
    signal.throwIfAborted();
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      signal.throwIfAborted();
      if (offset + chunk.length > sizeBytes) {
        throw new PdfSourceIntegrityError();
      }
      bytes.set(chunk, offset);
      sha256.update(chunk);
      offset += chunk.length;
    }
  } finally {
    signal.removeEventListener('abort', abortStream);
    stream.destroy();
  }

  if (offset !== sizeBytes || sha256.digest('hex') !== expectedSha256) {
    throw new PdfSourceIntegrityError();
  }
  return bytes;
}
