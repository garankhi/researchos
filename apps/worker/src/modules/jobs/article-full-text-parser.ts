import { fileURLToPath } from 'node:url';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type {
  ArticleFullTextChunk,
  ArticleFullTextResult,
} from './article-full-text-process.js';

const maxPages = 1_000;
const maxCharacters = 5_000_000;
const maxChunkCharacters = 20_000;
const minWords = 5;

const pdfjs = import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs');
const standardFontDataUrl =
  fileURLToPath(new URL('../../standard_fonts', pdfjs)) + '/';
const cMapUrl = fileURLToPath(new URL('../../cmaps', pdfjs)) + '/';

function normalizePage(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\s\p{White_Space}]+/gu, ' ')
    .replace(/[\p{Cc}\p{Cs}]/gu, '')
    .replace(/ +/gu, ' ')
    .trim();
}

function chunkPage(
  text: string,
  pageNumber: number,
  remainingCharacters: number,
  chunks: ArticleFullTextChunk[],
): number | undefined {
  let characterCount = 0;
  let chunkNo = 1;
  for (let start = 0; start < text.length;) {
    let end = start;
    let length = 0;
    let lastSpace = -1;
    let lengthBeforeSpace = 0;
    while (end < text.length && length < maxChunkCharacters) {
      const unit = text.charCodeAt(end);
      if (unit === 32) {
        lastSpace = end;
        lengthBeforeSpace = length;
      }
      // The normalized text contains only complete surrogate pairs.
      end += unit >= 0xd800 && unit <= 0xdbff ? 2 : 1;
      length++;
    }

    if (end < text.length && text[end] !== ' ' && lastSpace > start) {
      end = lastSpace;
      length = lengthBeforeSpace;
    }
    const next = text[end] === ' ' ? end + 1 : end;
    characterCount += length + next - end;
    if (characterCount > remainingCharacters) return undefined;

    chunks.push({
      page_number: pageNumber,
      chunk_no: chunkNo++,
      text_source: 'embedded',
      content: text.slice(start, end),
    });
    start = next;
  }
  return characterCount;
}

function classifyPdfError(error: unknown): ArticleFullTextResult {
  if (error instanceof Error) {
    if (error.name === 'PasswordException') return { failureCode: 'encrypted' };
    // PDF.js wraps worker-side format errors before passing them to the caller.
    const formatError = /^(?:FormatError|XRefParseException)(?::|$)/u;
    if (
      error.name === 'InvalidPDFException' ||
      formatError.test(error.name) ||
      (error.name === 'UnknownErrorException' &&
        'details' in error &&
        typeof error.details === 'string' &&
        formatError.test(error.details))
    ) {
      return { failureCode: 'corrupt' };
    }
  }
  return { failureCode: 'unavailable' };
}

export async function extractArticleFullText(
  bytes: Uint8Array<ArrayBuffer>,
): Promise<ArticleFullTextResult> {
  const header = Buffer.from(bytes.subarray(0, 1024)).toString('latin1');
  if (!header.includes('%PDF-')) return { failureCode: 'unsupported' };

  try {
    const task = getDocument({
      data: bytes,
      stopAtErrors: true,
      useSystemFonts: false,
      standardFontDataUrl,
      cMapUrl,
    });
    try {
      const pdf = await task.promise;
      const { info } = await pdf.getMetadata();
      if ((info as Record<string, unknown>).EncryptFilterName) {
        return { failureCode: 'encrypted' };
      }
      if (pdf.numPages > maxPages) {
        return { failureCode: 'over_limit', limit: 'pages' };
      }

      const chunks: ArticleFullTextChunk[] = [];
      let characterCount = 0;
      let wordCount = 0;
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        const page = await pdf.getPage(pageNumber);
        const reader = page
          .streamTextContent({ disableNormalization: true })
          .getReader();
        const runs: string[] = [];
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            for (const item of value.items) {
              if (!('str' in item)) continue;
              runs.push(item.str);
              if (item.hasEOL) runs.push(' ');
            }
          }
        } finally {
          reader.releaseLock();
          page.cleanup();
        }

        const text = normalizePage(runs.join(''));
        const pageCharacters = chunkPage(
          text,
          pageNumber,
          maxCharacters - characterCount,
          chunks,
        );
        if (pageCharacters === undefined) {
          return { failureCode: 'over_limit', limit: 'characters' };
        }
        characterCount += pageCharacters;
        if (wordCount < minWords) {
          for (const [word] of text.matchAll(/\S+/gu)) {
            if (/\p{L}/u.test(word)) wordCount++;
            if (wordCount === minWords) break;
          }
        }
      }

      if (wordCount < minWords) return { failureCode: 'no_usable_text' };
      return { pageCount: pdf.numPages, characterCount, chunks };
    } finally {
      await task.destroy();
    }
  } catch (error) {
    return classifyPdfError(error);
  }
}
