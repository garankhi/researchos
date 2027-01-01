import { createHash } from 'node:crypto';

export const pdfWindowChars = 1200;
export const pdfWindowOverlap = 160;
const dimensions = 1024;

export function pdfIndexVersion(digest: string): string {
  if (!/^[a-f0-9]{64}$/i.test(digest)) throw new Error('Invalid model digest');
  return `pdf:v1:${digest.toLowerCase()}:${pdfWindowChars}:${pdfWindowOverlap}:${dimensions}`;
}

function validate(vector: Float32Array): Float32Array {
  if (
    vector.length !== dimensions ||
    !vector.every(Number.isFinite) ||
    Math.abs(Math.hypot(...vector) - 1) > 1e-5
  )
    throw new Error('Invalid stored PDF vector');
  return vector;
}

export function encodePdfVector(vector: Float32Array): Uint8Array<ArrayBuffer> {
  validate(vector);
  const bytes = Buffer.alloc(dimensions * 4);
  for (let i = 0; i < dimensions; i++) bytes.writeFloatLE(vector[i], i * 4);
  return bytes;
}

export function decodePdfVector(bytes: Uint8Array): Float32Array {
  if (bytes.byteLength !== dimensions * 4)
    throw new Error('Invalid stored PDF vector length');
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return validate(
    Float32Array.from({ length: dimensions }, (_, i) =>
      buffer.readFloatLE(i * 4),
    ),
  );
}

function cosine(vector: Float32Array, query: Float32Array) {
  const dot = vector.reduce((sum, n, i) => sum + n * query[i], 0);
  return Math.max(-1, Math.min(1, dot));
}

function prompt(question: string) {
  return (
    'Instruct: Given a scientific question, retrieve a passage that answers it.\nQuery: ' +
    question
  );
}

type Options = {
  baseURL?: string;
  model?: string;
  maxEntries?: number;
  batchSize?: number;
};

type Tag = {
  name?: string;
  digest?: string;
  remote_host?: string;
  remote_model?: string;
};

function normalize(value: unknown): Float32Array {
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > 4096 ||
    !value.every(Number.isFinite)
  )
    throw new Error('Invalid embedding');
  const norm = Math.hypot(...value);
  if (!Number.isFinite(norm) || !norm) throw new Error('Invalid vector norm');
  return Float32Array.from(value, (n: number) => n / norm);
}

/** Only rank passages already authorized for this request. Never cache text or query vectors. */
export class PdfEmbeddings {
  private readonly endpoint: URL | null;
  private readonly model: string;
  private readonly capacity: number;
  private readonly batchSize: number;
  private readonly cache = new Map<string, Float32Array>();
  private busy = false;
  private hits = 0;
  private misses = 0;

  constructor(options: Options = {}) {
    const url = URL.parse(
      options.baseURL ??
        (process.env.ASSISTANT_EMBEDDING_URL?.trim() ||
          'http://127.0.0.1:11434'),
    );
    this.endpoint =
      url &&
      ['http:', 'https:'].includes(url.protocol) &&
      // “ollama” is the Compose service. Passages never leave our own hosts.
      ['localhost', '127.0.0.1', '[::1]', 'ollama'].includes(url.hostname) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      url.pathname === '/'
        ? url
        : null;
    this.model =
      options.model ??
      (process.env.ASSISTANT_EMBEDDING_MODEL?.trim() || 'qwen3-embedding:0.6b');
    this.capacity = options.maxEntries ?? 2048;
    this.batchSize = options.batchSize ?? 2;
    if (
      !Number.isSafeInteger(this.capacity) ||
      this.capacity < 0 ||
      !Number.isSafeInteger(this.batchSize) ||
      this.batchSize < 1
    )
      throw new RangeError('Invalid PDF embedding limits');
  }

  get stats() {
    return { hits: this.hits, misses: this.misses } as const;
  }

