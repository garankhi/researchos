import {
  type Prisma,
  type PrismaService,
  pdfIndexVersion,
} from '@researchos/database';
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssistantPdf } from './assistant-pdf.js';
import { limits } from './assistant-limits.js';

const digest = '1'.repeat(64);
const version = pdfIndexVersion(digest);
const filter = { fromYear: 2018, toYear: 2025, hasPdf: true };
const sample = ['b', 'a', 'c', 'b'].map((id, i) => ({
  id,
  key: 'window-' + i,
  vector: new Uint8Array([i]),
  indexVersion: version,
}));

function setup() {
  const read = vi.fn((_sql: Prisma.Sql) => sample);
  const execute = vi.fn();
  const tx = { $queryRaw: read, $executeRaw: execute };
  const pdf = new AssistantPdf({
    $transaction: (work: (client: typeof tx) => unknown) => work(tx),
  } as unknown as PrismaService);
  const getDigest = vi
    .spyOn(pdf.embeddings, 'digest')
    .mockResolvedValue(digest);
  const score = vi
    .spyOn(pdf.embeddings, 'storedScores')
    .mockResolvedValue([0.1, 0.6, 0.6, 0.8]);
  const run = (signal = new AbortController().signal) =>
    pdf.rankPapers('viewer', 'query', signal, filter);
  return { pdf, run, read, execute, score, getDigest };
}

describe('local published paper discovery', () => {
  beforeEach(() => {
    vi.stubEnv('ASSISTANT_PDF_INDEX', 'true');
    vi.stubEnv('ASSISTANT_PDF_SEMANTIC', 'true');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('scores just the query, ranks distinct papers by strongest passage and rechecks the authorized windows', async () => {
    const { run, read, execute, score } = setup();
    expect(await run()).toEqual(['b', 'a', 'c']);
    expect(score).toHaveBeenCalledTimes(1);
    expect(score).toHaveBeenCalledWith(
      'query',
      sample.map((r) => r.vector),
      digest,
      expect.any(AbortSignal),
    );
    expect(read).toHaveBeenCalledTimes(2);
    expect(execute.mock.calls[0][0]).toEqual(['SET TRANSACTION READ ONLY']);
    for (const [sql] of read.mock.calls) {
      expect(sql.values).toEqual(
        expect.arrayContaining(['viewer', 2018, 2025]),
      );
      expect(sql.text).not.toMatch(/query|viewer|2018|2025|AS text/i);
      for (const fragment of [
        'visible_search_index',
        'PUBLISHED',
        'SHARED',
        'can_view_output(',
        'can_view_output_file(',
        'current_release_id',
        'output_revision_files',
        'article_pdf_embeddings',
        'sha256',
        'LIMIT',
      ]) {
        expect(sql.text).toContain(fragment);
      }
    }
    expect(read.mock.calls[1][0].text).not.toContain('v.vector');
  });
  it('does no work on disabled index, disabled semantic search or requests excluding PDFs', async () => {
    const { pdf, run, read, getDigest } = setup();
    await expect(
      pdf.rankPapers('viewer', 'query', new AbortController().signal, {
        ...filter,
        hasPdf: false,
      }),
    ).resolves.toEqual([]);
    vi.stubEnv('ASSISTANT_PDF_INDEX', 'false');
    expect(await run()).toEqual([]);
    vi.stubEnv('ASSISTANT_PDF_INDEX', 'true');
    vi.stubEnv('ASSISTANT_PDF_SEMANTIC', 'false');
    expect(await run()).toEqual([]);
    expect(read).not.toHaveBeenCalled();
    expect(getDigest).not.toHaveBeenCalled();
  });
  it('says why it ranked by keywords only, without the question', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockReturnValue();
    const { run, read, score, getDigest } = setup();
    const reason = async () => {
      log.mockClear();
      expect(await run()).toEqual([]);
      expect(log).toHaveBeenCalledTimes(1);
      const [entry] = log.mock.calls[0] as [Record<string, unknown>];
      expect(JSON.stringify(entry)).not.toContain('query');
      expect(entry).toMatchObject({
        event: 'assistant.retrieval',
        scope: 'papers',
        mode: 'lexical',
      });
      return entry.reason;
    };
    read.mockReturnValueOnce(Array(10000).fill(sample[0]));
    expect(await reason()).toBe('oversize');
    read.mockReturnValueOnce([{ ...sample[0], vector: null as never }]);
    expect(await reason()).toBe('index_pending');
    getDigest.mockResolvedValueOnce('2'.repeat(64));
    expect(await reason()).toBe('index_version');
    read.mockReturnValueOnce(sample).mockReturnValueOnce(sample.slice(1));
    expect(await reason()).toBe('sources_changed');
    score.mockRejectedValueOnce(new Error('query failed'));
    expect(await reason()).toBe('unavailable');
    log.mockRestore();
  });
  it('bounds concurrent scans and releases capacity after a failure', async () => {
    const { run, read, score } = setup();
    score.mockRejectedValueOnce(new Error('busy'));
    const first = run();
    expect(await run()).toEqual([]);
    expect(await first).toEqual([]);
    expect(read).toHaveBeenCalledTimes(1);
    expect(await run()).toEqual(['b', 'a', 'c']);
  });
  it('drops results that arrive after the embedding deadline', async () => {
    vi.stubEnv('ASSISTANT_EMBEDDING_TIMEOUT_MS', '1');
    const { run, score } = setup();
    score.mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      return [0.8, 0.3, 0.2, 0.1];
    });
    expect(await run()).toEqual([]);
  });
  it('skips incomplete, outdated or excessive indexes without scoring a biased prefix', async () => {
    const { run, read, score } = setup();
    read
      .mockReturnValueOnce([])
      .mockReturnValueOnce([{ ...sample[0], indexVersion: 'old' }])
      .mockReturnValueOnce(Array(10000).fill(sample[0]));
    for (let i = 0; i < 3; i++) expect(await run()).toEqual([]);
    expect(score).not.toHaveBeenCalled();
  });
  it('drops results when a file is revoked or source content changes during inference', async () => {
    const { run, read } = setup();
    read
      .mockReturnValueOnce(sample)
      .mockReturnValueOnce(sample.slice(1))
      .mockReturnValueOnce(sample)
      .mockReturnValueOnce(sample.map((row) => ({ ...row, key: 'other' })));
    expect(await run()).toEqual([]);
    expect(await run()).toEqual([]);
  });
  it('falls back when overloaded but preserves cancellation and rejects bad scores', async () => {
    const { run, score } = setup();
    score
      .mockRejectedValueOnce(new Error('busy'))
      .mockResolvedValueOnce([NaN, 0.4, 0.1, 0.2]);
    expect(await run()).toEqual([]);
    expect(await run()).toEqual([]);
    await expect(run(AbortSignal.abort())).rejects.toThrow();
  });
  it('caps output after ranking without rewarding duplicate passages', async () => {
    const { run, read, score } = setup();
    const rows = Array.from({ length: limits.listRows + 4 }, (_, i) => ({
      ...sample[0],
      id: String(i),
      key: 'key' + i,
    }));
    read.mockReturnValue(rows);
    score.mockResolvedValue(rows.map((_, i) => (i + 1) / rows.length));
    expect(await run()).toEqual(
      rows
        .reverse()
        .slice(0, limits.listRows)
        .map((row) => row.id),
    );
  });
});
