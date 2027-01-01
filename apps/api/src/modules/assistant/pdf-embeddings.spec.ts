import { afterEach, expect, it, vi } from 'vitest';
import { PdfEmbeddings } from './pdf-embeddings.js';

const options = { baseURL: 'http://127.0.0.1:11434', model: 'fixture:1' };
const rows = [
  { key: 'version:1', text: 'x' },
  { key: 'version:2', text: 'y' },
  { key: 'version:3', text: '-x' },
];
const signal = new AbortController().signal;

function fixture() {
  const tag = { name: options.model, digest: 'a'.repeat(64), remote_host: '' };
  const batches: string[][] = [];
  const vector = vi.fn((text: string): number[] =>
    text === 'y' ? [0, 3] : text === '-x' ? [-1, 0] : [2, 0],
  );
  const send = vi.fn(async (url: URL, init: RequestInit) => {
    if (url.pathname === '/api/tags') return Response.json({ models: [tag] });
    if (typeof init.body !== 'string') throw new Error('Expected a JSON body');
    const { input } = JSON.parse(init.body) as { input: string[] };
    batches.push(input);
    return Response.json({ embeddings: input.map((text) => vector(text)) });
  });
  vi.stubGlobal('fetch', send);
  return { send, batches, tag, vector };
}

afterEach(() => vi.unstubAllGlobals());

it('normalizes vectors, batches unique passages and scores in caller order', async () => {
  const { send, batches } = fixture();
  const client = new PdfEmbeddings(options);
  expect(await client.scores('q', [...rows, rows[0]], signal)).toEqual([
    1, 0, -1, 1,
  ]);
  expect(batches).toEqual([
    [expect.stringMatching(/^Instruct: .*\nQuery: q$/)],
    ['x', 'y'],
    ['-x'],
  ]);
  for (const [url, init] of send.mock.calls) {
    expect(url.origin).toBe(options.baseURL);
    expect(init).toMatchObject({ signal, redirect: 'error' });
    if (typeof init.body === 'string')
      expect(JSON.parse(init.body)).toMatchObject({
        model: options.model,
        truncate: false,
      });
  }
  expect(await client.scores('q', rows, signal)).toEqual([1, 0, -1]);
  expect(batches).toHaveLength(4);
  expect(client.stats).toEqual({ hits: 3, misses: 4 });
});

it('invalidates by document revision, passage text and model digest', async () => {
  const { tag, batches } = fixture();
  const client = new PdfEmbeddings(options);
  const run = (key: string, text: string) =>
    client.scores('q', [{ key, text }], signal);
  await run('v1', 'x');
  await run('v2', 'x');
  expect(await run('v2', 'y')).toEqual([0]);
  tag.digest = 'b'.repeat(64);
  await run('v2', 'y');
  expect(client.stats).toEqual({ hits: 0, misses: 4 });
  expect(batches).toHaveLength(8);
});

it('bounds cached vectors independently from ranking input size', async () => {
  const { batches } = fixture();
  const client = new PdfEmbeddings({ ...options, maxEntries: 2 });
  expect(await client.scores('q', rows, signal)).toEqual([1, 0, -1]);
  await client.scores('q', rows, signal);
  expect(batches.at(-1)).toEqual(['x']);
  expect(client.stats).toEqual({ hits: 2, misses: 4 });
});

it('rejects busy calls immediately and propagates cancellation without caching unfinished batches', async () => {
  const { vector, batches } = fixture();
  const abort = new AbortController();
  vector.mockImplementation((text) => {
    if (text === '-x') abort.abort();
    return [1, 0];
  });
  const client = new PdfEmbeddings(options);
  const pending = client.scores('q', rows, abort.signal);
  await expect(client.scores('q', rows, signal)).rejects.toThrow('busy');
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  await client.scores('q', rows, signal);
  expect(batches.slice(3)).toEqual([[expect.any(String)], ['-x']]);
  expect(client.stats.hits).toBe(2);
});

it('rejects a model replacement during a batch', async () => {
  const { tag, vector } = fixture();
  vector.mockImplementation((text) => {
    if (text === 'y') tag.digest = 'f'.repeat(64);
    return [1, 0];
  });
  const client = new PdfEmbeddings(options);
  await expect(client.scores('q', rows, signal)).rejects.toThrow('unavailable');
  await client.scores('q', rows, signal);
  expect(client.stats.hits).toBe(0);
});

it.each([[], [0, 0], [1], [NaN, 0]].map((v) => ({ v })))(
  'rejects malformed vectors $v without caching them',
  async ({ v }) => {
    const { vector } = fixture();
    vector.mockReturnValueOnce([1, 0]).mockReturnValueOnce(v);
    const client = new PdfEmbeddings(options);
    await expect(client.scores('q', rows, signal)).rejects.toThrow(
      'unavailable',
    );
    await client.scores('q', rows, signal);
    expect(client.stats.hits).toBe(0);
  },
);

it('reaches Ollama by its service name inside Docker', async () => {
  const { send } = fixture();
  await new PdfEmbeddings({
    ...options,
    baseURL: 'http://ollama:11434',
  }).scores('q', rows, signal);
  expect(send).toHaveBeenCalled();
});

it.each([
  'https://example.invalid',
  'http://localhost.example.invalid',
  'http://ollama.example.invalid',
  'http://user@localhost',
  'file:///tmp',
  'bad',
])('never sends content to %s', async (baseURL) => {
  const { send } = fixture();
  await expect(
    new PdfEmbeddings({ ...options, baseURL }).scores('q', rows, signal),
  ).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
});

it('never sends queries to a remote model behind a local endpoint', async () => {
  const { tag, batches } = fixture();
  tag.remote_host = 'https://example.invalid';
  await expect(
    new PdfEmbeddings(options).scores('q', rows, signal),
  ).rejects.toThrow();
  expect(batches).toEqual([]);
});

it('does not expose provider error bodies', async () => {
  const { send } = fixture();
  send.mockRejectedValueOnce(new Error('confidential text'));
  await expect(
    new PdfEmbeddings(options).scores('q', rows, signal),
  ).rejects.toThrow(/^Local PDF embeddings unavailable$/);
});
