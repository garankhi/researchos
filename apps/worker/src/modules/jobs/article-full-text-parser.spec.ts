import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  rmdir,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  embeddedTextPdf,
  encryptedPdf,
  imageOnlyPdf,
} from '../../../test/fixtures/article-full-text-pdf.fixture.js';
import type { runArticleFullTextProcess } from './article-full-text-process.js';

type RunParser = typeof runArticleFullTextProcess;

const processFile = 'article-full-text-process.js';
const parserFile = 'article-full-text-parser.js';
const textFile = 'article-full-text-text.js';
const failureDirectory = 'failure-scenarios';
const usableText = 'alpha bravo charlie delta echo';
let compiledDir: string | undefined;
let runParser: RunParser;
let runFailureScenario: RunParser;

async function compileSource(filename: string): Promise<string> {
  const source = await readFile(new URL(filename, import.meta.url), 'utf8');
  return transpileModule(source, {
    fileName: filename,
    compilerOptions: {
      module: ModuleKind.ESNext,
      target: ScriptTarget.ES2023,
    },
  }).outputText;
}

async function loadProcess(directory: string): Promise<RunParser> {
  const url = pathToFileURL(join(directory, processFile)).href;
  const module = (await import(
    /* @vite-ignore */ url
  )) as typeof import('./article-full-text-process.js');
  return module.runArticleFullTextProcess;
}

beforeAll(async () => {
  const [processSource, parserSource, textSource, fixtureSource] =
    await Promise.all([
      compileSource('article-full-text-process.ts'),
      compileSource('article-full-text-parser.ts'),
      compileSource('article-full-text-text.ts'),
      readFile(
        new URL(
          '../../../test/fixtures/article-full-text-failure.fixture.mjs',
          import.meta.url,
        ),
        'utf8',
      ),
    ]);
  // Run plain Node ESM in the child, matching the build's module layout.
  const directory = await mkdtemp(
    fileURLToPath(new URL('../../../.article-full-text-', import.meta.url)),
  );
  compiledDir = directory;
  const failureDir = join(directory, failureDirectory);
  await mkdir(failureDir);
  await Promise.all([
    writeFile(join(directory, processFile), processSource),
    writeFile(join(directory, parserFile), parserSource),
    writeFile(join(directory, textFile), textSource),
    writeFile(join(failureDir, processFile), processSource),
    writeFile(join(failureDir, parserFile), fixtureSource),
  ]);
  [runParser, runFailureScenario] = await Promise.all([
    loadProcess(directory),
    loadProcess(failureDir),
  ]);
});

afterAll(async () => {
  const directory = compiledDir;
  if (!directory) return;
  const failureDir = join(directory, failureDirectory);
  await Promise.all(
    [directory, failureDir].flatMap((dir) =>
      [processFile, parserFile, textFile].map((file) =>
        rm(join(dir, file), { force: true }),
      ),
    ),
  );
  await rmdir(failureDir);
  await rmdir(directory);
});

