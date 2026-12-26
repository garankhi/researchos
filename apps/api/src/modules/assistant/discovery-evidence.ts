import { exactKeys } from './analytics-plan.js';
import { limits } from './assistant-limits.js';
import { GatewayFailure } from './assistant-provider.js';
import { object } from './discovery-schema.js';

const ordinal = { type: 'integer', minimum: 1 };
export const rankSchema = object({
  matches: {
    type: 'array',
    items: object({ ref: ordinal, criterion: ordinal, evidence: ordinal }),
  },
});

type Input = { ref: number; title: string; excerpt: string; year?: number };
export type Match = { ref: number; criterion: string; quote: string };

// Keep every selectable span verbatim, including Vietnamese combining marks.
// Balance long fields at word boundaries and never join across a redaction.
function spans(text: string, max: number, min: number) {
  const parts: string[] = [];
  for (const segment of text.split('[redacted]')) {
    let rest = segment.trim();
    while (rest) {
      let end = Math.min(rest.length, max);
      if (rest.length > max) {
        const target = Math.ceil(rest.length / Math.ceil(rest.length / max));
        const split = rest.slice(target, max).search(/\s/u);
        if (split >= 0) end = target + split;
        if (/[\uD800-\uDBFF]/u.test(rest[end - 1])) end--;
      }
      const part = rest.slice(0, end).trim();
      if (
        (part.length >= min || part === text.trim()) &&
        /[\p{L}\p{N}]/u.test(part)
      )
        parts.push(part);
      rest = rest.slice(end).trimStart();
    }
  }
  return parts;
}

const numberSpans = (values: string[]) =>
  values.map((text, i) => ({ id: i + 1, text }));

// The model chooses positions. It cannot translate an English title into a
// Vietnamese "quote", alter a number, or cite another paper's excerpt.
export function rankingInput(question: string, inputs: Input[]) {
  return {
    criteria: numberSpans(spans(question, 120, 1)),
    papers: inputs.map(({ ref, title, excerpt, year }) => ({
      ref,
      year,
      evidence: numberSpans(
        [title, excerpt].flatMap((field) =>
          spans(field, 180, limits.minQuoteChars),
        ),
      ),
    })),
  };
}

const words = (text: string) =>
  ` ${text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `;

// Papers whose full title is part of the question. A title of one word may be
// a common word, so it has to be written the same way.
export function titlesIn(
  question: string,
  { criteria, papers }: ReturnType<typeof rankingInput>,
  titles: readonly string[],
): Match[] {
  const asked = words(question);
  return papers.flatMap(({ ref, evidence }, i) => {
    const name = words(titles[i]);
    // A long title spans several quotes. The first one is enough.
    const quote = evidence[0]?.text;
    const single = !name.trim().includes(' ');
    if (
      !quote ||
      name.trim().length < 5 ||
      !asked.includes(name) ||
      (single && !question.includes(titles[i].trim()))
    )
      return [];
    const criterion =
      criteria.find(({ text }) => words(text).includes(name)) ?? criteria[0];
    return [{ ref, criterion: criterion.text, quote }];
  });
}

export function checkMatches(
  raw: unknown,
  input: ReturnType<typeof rankingInput>,
) {
  if (
    !exactKeys(raw, ['matches']) ||
    !Array.isArray(raw.matches) ||
    raw.matches.length > limits.listRows
  )
    throw new GatewayFailure('invalid');
  const accepted = new Map<number, Match>();
  for (const m of raw.matches) {
    if (!exactKeys(m, ['ref', 'criterion', 'evidence'])) continue;
    const { ref, criterion, evidence } = m;
    if (
      typeof ref !== 'number' ||
      typeof criterion !== 'number' ||
      typeof evidence !== 'number' ||
      ![ref, criterion, evidence].every(Number.isSafeInteger) ||
      accepted.has(ref)
    )
      continue;
    const paper = input.papers[ref - 1];
    const source = paper?.evidence[evidence - 1];
    const goal = input.criteria[criterion - 1];
    if (paper?.ref !== ref || !source || !goal) continue;
    accepted.set(ref, { ref, criterion: goal.text, quote: source.text });
  }
  return [...accepted.values()];
}
