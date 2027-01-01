import { afterEach, expect, it, vi } from 'vitest';
import {
  PdfEmbeddings,
  decodePdfVector,
  encodePdfVector,
  pdfIndexVersion,
  pdfWindowChars,
  pdfWindowOverlap,
} from './pdf-embeddings.js';

const digest = 'a'.repeat(64);
const other = 'b'.repeat(64);
const options = { baseURL: 'http://127.0.0.1:11434', model: 'test:local' };
const signal = new AbortController().signal;
function unit(x = 1, y = 0) {
  const v = new Float32Array(1024);
  v[0] = x;
  v[1] = y;
  return v;
}

function setup() {
  const tag = { digest, name: options.model };
  const batches: string[][] = [];
  const vector = vi.fn((text: string) =>
    Array.from(text === 'second' ? unit(0, 5) : unit(3, 0)),
  );
  const fetch = vi.fn(async (url: URL, init: RequestInit) => {
    if (url.pathname === '/api/tags') return Response.json({ models: [tag] });
    if (typeof init.body !== 'string') throw new Error('Missing body');
    const { input } = JSON.parse(init.body) as { input: string[] };
    batches.push(input);
    return Response.json({ embeddings: input.map((text) => vector(text)) });
  });
  vi.stubGlobal('fetch', fetch);
  return { tag, batches, vector, fetch, client: new PdfEmbeddings(options) };
}

afterEach(() => vi.unstubAllGlobals());

it('retains model and splitting semantics in persistent index versions', () => {
  expect(pdfIndexVersion(digest)).toContain(digest);
  expect(pdfIndexVersion(digest)).toContain(
    `:${pdfWindowChars}:${pdfWindowOverlap}:`,
  );
  expect(pdfIndexVersion(other)).not.toEqual(pdfIndexVersion(digest));
  expect(() => pdfIndexVersion('bad')).toThrow();
});
it('uses Float32 LE bytes and respects offsets when reading PostgreSQL buffers', () => {
  const bytes = encodePdfVector(unit(-1));
  expect(bytes).toHaveLength(4096);
  expect(Array.from(bytes.subarray(0, 4))).toEqual([0, 0, 128, 191]);
  const padded = Buffer.concat([Buffer.alloc(3), bytes, Buffer.alloc(7)]);
  expect(decodePdfVector(padded.subarray(3, 4099))).toEqual(unit(-1));
});
it('rejects invalid dimensions, magnitude and non-finite values in either direction', () => {
  expect(() => decodePdfVector(new Uint8Array(4095))).toThrow();
  expect(() => encodePdfVector(new Float32Array(1))).toThrow();
  for (const x of [0, Infinity, NaN, 3]) {
    const bytes = Buffer.alloc(4096);
    bytes.writeFloatLE(x, 0);
    expect(() => encodePdfVector(unit(x))).toThrow();
    expect(() => decodePdfVector(bytes)).toThrow();
  }
});
it('embeds only the question in a fresh API process and preserves stored order', async () => {
  const { client, batches } = setup();
  expect(await client.digest(signal)).toBe(digest);
  const vectors = await client.documents(
    ['first', 'second', 'third'],
    digest,
    signal,
  );
  expect(batches).toEqual([['first', 'second'], ['third']]);
  const api = new PdfEmbeddings(options);
  expect(
    await api.storedScores('q', vectors.map(encodePdfVector), digest, signal),
  ).toEqual([1, 0, 1]);
  expect(batches.slice(2)).toEqual([
    [expect.stringMatching(/^Instruct: .*\nQuery: q$/)],
  ]);
  expect(api.stats).toEqual({ hits: 0, misses: 0 });
});
it('rejects an obsolete version before transmission and after changes during inference', async () => {
  const { tag, batches, client, vector } = setup();
  const stored = [encodePdfVector(unit())];
  await expect(client.documents(['private'], other, signal)).rejects.toThrow(
    'unavailable',
  );
  await expect(client.storedScores('q', stored, other, signal)).rejects.toThrow(
    'unavailable',
  );
  expect(batches).toEqual([]);
  vector.mockImplementation(() => {
    tag.digest = other;
    return Array.from(unit());
  });
  await expect(client.documents(['private'], digest, signal)).rejects.toThrow(
    'unavailable',
  );
  tag.digest = digest;
  await expect(
    client.storedScores('q', stored, digest, signal),
  ).rejects.toThrow('unavailable');
});
it('does not call the model for malformed stored data or cancelled requests', async () => {
  const { client, fetch } = setup();
  await expect(
    client.storedScores('q', [new Uint8Array(4096)], digest, signal),
  ).rejects.toThrow('unavailable');
  await expect(
    client.documents(['private'], digest, AbortSignal.abort()),
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetch).not.toHaveBeenCalled();
});
it('limits concurrent inference and validates live dimensions', async () => {
  const { client, vector } = setup();
  vector.mockReturnValue([1, 0]);
  const stored = [encodePdfVector(unit())];
  const pending = client.storedScores('q', stored, digest, signal);
  await expect(client.documents(['private'], digest, signal)).rejects.toThrow(
    'busy',
  );
  await expect(pending).rejects.toThrow('unavailable');
  await expect(client.documents(['private'], digest, signal)).rejects.toThrow(
    'unavailable',
  );
});
