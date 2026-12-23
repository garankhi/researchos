import { afterEach, describe, expect, it, vi } from 'vitest';
import { pdfIndexVersion, type PrismaService } from '@researchos/database';
import { PdfEmbeddingIndexService } from './pdf-embedding-index.service.js';

const digest = 'f'.repeat(64);
const row = {
  extraction_id: 'extraction',
  page_number: 3,
  chunk_no: 1,
  window_start: 1,
  lease_token: 'claim',
  snippet: 'Private test passage',
};

function fixture() {
  vi.stubEnv('ASSISTANT_PDF_INDEX', 'true');
  const query = vi.fn().mockResolvedValue([]);
  const execute = vi.fn().mockResolvedValue(1);
  const service = new PdfEmbeddingIndexService({
    $queryRaw: query,
    $executeRaw: execute,
  } as unknown as PrismaService);
  const model = vi
    .spyOn(service.embeddings, 'digest')
    .mockResolvedValue(digest);
  const vector = new Float32Array(1024);
  vector[0] = 1;
  const documents = vi
    .spyOn(service.embeddings, 'documents')
    .mockResolvedValue([vector]);
  return { service, query, execute, model, documents };
}

describe('PDF embedding maintenance', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });
  it('never calls Ollama or Postgres unless indexing is explicitly enabled', async () => {
    const { service, query, execute, model } = fixture();
    vi.stubEnv('ASSISTANT_PDF_INDEX', undefined);
    expect(await service.maintain()).toBe(false);
    expect(model).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });
  it('rescans on digest change or on the sweep interval, not every batch', async () => {
    vi.useFakeTimers();
    const { service, execute, model, documents } = fixture();
    expect(await service.maintain()).toBe(false);
    expect(await service.maintain()).toBe(false);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute.mock.calls[0]).toContain(pdfIndexVersion(digest));
    const updated = 'a'.repeat(64);
    model.mockResolvedValue(updated);
    await service.maintain();
    expect(execute.mock.calls[1]).toContain(pdfIndexVersion(updated));
    vi.advanceTimersByTime(60_000);
    await service.maintain();
    expect(execute).toHaveBeenCalledTimes(3);
    expect(documents).not.toHaveBeenCalled();
  });
  it('sends only claimed text and guards completion with the lease and model version', async () => {
    const { service, query, execute, documents } = fixture();
    query.mockResolvedValueOnce([row]);
    expect(await service.maintain()).toBe(true);
    expect(documents).toHaveBeenCalledWith(
      [row.snippet],
      digest,
      expect.any(AbortSignal),
    );
    expect(execute).toHaveBeenCalledTimes(2);
    const completion = execute.mock.calls[1];
    expect(completion).toEqual(
      expect.arrayContaining([
        row.lease_token,
        pdfIndexVersion(digest),
        expect.any(Uint8Array),
      ]),
    );
    expect(completion).not.toContain(row.snippet);
  });
  it('releases a failed lease for retry without exposing upstream diagnostics', async () => {
    const { service, query, execute, documents } = fixture();
    query.mockResolvedValueOnce([row]);
    documents.mockRejectedValueOnce(new Error(row.snippet));
    await expect(service.maintain()).rejects.toThrow(
      /^PDF embedding batch failed$/,
    );
    expect(execute.mock.calls[1][0].join('')).toContain('attempts=attempts+1');
    expect(JSON.stringify(execute.mock.calls[1])).toContain(row.lease_token);
    expect(JSON.stringify(execute.mock.calls[1])).not.toContain(row.snippet);
  });
  it('uses cancellable one-shot timers and cannot restart after shutdown', async () => {
    vi.useFakeTimers();
    const { service, model } = fixture();
    service.onModuleInit();
    await vi.advanceTimersByTimeAsync(0);
    await service.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(model).toHaveBeenCalledTimes(1);
    expect(await service.maintain()).toBe(false);
  });
});
