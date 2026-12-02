import { fileURLToPath } from 'node:url';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PDFPageProxy } from 'pdfjs-dist';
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

const maxPages = 1_000;
const minWordsPerEmbeddedPage = 3;
const imageOperators = new Set<number>([
  OPS.paintImageXObject,
  OPS.paintInlineImageXObject,
  OPS.paintInlineImageXObjectGroup,
  OPS.paintImageXObjectRepeat,
  OPS.paintImageMaskXObject,
  OPS.paintImageMaskXObjectGroup,
  OPS.paintImageMaskXObjectRepeat,
  OPS.paintSolidColorImageMask,
]);

const pdfjs = import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs');
const standardFontDataUrl =
  fileURLToPath(new URL('../../standard_fonts', pdfjs)) + '/';
const cMapUrl = fileURLToPath(new URL('../../cmaps', pdfjs)) + '/';

async function readPageText(page: PDFPageProxy): Promise<string> {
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
  }
  return normalizePage(runs.join(''));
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
  detectScanned = false,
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
      const ocrPages: number[] | undefined = detectScanned ? [] : undefined;
      let characterCount = 0;
      let wordCount = 0;
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        const page = await pdf.getPage(pageNumber);
        try {
          const text = await readPageText(page);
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
          if (ocrPages) {
            if (
              countLetterWords(text, minWordsPerEmbeddedPage) <
              minWordsPerEmbeddedPage
            ) {
              const { fnArray } = await page.getOperatorList();
              if (fnArray.some((operator) => imageOperators.has(operator))) {
                ocrPages.push(pageNumber);
              }
            }
          } else if (wordCount < minWords) {
            wordCount += countLetterWords(text, minWords - wordCount);
          }
        } finally {
          page.cleanup();
        }
      }

      if (ocrPages) {
        return { pageCount: pdf.numPages, characterCount, chunks, ocrPages };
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
