import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { ConfigService } from '@nestjs/config';
import type {
  ArticleFullTextChunk,
  ArticleFullTextResult,
} from './article-full-text-process.js';
import {
  chunkPage,
  countLetterWords,
  maxCharacters,
  minWords,
  normalizePage,
} from './article-full-text-text.js';

const defaultJobTimeoutMs = 30 * 60_000;
const defaultMaxPages = 200;
const maxPageText = 100_000;
// JSON escaping needs up to 6x the page cap of the service.
const maxLineBytes = 700_000;

export interface ArticleFullTextOcrSettings {
  endpoint: URL;
  jobTimeoutMs: number;
  maxPages: number;
}

export type ArticleFullTextPartialReason =
  'ocr_unavailable' | 'ocr_page_failed' | 'ocr_page_limit';

export interface ArticleFullTextOcrResponse {
  /** Text of every page that the service read successfully. */
  texts: Map<number, string>;
  failure?: 'ocr_unavailable' | 'ocr_page_failed';
}

type ParsedText = Extract<ArticleFullTextResult, { chunks: unknown }>;

export type ArticleFullTextOcrText = ParsedText & {
  partialReason?: ArticleFullTextPartialReason;
  /** Pages that needed OCR and have no OCR result from this run. */
  unreadPages: number[];
};

function positiveInteger(value: string | undefined, fallback: number): number {
  const number = Number(value?.trim() || fallback);
  return Number.isInteger(number) && number > 0 && number <= 2_147_483_647
    ? number
    : fallback;
}

/**
 * The only source of truth for whether this worker runs OCR. The processor, the
 * outbox and the sweep all call it. An empty or invalid URL turns OCR off.
 */
export function resolveArticleFullTextOcr(
  config: Pick<ConfigService, 'get'>,
): ArticleFullTextOcrSettings | undefined {
  const baseUrl = config.get<string>('ARTICLE_FULL_TEXT_OCR_URL')?.trim();
  if (!baseUrl) return undefined;
  let endpoint: URL;
  try {
    endpoint = new URL('/v1/ocr', baseUrl);
  } catch {
    return undefined;
  }
  if (
    !['http:', 'https:'].includes(endpoint.protocol) ||
    endpoint.username ||
    endpoint.password
  ) {
    return undefined;
  }
  return {
    endpoint,
    jobTimeoutMs: positiveInteger(
      config.get<string>('ARTICLE_FULL_TEXT_OCR_JOB_TIMEOUT_MS'),
      defaultJobTimeoutMs,
    ),
    maxPages: positiveInteger(
      config.get<string>('ARTICLE_FULL_TEXT_OCR_MAX_PAGES'),
      defaultMaxPages,
    ),
  };
}

/** Returns undefined for a line that names no page. */
function parseLine(line: string) {
  try {
    const row = JSON.parse(line) as Record<string, unknown> | null;
    if (row && Number.isInteger(row.page)) {
      const { status, text } = row;
      const valid =
        ['ok', 'timeout', 'error'].includes(status as string) &&
        typeof text === 'string' &&
        text.length <= maxPageText;
      return {
        page: row.page as number,
        status: status as string,
        text: valid ? (text as string) : undefined,
      };
    }
  } catch {
    // An invalid line leaves its page without a result.
  }
  return undefined;
}

/**
 * Sends the PDF once and reads one NDJSON line per page. Never rejects.
 * `node:http` has no header timeout, which a queued request would exceed with
 * `fetch`, and it does not follow redirects.
 */
export function requestArticleFullTextOcr(
  bytes: Uint8Array,
  pages: readonly number[],
  { endpoint, jobTimeoutMs }: ArticleFullTextOcrSettings,
): Promise<ArticleFullTextOcrResponse> {
  const url = new URL(endpoint);
  url.searchParams.set('pages', pages.join(','));
  url.searchParams.set('lang', 'vie+eng');
  const requested = new Set(pages);
  const seen = new Set<number>();
  const rejected = new Set<number>();
  const texts = new Map<number, string>();
  const deadline = AbortSignal.timeout(jobTimeoutMs);

  return new Promise((resolve) => {
    let invalidLine = false;
    let settled = false;
    const finish = (broken: boolean) => {
      if (settled) return;
      settled = true;
      let failure: ArticleFullTextOcrResponse['failure'];
      if (deadline.aborted) failure = 'ocr_page_failed';
      // No usable line at all means the service does not speak this contract.
      else if (broken || seen.size === 0) failure = 'ocr_unavailable';
      else if (invalidLine || texts.size < requested.size) {
        failure = 'ocr_page_failed';
      }
      resolve({ texts, failure });
      outgoing.destroy();
    };
    const accept = (line: string) => {
      const row = parseLine(line);
      if (!row || !requested.has(row.page)) {
        invalidLine = true;
      } else if (
        row.text === undefined ||
        seen.has(row.page) ||
        rejected.has(row.page)
      ) {
        // No line of this page can be trusted.
        invalidLine = true;
        rejected.add(row.page);
        texts.delete(row.page);
      } else {
        seen.add(row.page);
        if (row.status === 'ok') texts.set(row.page, row.text);
      }
    };

    const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
    const outgoing = send(url, {
      method: 'POST',
      agent: false,
      signal: deadline,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Length': bytes.byteLength,
      },
    });
    outgoing.on('error', () => finish(true));
    outgoing.on('response', (response) => {
      response.on('error', () => finish(true));
      if (response.statusCode !== 200) {
        finish(true);
        return;
      }
      let buffered = '';
      let lines = 0;
      response.setEncoding('utf8');
      response.on('data', (data: string) => {
        if (settled) return;
        buffered += data;
        let end: number;
        while ((end = buffered.indexOf('\n')) !== -1) {
          const line = buffered.slice(0, end);
          buffered = buffered.slice(end + 1);
          // Bounds the whole response: line length times line count.
          if (line.length > maxLineBytes || ++lines > requested.size * 2) {
            finish(true);
            return;
          }
          accept(line);
        }
        if (buffered.length > maxLineBytes) finish(true);
      });
      response.on('end', () => {
        if (buffered) accept(buffered);
        finish(!response.complete);
      });
      response.on('close', () => {
        if (!response.complete) finish(true);
      });
    });
    outgoing.end(bytes);
  });
}

