// Keep the size of score differences. Normalizing by the best hit in a
// document would turn a single incidental keyword into a perfect match.
export function rankPdfWindows(
  dense: number[],
  lexical: number[],
  lexicalWeight = 0.25,
): number[] {
  return dense
    .map((score, index) => ({
      index,
      score:
        (1 - lexicalWeight) * score +
        lexicalWeight * Math.min(1, lexical[index]),
    }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        dense[b.index] - dense[a.index] ||
        a.index - b.index,
    )
    .map(({ index }) => index);
}

// Use ICU's list conventions for both UI languages. Match case exactly so
// upper-case abbreviations in research questions stay intact.
const listWords = new Set<string>();
for (const locale of Intl.ListFormat.supportedLocalesOf(['vi', 'en'])) {
  for (const type of ['conjunction', 'disjunction'] as const) {
    const list = new Intl.ListFormat(locale, { type });
    for (const part of list.formatToParts(['A', 'B'])) {
      if (part.type === 'literal') listWords.add(part.value.trim());
    }
  }
}

// Consume quoted phrases as one token so their punctuation and list words
// cannot nominate extra passages for a single title or technical term.
function listItems(text: string) {
  const tokens =
    /"[^"\r\n]*"|“[^“”\r\n]*”|«[^«»\r\n]*»|([\r\n;?!；？！、，]+|,\s+)|(?<!\S)(\p{L}+)(?=\s)/gu;
  const items: string[][] = [];
  let clauses: string[] = [];
  let start = 0;
  const append = (end: number) => {
    const part = text
      .slice(start, end)
      .trim()
      .replace(/^(?:[-*•]|\d+[.)])\s+/u, '');
    if (/\p{L}/u.test(part) && !part.endsWith(':')) clauses.push(part);
  };
  for (const token of text.matchAll(tokens)) {
    const [, punctuation, word] = token;
    if (!punctuation && !listWords.has(word)) continue;
    append(token.index);
    start = token.index + token[0].length;
    if (punctuation && clauses.length) {
      items.push(clauses);
      clauses = [];
    }
  }
  append(text.length);
  if (clauses.length) items.push(clauses);
  return items;
}

// Split only explicit lists and separate questions. Keep the current wording:
// the full query already supplies context, including any appended prior turn.
export function pdfSubqueries(question: string, capacity: number): string[] {
  const items = listItems(question.normalize('NFC'));
  const parts = items.flat();
  if (parts.length < 2) return [];
  // A conjunction in a name or a single term is weak evidence of two intents.
  if (
    parts.length === 2 &&
    items.length === 1 &&
    parts.some((s) => !/\s/u.test(s))
  )
    return [];
  const unique = new Map<string, string>();
  for (const part of parts) {
    const key = part.toLowerCase().replace(/\s+/gu, ' ');
    if (!unique.has(key)) unique.set(key, part);
    if (unique.size >= capacity) break;
  }
  return unique.size >= 2 ? [...unique.values()] : [];
}

// Each clause nominates its strongest passage. Fill duplicate nominations
// with the original ranking, leaving page/text deduplication to the caller.
export function rankPdfAspects(
  dense: number[],
  lexical: number[],
  aspects: number[][],
  capacity: number,
) {
  const original = rankPdfWindows(dense, lexical);
  if (!aspects.length || !original.length) return original;
  const picks = new Set<number>();
  if (aspects.length < capacity) picks.add(original[0]);
  for (const scores of aspects) {
    let best = original[0];
    for (const index of original) {
      if (scores[index] > scores[best]) best = index;
    }
    picks.add(best);
  }
  return [...picks, ...original.filter((index) => !picks.has(index))];
}
