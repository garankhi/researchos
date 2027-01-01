import {
  pdfIndexVersion,
  type Prisma,
  type PrismaService,
} from '@researchos/database';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { limits } from './assistant-limits.js';
import { AssistantPdf, passageHash } from './assistant-pdf.js';
import type { SearchSource } from './assistant-search.js';

const first = {
  kind: 'OUTPUT',
  id: 'paper-one',
  revision: 'revision-one',
  title: 'One',
  excerpt: 'Metadata',
};
const second = {
  ...first,
  id: 'paper-two',
  revision: 'revision-two',
  title: 'Two',
};
const passage = {
  id: first.id,
  fileId: 'file',
  page: 2,
  chunk: 1,
  extraction: 'extract',
  partial: true,
  ocr: true,
  text: 'Private passage',
};

function setup(rows: (typeof passage)[] = []) {
  const read = vi.fn((_statement: Prisma.Sql) => rows);
  const execute = vi.fn();
  const tx = { $queryRaw: read, $executeRaw: execute };
  const db = {
    $transaction: (work: (client: typeof tx) => unknown) => work(tx),
  };
  const pdf = new AssistantPdf(db as unknown as PrismaService);
  return { pdf, read, execute };
}

describe('AssistantPdf', () => {
  it('replays a pinned first passage on both sides of the 512-window ranking limit', async () => {
    const wanted = { ...first, ...passage };
    const hash = passageHash(wanted);
    const { pdf, read } = setup();
    for (const size of [512, 513, 512]) {
      read.mockReturnValueOnce(
        Array.from({ length: size }, (_, i) => ({ ...passage, page: i + 2 })),
      );
      expect(await pdf.replay('reader', [first], [hash])).toEqual([wanted]);
    }
    read.mockReturnValueOnce([{ ...passage, text: 'Changed' }]);
    expect(await pdf.replay('reader', [first], [hash])).toEqual([]);
  });
  it('checks pinned windows beyond the ranking budget against the selected release without rescanning the paper', async () => {
    const late = {
      ...first,
      ...passage,
      extraction: '33333333-3333-4333-8333-333333333333',
      page: 900,
      windowStart: 1 + limits.pdfChars - limits.pdfOverlap,
    };
    const { pdf, read } = setup([late]);
    const replay = () =>
      pdf.replay('reader', [first], [passageHash(late)], 12, [
        [late.extraction, late.page, late.chunk, late.windowStart],
      ]);
    expect(await replay()).toEqual([late]);
    const statement = read.mock.calls[0][0];
    expect(statement.text).not.toContain('generate_series');
    expect(statement.text).toContain('can_view_output_file(');
    expect(statement.values).toEqual(
      expect.arrayContaining([
        'reader',
        first.revision,
        late.extraction,
        late.page,
        late.chunk,
        late.windowStart,
      ]),
    );
    for (const updated of [
      { fileId: 'new-file' },
      { extraction: 'new-extraction' },
      { text: 'Changed' },
    ]) {
      read.mockReturnValueOnce([{ ...late, ...updated }]);
      expect(await replay()).toEqual([]);
    }
    read.mockReturnValueOnce([]);
    expect(await replay()).toEqual([]);
  });
  it('replays four papers from multiple agent reads in citation order, keeping individual reads bounded', async () => {
    const works = Array.from({ length: 4 }, (_, i) => ({
      ...first,
      id: 'paper-' + i,
    }));
    const rows = works.map((work) => ({ ...passage, ...work }));
    const { pdf, read } = setup(rows);
    const order = [rows[3], rows[1], rows[0], rows[2]];
    const hashes = order.map(passageHash);
    expect(await pdf.passages('reader', works, 'samples')).toEqual([]);
    expect(read).not.toHaveBeenCalled();
    expect(
      await pdf.replay('reader', works, hashes, limits.agentPdfPassages),
    ).toEqual(order);
    read.mockReturnValue(rows.slice(0, 3));
    expect(
      await pdf.replay('reader', works, hashes, limits.agentPdfPassages),
    ).toEqual([]);
  });
  it('checks availability with the same file permissions, returning IDs only', async () => {
    const read = vi.fn((_query: Prisma.Sql) => [
      { id: first.id, pageCount: 12 },
    ]);
    const execute = vi.fn();
    const tx = { $queryRaw: read, $executeRaw: execute };
    const pdf = new AssistantPdf({
      $transaction: (work: (client: typeof tx) => unknown) => work(tx),
    } as unknown as PrismaService);
    expect(
      await pdf.available('reader', [{ ...first, kind: 'PROJECT' }]),
    ).toEqual(new Set());
    expect(read).not.toHaveBeenCalled();
    expect(await pdf.available('reader', [first, second])).toEqual(
      new Set([first.id]),
    );
    expect(await pdf.availableInfo('reader', [first, second])).toEqual(
      new Map([[first.id, { pageCount: 12 }]]),
    );
    const query = read.mock.calls[0][0];
    expect(query.text).toContain('can_view_output_file');
    expect(query.text).toContain('SELECT DISTINCT ON (p.id) p.id');
    // A slow catalogue must not hold the turn.
    expect(execute.mock.calls[1]).toEqual([
      ["SELECT set_config('statement_timeout', ", ', true)'],
      limits.sqlMs + 'ms',
    ]);
    expect(query.values).toContain('reader');
  });
  it('authorizes and ranks only available indexed files of the selected release', async () => {
    const { pdf, read, execute } = setup([passage]);
    const result = await pdf.passages(
      'reader',
      [first],
      "Phương pháp thử nghiệm? !' | ( solar:* )",
    );
    expect(result).toEqual([{ ...first, ...passage }]);
    expect(result[0].excerpt).toBe(first.excerpt);
    expect(execute.mock.calls[0][0]).toEqual(['SET TRANSACTION READ ONLY']);
    expect(execute.mock.calls[1]).toEqual([
      ["SELECT set_config('statement_timeout', ", ', true)'],
      limits.sqlMs + 'ms',
    ]);
    const statement = read.mock.calls[0][0];
    expect(statement.values).toEqual(
      expect.arrayContaining(['reader', first.id, first.revision]),
    );
    expect(statement.values.slice(-7)).toEqual([
      'phương | pháp | thử | nghiệm | solar',
      limits.pdfPages,
      limits.pdfChars,
      limits.pdfOverlap,
      limits.pdfChars - limits.pdfOverlap,
      limits.pdfCandidates,
      limits.pdfPages,
    ]);
    expect(statement.text).not.toMatch(/solar|reader|paper-one|revision-one/);
    for (const fragment of [
      'o.current_release_id = s.revision',
      'rf.revision_id = r.id',
      'f.id = rf.file_id',
      'e.file_id = f.id',
      'f.is_available',
      'can_view_output(',
      'can_view_output_file(',
      "e.status IN ('INDEXED', 'PARTIAL')",
      'c.extraction_id = p.extraction',
      'c.content_tsv',
      'PARTITION BY ord',
      'ntile(',
      'PARTITION BY ord, band',
      'relevance DESC, within_band, band',
      'DISTINCT ON (ord, snippet)',
    ])
      expect(statement.text).toContain(fragment);
  });

  it.each([
    ['Café cafe\u0301 مَرْحَبًا 日本語', 'café | مَرْحَبًا | 日本語'],
    [
      'The method AND hạn chế x + β = 2',
      'the | method | and | hạn | chế | x | β | 2',
    ],
    ['! ( ) :* | --', null],
    ['', null],
  ])(
    'uses only literal terms from %j and allows a neutral no-hit query',
    async (question, expected) => {
      const { pdf, read } = setup();
      await pdf.passages('reader', [first], question);
      const statement = read.mock.calls[0][0];
      expect(statement.values.at(-7)).toBe(expected);
      expect(statement.text).toContain(
        'coalesce(ts_rank(c.content_tsv, t.q), 0)',
      );
    },
  );

  it('deduplicates the rewritten query before applying its term budget', async () => {
    const words = Array.from(
      { length: limits.pdfTerms + 2 },
      (_, i) => 't' + i,
    );
    const { pdf, read } = setup();
    await pdf.passages('reader', [first], ['T0', ...words].join(' '));
    expect(read.mock.calls[0][0].values.at(-7)).toBe(
      words.slice(0, limits.pdfTerms).join(' | '),
    );
  });

  it('preserves selection order, page references and per-file coverage', async () => {
    const { pdf } = setup([
      passage,
      { ...passage, id: second.id, partial: false, ocr: false, page: 8 },
    ]);
    const rows = await pdf.passages(
      'reader',
      [second, first],
      'Compare results',
    );
    expect(
      rows.map(({ id, revision, page, partial, ocr }) => [
        id,
        revision,
        page,
        partial,
        ocr,
      ]),
    ).toEqual([
      [second.id, second.revision, 8, false, false],
      [first.id, first.revision, 2, true, true],
    ]);
  });

  it('returns no passages if either paper is no longer readable or indexed', async () => {
    const { pdf } = setup([passage]);
    expect(await pdf.passages('reader', [first, second], 'Compare')).toEqual(
      [],
    );
    expect(await pdf.passages('reader', [second], 'Summarize')).toEqual([]);
  });

  it('rejects ambiguous, oversized or non-paper selections before reading the index', async () => {
    const { pdf, read } = setup();
    const invalid: SearchSource[][] = [
      [],
      [first, first],
      Array.from({ length: limits.pdfWorks + 1 }, (_, i) => ({
        ...first,
        id: 'p' + i,
      })),
      [{ ...first, kind: 'RESEARCH_RECORD' }],
      [{ ...first, revision: undefined }],
    ];
    for (const works of invalid)
      expect(await pdf.passages('reader', works, 'Question')).toEqual([]);
    expect(read).not.toHaveBeenCalled();
  });
});