  private async request(path: string, signal: AbortSignal, input?: string[]) {
    signal.throwIfAborted();
    if (!this.endpoint) throw new Error('Invalid local embedding endpoint');
    const response = await fetch(new URL(path, this.endpoint), {
      signal,
      redirect: 'error',
      ...(input && {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: this.model, input, truncate: false }),
      }),
    });
    if (!response.ok) throw new Error('Embedding service unavailable');
    return (await response.json()) as {
      models?: Tag[];
      embeddings?: unknown[];
    };
  }

  async digest(signal: AbortSignal): Promise<string> {
    const { models } = await this.request('/api/tags', signal);
    const tag = models?.find((m) => m.name === this.model);
    if (
      !tag?.digest ||
      !/^[a-f0-9]{64}$/i.test(tag.digest) ||
      tag.remote_host ||
      tag.remote_model ||
      /[-:]cloud$/i.test(this.model)
    )
      throw new Error('Local model unavailable');
    return tag.digest.toLowerCase();
  }

  private async embed(texts: string[], version: string, signal: AbortSignal) {
    const { embeddings } = await this.request('/api/embed', signal, texts);
    // A tag can change during a long CPU job. Commit only verified batches.
    if (
      !Array.isArray(embeddings) ||
      embeddings.length !== texts.length ||
      (await this.digest(signal)) !== version
    )
      throw new Error('Invalid embedding batch');
    signal.throwIfAborted();
    return embeddings.map(normalize);
  }

  private async exclusive<T>(signal: AbortSignal, work: () => Promise<T>) {
    signal.throwIfAborted();
    if (this.busy) throw new Error('Embedding service busy');
    this.busy = true;
    try {
      return await work();
    } catch {
      signal.throwIfAborted();
      // Provider diagnostics may include a submitted passage.
      throw new Error('Local PDF embeddings unavailable');
    } finally {
      this.busy = false;
    }
  }

  async documents(
    texts: string[],
    digest: string,
    signal: AbortSignal,
  ): Promise<Float32Array[]> {
    return this.exclusive(signal, async () => {
      const result: Float32Array[] = [];
      for (let i = 0; i < texts.length; i += this.batchSize) {
        if ((await this.digest(signal)) !== digest)
          throw new Error('Model changed');
        const batch = await this.embed(
          texts.slice(i, i + this.batchSize),
          digest,
          signal,
        );
        result.push(...batch.map(validate));
      }
      return result;
    });
  }

  async storedScores(
    question: string,
    vectors: Uint8Array[],
    digest: string,
    signal: AbortSignal,
  ): Promise<number[]> {
    return this.exclusive(signal, async () => {
      if (!vectors.length) return [];
      const stored = vectors.map(decodePdfVector);
      if ((await this.digest(signal)) !== digest)
        throw new Error('Model changed');
      const [query] = await this.embed([prompt(question)], digest, signal);
      validate(query);
      return stored.map((vector) => cosine(vector, query));
    });
  }

  async scores(
    question: string,
    inputs: { key: string; text: string }[],
    signal: AbortSignal,
  ): Promise<number[]> {
    signal.throwIfAborted();
    if (!inputs.length) return [];
    return this.exclusive(signal, async () => {
      const version = await this.digest(signal);
      const [query] = await this.embed([prompt(question)], version, signal);
      const keys = inputs.map(({ key, text }) =>
        createHash('sha256')
          .update(JSON.stringify([version, key, text]))
          .digest('hex'),
      );
      const vectors = new Map<string, Float32Array>();
      const missing = new Map<string, string>();
      for (const [i, key] of keys.entries()) {
        const cached = this.cache.get(key);
        if (cached?.length === query.length) {
          this.hits++;
          this.cache.delete(key);
          this.cache.set(key, cached);
          vectors.set(key, cached);
        } else {
          this.misses++;
          missing.set(key, inputs[i].text);
        }
      }
      const queue = [...missing];
      for (let i = 0; i < queue.length; i += this.batchSize) {
        const batch = queue.slice(i, i + this.batchSize);
        const result = await this.embed(
          batch.map(([, text]) => text),
          version,
          signal,
        );
        if (result.some((v) => v.length !== query.length))
          throw new Error('Inconsistent embedding dimensions');
        for (const [index, [key]] of batch.entries()) {
          vectors.set(key, result[index]);
          this.cache.set(key, result[index]);
          if (this.cache.size > this.capacity)
            this.cache.delete(this.cache.keys().next().value!);
        }
      }
      return keys.map((key) => cosine(vectors.get(key)!, query));
    });
  }
}
