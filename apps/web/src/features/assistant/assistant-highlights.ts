type Range = { start: number; end: number };

const compact = (text: string) =>
  text.normalize('NFKC').replace(/\s/gu, '').toLowerCase();

// The rolling checksum only selects candidates. A cryptographic match must
// occur exactly once on this page before we can show an annotation.
async function uniqueMatch(text: string, signature: string) {
  const parts = /^(\d{1,5}):([\da-f]{64}):(\d{1,10})$/.exec(signature);
  if (!parts) return;
  const [, size, digest, checksum] = parts;
  const length = Number(size);
  const expected = Number(checksum);
  if (!length || length > text.length) return;
  let power = 1;
  for (let i = 0; i < length; i++) power = Math.imul(power, 31);
  let hash = 0;
  let candidates = 0;
  let match: Range | undefined;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash, 31) + text.charCodeAt(i);
    if (i >= length) hash -= Math.imul(power, text.charCodeAt(i - length));
    const start = i + 1 - length;
    if (start < 0 || hash >>> 0 !== expected) continue;
    if (++candidates > 8) return;
    const bytes = new TextEncoder().encode(text.slice(start, i + 1));
    const buffer = await crypto.subtle.digest('SHA-256', bytes);
    const hex = Array.from(new Uint8Array(buffer), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('');
    if (hex !== digest) continue;
    if (match) return;
    match = { start, end: i + 1 };
  }
  return match;
}

export async function quoteRanges(raw: string, signatures: string[]) {
  if (!raw || raw.length > 100_000 || !signatures.length) return [];
  const text = compact(raw);
  const matches = await Promise.all(
    signatures.slice(0, 12).map((signature) => uniqueMatch(text, signature)),
  );
  const found = matches.filter((m) => !!m);
  if (!found.length) return [];
  // Map normalized UTF-16 boundaries back to PDF.js text items. A ligature
  // or combining sequence must not be highlighted only in part.
  const ranges: Range[] = [];
  const starts = new Map<number, number>();
  const ends = new Map<number, number>();
  let offset = 0;
  for (const { segment, index } of new Intl.Segmenter().segment(raw)) {
    const length = compact(segment).length;
    if (!length) continue;
    starts.set(offset, index);
    offset += length;
    ends.set(offset, index + segment.length);
  }
  if (offset !== text.length) return [];
  for (const match of found.sort((a, b) => a.start - b.start)) {
    const start = starts.get(match.start);
    const end = ends.get(match.end);
    if (start === undefined || end === undefined) continue;
    const prior = ranges.at(-1);
    if (prior && prior.end >= start) prior.end = Math.max(prior.end, end);
    else ranges.push({ start, end });
  }
  return ranges;
}