describe('semantic ranking of authorized passages', () => {
  beforeEach(() => vi.stubEnv('ASSISTANT_PDF_INDEX', 'false'));
  afterEach(() => vi.unstubAllEnvs());
  it('does no extra database work when disabled', async () => {
    vi.stubEnv('ASSISTANT_PDF_SEMANTIC', 'false');
    const { pdf, read } = setup([passage]);
    expect(
      await pdf.semantic(
        'reader',
        [first],
        'question',
        new AbortController().signal,
      ),
    ).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
  });
  it('keeps distinct pages per work, validates access twice and replays hashes without a model', async () => {
    vi.stubEnv('ASSISTANT_PDF_SEMANTIC', 'true');
    const other = { ...passage, id: second.id, fileId: 'other' };
    const candidates = [
      passage,
      { ...passage, text: 'best window' },
      { ...passage, page: 4, text: 'next page' },
      { ...passage, page: 5 },
      other,
    ];
    const { pdf, read } = setup(candidates);
    const scores = vi
      .spyOn(pdf.embeddings, 'scores')
      .mockResolvedValue([0.2, 0.9, 0.8, 0.1, 0.3]);
    const result = await pdf.semantic(
      'reader',
      [first, second],
      'question',
      new AbortController().signal,
    );
    expect(result?.rows.map((r) => r.text)).toEqual([
      'best window',
      'next page',
      'Private passage',
      'Private passage',
    ]);
    expect(read).toHaveBeenCalledTimes(2);
    for (const [sql] of read.mock.calls) {
      expect(sql.text).toContain('can_view_output_file(');
      expect(sql.text).toContain('o.current_release_id = s.revision');
      expect(sql.values).toContain('reader');
    }
    expect(result?.hashes.every((h) => /^[0-9a-f]{64}$/.test(h))).toBe(true);
    vi.stubEnv('ASSISTANT_PDF_SEMANTIC', 'false');
    read.mockReturnValueOnce([...candidates].reverse());
    expect(await pdf.replay('reader', [first, second], result!.hashes)).toEqual(
      result!.rows,
    );
    read.mockReturnValueOnce([passage]);
    expect(await pdf.replay('reader', [first, second], result!.hashes)).toEqual(
      [],
    );
    expect(scores).toHaveBeenCalledTimes(1);
  });
  it('keeps the best evidence ahead of a single incidental word on an unrelated page', async () => {
    vi.stubEnv('ASSISTANT_PDF_SEMANTIC', 'true');
    const { pdf } = setup(
      Array.from({ length: 44 }, (_, i) => ({
        ...passage,
        text: 'window ' + i,
        page: i + 1,
        lexical: i === 43 ? 0.001 : 0,
      })),
    );
    vi.spyOn(pdf.embeddings, 'scores').mockResolvedValue(
      Array.from({ length: 44 }, (_, i) => 0.95 - i * 0.02),
    );
    const result = await pdf.semantic(
      'reader',
      [first],
      'Cách đánh giá?',
      AbortSignal.timeout(2000),
    );
    expect(result?.rows.map((row) => row.page)).toEqual([1, 2, 3, 4]);
  });
  it('uses a strong literal match to resolve nearby semantic scores', async () => {
    vi.stubEnv('ASSISTANT_PDF_SEMANTIC', 'true');
    const { pdf } = setup(
      Array.from({ length: 6 }, (_, i) => ({
        ...passage,
        text: 'sample ' + i,
        page: i + 1,
        lexical: i === 5 ? 1 : 0,
      })),
    );
    vi.spyOn(pdf.embeddings, 'scores').mockResolvedValue([
      0.85, 0.84, 0.83, 0.82, 0.81, 0.8,
    ]);
    const result = await pdf.semantic(
      'reader',
      [first],
      'question',
      new AbortController().signal,
    );
    expect(result?.rows.map((row) => row.page)).toEqual([6, 1, 2, 3]);
  });
  it('denies a passage changed during ranking and after publication of another revision', async () => {
    vi.stubEnv('ASSISTANT_PDF_SEMANTIC', 'true');
    const { pdf, read } = setup([passage]);
    vi.spyOn(pdf.embeddings, 'scores').mockImplementation(async () => {
      read.mockReturnValueOnce([{ ...passage, text: 'different' }]);
      return [1];
    });
    const result = await pdf.semantic(
      'reader',
      [first],
      'question',
      new AbortController().signal,
    );
    expect(result?.rows).toEqual([]);
    expect(
      await pdf.replay(
        'reader',
        [{ ...first, revision: 'next' }],
        result!.hashes,
      ),
    ).toEqual([]);
  });
  it('falls back on local service failure or oversized work, but propagates caller cancellation', async () => {
    vi.stubEnv('ASSISTANT_PDF_SEMANTIC', 'true');
    const { pdf, read } = setup([passage]);
    const scores = vi
      .spyOn(pdf.embeddings, 'scores')
      .mockRejectedValue(new Error('unavailable'));
    const run = (signal = new AbortController().signal) =>
      pdf.semantic('reader', [first], 'question', signal);
    expect(await run()).toBeUndefined();
    read.mockReturnValueOnce(Array(513).fill(passage));
    expect(await run()).toBeUndefined();
    await expect(run(AbortSignal.abort())).rejects.toThrow();
    expect(scores).toHaveBeenCalledTimes(1);
  });
});

