import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { quoteRanges } from './assistant-highlights';

function anchor(text: string) {
  const value = text.normalize('NFKC').replace(/\s/gu, '').toLowerCase();
  const sha = createHash('sha256').update(value).digest('hex');
  let hash = 0;
  for (let i = 0; i < value.length; i++)
    hash = (Math.imul(hash, 31) + value.charCodeAt(i)) >>> 0;
  return [value.length, sha, hash].join(':');
}

it('maps compacted quote boundaries to the original PDF text across lines', async () => {
  const value = 'Thử   nghiệm\nở văn phòng oﬃce';
  const raw = '123 😀 ' + value + ' — Annex';
  const ranges = await quoteRanges(raw, [
    anchor('THỬ NGHIỆM Ở VĂN PHÒNG office'),
  ]);
  expect(ranges.map(({ start, end }) => raw.slice(start, end))).toEqual([
    value,
  ]);
});
it('discards ambiguous or missing quotes and bad digests even with the correct checksum', async () => {
  const text = 'Study ABC';
  expect(await quoteRanges(text + ' ' + text, [anchor(text)])).toEqual([]);
  expect(
    await quoteRanges(text, [
      anchor('Study DEF'),
      'bad',
      anchor(text).replace(/:[a-f0-9]+:/, ':' + '0'.repeat(64) + ':'),
    ]),
  ).toEqual([]);
});
it('does not mark half of a ligature and merges overlapping valid matches', async () => {
  expect(await quoteRanges('aﬃx', [anchor('af')])).toEqual([]);
  expect(await quoteRanges('abcdef', [anchor('cdef'), anchor('abc')])).toEqual([
    { start: 0, end: 6 },
  ]);
});
it('does not search unbounded page text', async () => {
  expect(
    await quoteRanges('x'.repeat(100001) + 'article', [anchor('article')]),
  ).toEqual([]);
});
