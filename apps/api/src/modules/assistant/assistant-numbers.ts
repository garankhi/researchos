import { maskDois } from './assistant-requirements.js';

// Emphasis can split a number from its sign or percent symbol in Markdown.
export function plainNumbers(text: string) {
  return text
    .replace(/[０-９]/gu, (digit) =>
      String.fromCharCode(digit.charCodeAt(0) - 0xfee0),
    )
    .replace(/\\?[%％]/gu, '%')
    .replace(/([*_`]{1,3})([+−-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)\s*%?|%)\1/gu, '$2')
    .replace(/(?<![\p{L}\p{N}.,])[.,](?=\d)/gu, '0.')
    .replace(/^[ \t]*-[ \t]+(?=\d)/gmu, '')
    .replace(/([−-])[ \t]+(?=\d)/gu, '$1');
}

// 1,000 can be a thousand or a decimal, depending on the language.
function spellings(raw: string) {
  const readings = [raw.replaceAll(',', '.')];
  // 0.812 is never 812.
  if (/^-?[1-9]\d{0,2}(?:[.,]\d{3})+$/u.test(raw))
    readings.push(raw.replace(/[.,]/gu, ''));
  const grouped = /^(-?[1-9]\d{0,2}(?:([.,])\d{3})+)(?!\2)[.,](\d+)$/u.exec(
    raw,
  );
  if (grouped)
    readings.push(grouped[1].replace(/[.,]/gu, '') + '.' + grouped[3]);
  return readings;
}

// In a calculation 44,000 is never 44.000. Reading it as 44 would accept a
// result that is a thousand times too small. Only 1.000 is also a common score.
export const exactSpellings = (raw: string) =>
  spellings(
    /^(?!1[.,]000$)[1-9]\d{0,2}(?:[.,]000)+$/u.test(raw)
      ? raw.replace(/[.,]/gu, '')
      : raw,
  );

export type Quantity = { index: number; percent: boolean; readings: string[] };

// Labels such as CO2 are names. Scripts without spaces put real numbers next
// to letters. Only the presence of a number is checked here. Its unit, label, direction
// and owner depend on meaning and belong to the verifier.
export function quantities(
  text: string,
  read: (raw: string) => string[] = spellings,
): Quantity[] {
  return [
    ...maskDois(text).matchAll(
      /(?<![\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}.,^_])[+−-]?\d+(?:[.,]\d+)*(?:\s*(%))?/gu,
    ),
  ].map((match) => {
    const raw = match[0].replace('−', '-').replace(/[+%\s]/gu, '');
    return {
      index: match.index,
      percent: match[1] !== undefined,
      readings: read(raw).map((value) =>
        Number.isNaN(Number(value)) ? value : String(Number(value)),
      ),
    };
  });
}

export const sameValue = (a: Quantity, b: Quantity) =>
  a.readings.some((value) => b.readings.includes(value));

/**
 * Sources often write a small count as a word (“two nodes”). Matching words
 * would need a list per language, so the verifier decides these.
 */
export const smallCount = ({ percent, readings }: Quantity) =>
  !percent && readings.some((r) => /^\d{1,2}$/u.test(r) && Number(r) <= 12);

/**
 * The readings of a calculation input that a source value supports. The same
 * quantity may be written as 0.94 or 94%, and as 52 km² or 52,000,000 m².
 */
export function supportedReadings(input: Quantity, value: Quantity) {
  const scales = [1];
  if (value.percent && !input.percent) scales.push(0.01);
  if (input.percent && !value.percent) scales.push(100);
  if (!value.percent && !input.percent) scales.push(1e3, 1e6);
  // A literal match settles the reading, so 1,500 from 1.5 stays 1.5.
  const literal = input.readings.filter((r) => value.readings.includes(r));
  if (literal.length) return literal;
  return input.readings.filter((reading) =>
    value.readings.some((other) =>
      scales.some(
        (scale) =>
          Math.abs(Number(reading) - Number(other) * scale) <=
          Math.abs(Number(reading)) * 1e-9,
      ),
    ),
  );
}