describe('persisted PDF index', () => {
  const digest = 'b'.repeat(64);
  const indexed = {
    ...passage,
    indexVersion: pdfIndexVersion(digest),
    vector: new Uint8Array(4096),
  };
  beforeEach(() => {
    vi.stubEnv('ASSISTANT_PDF_INDEX', 'true');
    vi.stubEnv('ASSISTANT_PDF_SEMANTIC', 'true');
  });
  afterEach(() => vi.unstubAllEnvs());
  it('scores each clause once across all three papers, retaining four distinct pages per paper and rechecking every permission', async () => {
    const works = [
      first,
      second,
      { ...first, id: 'paper-three', revision: 'three' },
    ];
    const rows = works.flatMap((work) =>
      Array.from({ length: 6 }, (_, i) => ({
        ...passage,
        id: work.id,
        page: i + 1,
        text: 'page ' + i,
      })),
    );
    const { pdf, read } = setup(rows);
    read.mockReturnValueOnce(rows.map((row) => ({ ...indexed, ...row })));
    const vectors = vi
      .spyOn(pdf.embeddings, 'storedScores')
      .mockImplementation(async (query) => {
        return rows.map((row) => {
          if (query === 'How did they sample') return row.page === 6 ? 1 : 0;
          if (query === 'What did they find')
            return row.page === (row.id === first.id ? 4 : 5) ? 1 : 0;
          return 1 / row.page;
        });
      });
    vi.spyOn(pdf.embeddings, 'digest').mockResolvedValue(digest);
    const current = 'How did they sample?\nWhat did they find?';
    const question = current + '\nWhat was the study about?';
    const result = await pdf.semantic(
      'reader',
      works,
      question,
      AbortSignal.timeout(2000),
      current,
    );
    expect(vectors.mock.calls.map((c) => c[0])).toEqual([
      question,
      'How did they sample',
      'What did they find',
    ]);
    expect(new Set(vectors.mock.calls.map((c) => c[3])).size).toBe(1);
    expect(result?.rows.map((r) => r.page)).toEqual([
      1, 6, 4, 2, 1, 6, 5, 2, 1, 6, 5, 2,
    ]);
    expect(read).toHaveBeenCalledTimes(2);
    read.mockReturnValueOnce(rows.slice(0, 12));
    expect(await pdf.replay('reader', works, result!.hashes)).toEqual([]);
    expect(vectors).toHaveBeenCalledTimes(3);
  });
  it('retains the full-query ranking if an optional clause fails but respects cancellation', async () => {
    const rows = Array.from({ length: 6 }, (_, i) => ({
      ...passage,
      text: 'sample ' + i,
      page: i + 1,
    }));
    const { pdf, read } = setup(rows);
    const inputs = rows.map((row) => ({ ...indexed, ...row }));
    const score = vi.spyOn(pdf.embeddings, 'storedScores');
    vi.spyOn(pdf.embeddings, 'digest').mockResolvedValue(digest);
    const controller = new AbortController();
    const run = () =>
      pdf.semantic(
        'reader',
        [first],
        'How many visits? Which clinic?',
        controller.signal,
      );
    read.mockReturnValueOnce(inputs);
    score
      .mockResolvedValueOnce([1, 0.9, 0.8, 0.7, 0.6, 0.5])
      .mockResolvedValueOnce([0, 0, 0, 0, 0, 1])
      .mockRejectedValueOnce(new Error('local busy'));
    expect((await run())?.rows.map((r) => r.page)).toEqual([1, 2, 3, 4]);
    read.mockReturnValueOnce(inputs);
    score
      .mockResolvedValueOnce([1, 0.9, 0.8, 0.7, 0.6, 0.5])
      .mockImplementationOnce(async () => {
        controller.abort();
        throw Error('aborted');
      });
    await expect(run()).rejects.toThrow();
    expect(read).toHaveBeenCalledTimes(3);
  });
  it('scores only the question and rechecks the authorized text without returning vectors', async () => {
    const { pdf, read } = setup([passage]);
    read.mockReturnValueOnce([indexed]);
    const ram = vi.spyOn(pdf.embeddings, 'scores');
    const stored = vi
      .spyOn(pdf.embeddings, 'storedScores')
      .mockResolvedValue([0.8]);
    vi.spyOn(pdf.embeddings, 'digest').mockResolvedValue(digest);
    const result = await pdf.semantic(
      'reader',
      [first],
      'test question',
      AbortSignal.timeout(2000),
    );
    expect(stored).toHaveBeenCalledWith(
      'test question',
      [indexed.vector],
      digest,
      expect.any(AbortSignal),
    );
    expect(ram).not.toHaveBeenCalled();
    expect(result?.rows).toEqual([{ ...first, ...passage }]);
    const [initial, replay] = read.mock.calls;
    expect(initial[0].text).toContain('LEFT JOIN article_pdf_embeddings');
    expect(initial[0].text).toContain('v.content_hash=sha256');
    expect(replay[0].text).not.toContain('article_pdf_embeddings');
    expect(replay[0].text).toContain('can_view_output_file');
  });
  it.each(['pending', 'changed', 'revoked'])(
    'never falls back to on-demand embeddings on %s',
    async (scenario) => {
      const { pdf, read } = setup([passage]);
      read.mockReturnValueOnce(
        scenario === 'pending' ? [indexed, passage] : [indexed],
      );
      read.mockReturnValueOnce([]);
      vi.spyOn(pdf.embeddings, 'digest').mockResolvedValue(
        scenario === 'changed' ? 'a'.repeat(64) : digest,
      );
      const ram = vi.spyOn(pdf.embeddings, 'scores');
      const stored = vi
        .spyOn(pdf.embeddings, 'storedScores')
        .mockResolvedValue([0.8]);
      const result = await pdf.semantic(
        'reader',
        [first],
        'test question',
        AbortSignal.timeout(2000),
      );
      if (scenario === 'revoked') expect(result?.rows).toEqual([]);
      else expect(result).toBeUndefined();
      expect(stored).toHaveBeenCalledTimes(scenario === 'revoked' ? 1 : 0);
      expect(ram).not.toHaveBeenCalled();
    },
  );

  it('readPassages uses hybrid semantic ranking when available and falls back to lexical', async () => {
    const { pdf, read } = setup([passage]);
    vi.stubEnv('ASSISTANT_PDF_SEMANTIC', 'true');
    const sem = vi.spyOn(pdf, 'semantic').mockResolvedValueOnce({
      rows: [{ ...first, ...passage }],
      hashes: ['a'.repeat(64)],
    });
    const hybrid = await pdf.readPassages(
      'reader',
      [first],
      'method',
      new AbortController().signal,
    );
    expect(hybrid.mode).toBe('hybrid');
    expect(hybrid.hashes).toEqual(['a'.repeat(64)]);
    sem.mockResolvedValueOnce(undefined);
    const lexical = await pdf.readPassages(
      'reader',
      [first],
      'method',
      new AbortController().signal,
    );
    expect(lexical.mode).toBe('lexical');
    expect(lexical.rows).toHaveLength(1);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('replay honors an explicit maxHashes cap up to maxWindows', async () => {
    const { pdf } = setup([passage]);
    const five = Array.from({ length: 5 }, () => 'b'.repeat(64));
    expect(await pdf.replay('reader', [first], five)).toEqual([]);
    const distinct = Array.from({ length: 5 }, (_, i) =>
      i.toString(16).padStart(64, '0'),
    );
    // Still fails when hashes don't match current authorized rows, but passes cap check
    expect(await pdf.replay('reader', [first], distinct, 12)).toEqual([]);
  });
});
