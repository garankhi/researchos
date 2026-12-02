/** Text rules shared by the parser child and the OCR merge. No PDF.js here. */
import type { ArticleFullTextChunk } from './article-full-text-process.js';

export const maxCharacters = 5_000_000;
export const minWords = 5;
const maxChunkCharacters = 20_000;

export function normalizePage(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\s\p{White_Space}]+/gu, ' ')
    .replace(/[\p{Cc}\p{Cs}]/gu, '')
    .replace(/ +/gu, ' ')
    .trim();
}

export function countLetterWords(text: string, limit: number): number {
  let count = 0;
  for (const [word] of text.matchAll(/\S+/gu)) {
    if (/\p{L}/u.test(word)) count++;
    if (count === limit) break;
  }
  return count;
}

/**
 * Appends the chunks of one normalized page and returns their character count,
 * or undefined when the page does not fit in `remainingCharacters`.
 */
export function chunkPage(
  text: string,
  pageNumber: number,
  remainingCharacters: number,
  chunks: ArticleFullTextChunk[],
  source: ArticleFullTextChunk['text_source'] = 'embedded',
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
      text_source: source,
      content: text.slice(start, end),
    });
    start = next;
  }
  return characterCount;
}