function codePoints(text: string): number {
  let count = 0;
  for (const _ of text) count++;
  return count;
}

/** Matches the count of `chunkPage`: the content plus the spaces between chunks. */
export function pageCharacters(chunks: ArticleFullTextChunk[]): number {
  return chunks.reduce(
    (total, chunk) => total + codePoints(chunk.content) + 1,
    chunks.length ? -1 : 0,
  );
}

export function groupByPage(
  chunks: ArticleFullTextChunk[],
): Map<number, ArticleFullTextChunk[]> {
  const pages = new Map<number, ArticleFullTextChunk[]>();
  for (const chunk of chunks) {
    const page = pages.get(chunk.page_number);
    if (page) page.push(chunk);
    else pages.set(chunk.page_number, [chunk]);
  }
  return pages;
}

export function flattenPages(
  pages: Map<number, ArticleFullTextChunk[]>,
): ArticleFullTextChunk[] {
  return [...pages.keys()]
    .sort((a, b) => a - b)
    .flatMap((page) => pages.get(page)!);
}

function containsAllWords(text: string, words: string): boolean {
  const known = new Set(text.toLowerCase().split(' '));
  return words
    .toLowerCase()
    .split(' ')
    .every((word) => known.has(word));
}

/**
 * Puts OCR text on the pages that needed it. The result never holds fewer words
 * than the embedded text: a page keeps its embedded chunks when the OCR text
 * misses any of their words.
 */
export function mergeArticleFullTextOcr(
  parsed: ParsedText,
  ocrPages: readonly number[],
  response: ArticleFullTextOcrResponse,
  limited: boolean,
):
  | ArticleFullTextOcrText
  | Extract<ArticleFullTextResult, { failureCode: string }> {
  const tooLarge = { failureCode: 'over_limit', limit: 'characters' } as const;
  const pages = groupByPage(parsed.chunks);
  const unreadPages: number[] = [];
  let characterCount = parsed.characterCount;

  for (const pageNumber of ocrPages) {
    const raw = response.texts.get(pageNumber);
    if (raw === undefined) {
      unreadPages.push(pageNumber);
      continue;
    }
    const text = normalizePage(raw);
    if (!text) {
      // Blank output must not remove text that an earlier run read.
      unreadPages.push(pageNumber);
      continue;
    }
    const embedded = pages.get(pageNumber) ?? [];
    const keep = containsAllWords(
      text,
      embedded.map((chunk) => chunk.content).join(' '),
    )
      ? []
      : embedded;
    characterCount -= pageCharacters(embedded) - pageCharacters(keep);

    const chunks: ArticleFullTextChunk[] = [];
    const added = chunkPage(
      text,
      pageNumber,
      maxCharacters - characterCount,
      chunks,
      'ocr',
    );
    if (added === undefined) return tooLarge;
    characterCount += added;
    pages.set(pageNumber, [
      ...chunks,
      ...keep.map((chunk, index) => ({
        ...chunk,
        chunk_no: chunks.length + index + 1,
      })),
    ]);
  }

  // Ordered by how much the reader is missing.
  const partialReason =
    response.failure ?? (limited ? 'ocr_page_limit' : undefined);
  const chunks = flattenPages(pages);
  if (!partialReason) {
    let words = 0;
    for (const chunk of chunks) {
      words += countLetterWords(chunk.content, minWords - words);
      if (words >= minWords) break;
    }
    if (words < minWords) return { failureCode: 'no_usable_text' };
  }
  return {
    pageCount: parsed.pageCount,
    characterCount,
    chunks,
    partialReason,
    unreadPages,
  };
}