describe('Article PDF full text', () => {
  it('returns chunks by their original one-based page number and skips empty pages', async () => {
    const thirdPage = 'foxtrot golf hotel';
    expect(
      await runParser(embeddedTextPdf([usableText, '', thirdPage])),
    ).toEqual({
      pageCount: 3,
      characterCount: usableText.length + thirdPage.length,
      chunks: [
        {
          page_number: 1,
          chunk_no: 1,
          text_source: 'embedded',
          content: usableText,
        },
        {
          page_number: 3,
          chunk_no: 1,
          text_source: 'embedded',
          content: thirdPage,
        },
      ],
    });
  });

  it('extracts a long document through its last page with numbered chunks', async () => {
    const page = `${usableText} `.repeat(1_100).trim();
    const lastPage = 'words only on the final page';
    const result = await runParser(
      embeddedTextPdf([...Array<string>(16).fill(page), lastPage]),
    );
    expect(result).not.toHaveProperty('failureCode');
    if ('failureCode' in result) throw new Error(result.failureCode);
    expect(result.pageCount).toBe(17);
    expect(result.characterCount).toBe(16 * page.length + lastPage.length);
    expect(result.chunks).toHaveLength(33);
    expect(
      result.chunks
        .filter(({ page_number }) => page_number === 16)
        .map(({ chunk_no }) => chunk_no),
    ).toEqual([1, 2]);
    expect(result.chunks.at(-1)).toEqual({
      page_number: 17,
      chunk_no: 1,
      text_source: 'embedded',
      content: lastPage,
    });
  });

  it('decodes Vietnamese through ToUnicode and applies NFKC, whitespace and control cleanup', async () => {
    const text = 'Tiếng Việt vẫn đọc được rõ ràng';
    expect(
      await runParser(
        embeddedTextPdf(['Ｔiếng   Vi\0ệt\u0001\u00a0vẫn đọc được rõ ràng']),
      ),
    ).toEqual({
      pageCount: 1,
      characterCount: text.length,
      chunks: [
        { page_number: 1, chunk_no: 1, text_source: 'embedded', content: text },
      ],
    });
  });

  it('splits first at whitespace, then within a long token at a code-point boundary', async () => {
    const firstPart = 'a'.repeat(19_999) + '𐐀';
    const remaining = 'đ'.repeat(1_000) + ' following word stays intact';
    const text = `${usableText} ${firstPart}${remaining}`;
    const result = await runParser(embeddedTextPdf([text]));
    expect(result).toEqual({
      pageCount: 1,
      characterCount: usableText.length + 1 + 20_000 + remaining.length,
      chunks: [usableText, firstPart, remaining].map((content, index) => ({
        page_number: 1,
        chunk_no: index + 1,
        text_source: 'embedded',
        content,
      })),
    });
  });

  it.each([
    ['unsupported', () => Buffer.from('not a PDF')],
    ['corrupt', () => Buffer.from('%PDF-1.7\ninvalid PDF')],
    ['encrypted', () => encryptedPdf(true)],
    ['encrypted', () => encryptedPdf(false)],
    [
      'no_usable_text',
      () => embeddedTextPdf(['alpha bravo', '', 'charlie delta']),
    ],
  ])('classifies %s PDF input', async (failureCode, makeBytes) => {
    expect(await runParser(makeBytes())).toEqual({ failureCode });
  });

  it('returns OCR pages for a PDF that only contains an image when detection is enabled', async () => {
    const bytes = imageOnlyPdf();
    expect(await runParser(bytes)).toEqual({ failureCode: 'no_usable_text' });
    expect(await runParser(bytes, { detectScanned: true })).toEqual({
      pageCount: 1,
      characterCount: 0,
      chunks: [],
      ocrPages: [1],
    });
  });

  it('returns a blank page without scheduling it for OCR', async () => {
    expect(
      await runParser(embeddedTextPdf(['']), { detectScanned: true }),
    ).toEqual({ pageCount: 1, characterCount: 0, chunks: [], ocrPages: [] });
  });

  it('keeps text with a logo out of OCR at the three-word threshold', async () => {
    const text = 'alpha bravo charlie';
    const bytes = embeddedTextPdf([text], [1]);
    expect(await runParser(bytes, { detectScanned: true })).toEqual({
      pageCount: 1,
      characterCount: text.length,
      chunks: [
        { page_number: 1, chunk_no: 1, text_source: 'embedded', content: text },
      ],
      ocrPages: [],
    });
  });

  it('selects only image pages with sparse text in a mixed PDF and retains their embedded text', async () => {
    const sparseText = 'foxtrot golf 123';
    const bytes = embeddedTextPdf([usableText, '', '', sparseText], [1, 3, 4]);
    expect(await runParser(bytes, { detectScanned: true })).toEqual({
      pageCount: 4,
      characterCount: usableText.length + sparseText.length,
      chunks: [
        {
          page_number: 1,
          chunk_no: 1,
          text_source: 'embedded',
          content: usableText,
        },
        {
          page_number: 4,
          chunk_no: 1,
          text_source: 'embedded',
          content: sparseText,
        },
      ],
      ocrPages: [3, 4],
    });
  });

  it.each([
    ['corrupt', () => Buffer.from('%PDF-1.7\ninvalid PDF')],
    ['encrypted', () => encryptedPdf(true)],
    ['encrypted', () => encryptedPdf(false)],
  ])(
    'preserves the %s classification when detection is enabled',
    async (failureCode, makeBytes) => {
      expect(await runParser(makeBytes(), { detectScanned: true })).toEqual({
        failureCode,
      });
    },
  );

  it('rejects oversized input before starting a child', async () => {
    const bytes = new Uint8Array(50 * 1024 * 1024 + 1);
    expect(await runParser(bytes, { timeoutMs: 1 })).toEqual({
      failureCode: 'over_limit',
      limit: 'bytes',
    });
  });

  it('rejects a document above the page budget', async () => {
    const bytes = embeddedTextPdf(Array<string>(1_001).fill(usableText));
    expect(await runParser(bytes)).toEqual({
      failureCode: 'over_limit',
      limit: 'pages',
    });
  });

  it('rejects a document above the character budget without returning partial chunks', async () => {
    const page = `${usableText} `.repeat(1_700).trim();
    const bytes = embeddedTextPdf(Array<string>(100).fill(page));
    expect(await runParser(bytes)).toEqual({
      failureCode: 'over_limit',
      limit: 'characters',
    });
  }, 30_000);

  it.each([
    ['deadline', { timeoutMs: 1_000 }],
    ['heap', { timeoutMs: 15_000 }],
    ['rss', { maxRssMb: 128, timeoutMs: 8_000 }],
  ] as const)(
    'reports %s exhaustion and can parse another file',
    async (limit, options) => {
      expect(await runFailureScenario(Buffer.from(limit), options)).toEqual({
        failureCode: 'over_limit',
        limit,
      });
      expect(await runParser(embeddedTextPdf([usableText]))).toMatchObject({
        pageCount: 1,
      });
    },
    20_000,
  );

  it('reports an unexpected child exit as temporarily unavailable', async () => {
    expect(await runFailureScenario(Buffer.from('crash'))).toEqual({
      failureCode: 'unavailable',
    });
  });

  it('reads the RSS cap from the worker environment without forwarding secrets or Node options', async () => {
    vi.stubEnv('ARTICLE_FULL_TEXT_MAX_RSS_MB', '1');
    vi.stubEnv('RESEARCHOS_FULL_TEXT_TEST_SECRET', 'fixture-only');
    vi.stubEnv('NODE_OPTIONS', '--trace-warnings');
    try {
      expect(await runParser(embeddedTextPdf([usableText]))).toEqual({
        failureCode: 'over_limit',
        limit: 'rss',
      });
      expect(
        await runFailureScenario(Buffer.from('env'), {
          detectScanned: true,
          maxRssMb: 768,
        }),
      ).toEqual({ failureCode: 'unsupported' });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
