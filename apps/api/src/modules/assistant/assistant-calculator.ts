import {
  exactSpellings,
  plainNumbers,
  quantities,
  sameValue,
  smallCount,
  supportedReadings,
  type Quantity,
} from './assistant-numbers.js';

const maxChars = 300;
const minute = 60;
const day = 24 * minute;

// `clocks` counts times of day, so that 03:50 + 26min is a time again and
// 04:16 − 03:50 is a number of minutes.
type Value = {
  number: number;
  clocks: number;
  // A number with a percent sign, or a sum of those.
  percent?: boolean;
  // Depends on a number from a source or the user, not only on constants.
  traced?: boolean;
};
type Token =
  { op: string } | { literal: string; value: Value; quantity?: Quantity };

export type CalculationInput = {
  text: string;
  value: Quantity;
  origin: 'source' | 'user' | 'total' | 'result' | 'count' | 'constant';
  note?: string;
};

/** One calculation done by the app. Every input has a known origin. */
export type Calculation = {
  text: string;
  measures: string;
  result: number;
  // Values on the way to the result, such as 180 s before 3 minutes.
  steps: number[];
  clock?: string;
  // The result may already be in percentage points.
  percent: boolean;
  inputs: CalculationInput[];
  // A statement has to cite at least one source of each group.
  basis: number[][];
  // The messages that a number of the user comes from.
  userText?: string;
};

export type CalculationRequest = {
  expression: string;
  measures: string;
  refs: number[];
  constants: { value: string; meaning: string }[];
};

export type KnownNumbers = {
  // Text of each source by its reference.
  sources: ReadonlyMap<number, readonly string[]>;
  // Catalogue counts, each with what it counts.
  totals: readonly { value: number; scope: string }[];
  userText: string;
  earlier: readonly Calculation[];
};

export type CalculationError = { error: string; note: string };

const token =
  /\s*(?:(\d{1,2}):([0-5]\d)(?![\d:])|(\d+(?:\.\d+)?)(?:\s*(%|min\b|h\b))?|(sqrt|√)|([-+*/^()×÷−–]))/uy;

function tokenize(expression: string): Token[] | undefined {
  const tokens: Token[] = [];
  const text = expression.trimEnd();
  token.lastIndex = 0;
  while (token.lastIndex < text.length) {
    const match = token.exec(text);
    if (!match) return;
    const [, hours, minutes, digits, suffix, root, op] = match;
    if (hours !== undefined) {
      if (Number(hours) > 23) return;
      const value = Number(hours) * minute + Number(minutes);
      tokens.push({
        literal: match[0].trim(),
        value: { number: value, clocks: 1 },
      });
    } else if (digits !== undefined) {
      const number = Number(digits);
      const scale = { '%': 0.01, h: minute }[suffix ?? ''] ?? 1;
      tokens.push({
        literal: match[0].trim(),
        value: { number: number * scale, clocks: 0, percent: suffix === '%' },
        quantity: {
          index: 0,
          percent: suffix === '%',
          readings: [String(number)],
        },
      });
    } else
      tokens.push({
        op: root
          ? '√'
          : op.replace(/[−–]/u, '-').replace('×', '*').replace('÷', '/'),
      });
  }
  return tokens;
}

// The usual precedence. Undefined for a malformed expression. `steps` receives
// each intermediate value.
function evaluate(
  tokens: readonly Token[],
  steps: Value[] = [],
): Value | undefined {
  let at = 0;
  const bad: Value = { number: NaN, clocks: 0 };
  const op = (ops: string) => {
    const next = tokens[at];
    if (!next || !('op' in next) || !ops.includes(next.op)) return;
    at++;
    return next.op;
  };
  const step = (value: Value) => {
    steps.push(value);
    return value;
  };
  const plain = (a: Value, b: Value, number: number): Value =>
    a.clocks || b.clocks || !Number.isFinite(number)
      ? bad
      : step({ number, clocks: 0, traced: a.traced || b.traced });
  // 13.4% − 2 mixes a share with a number. 1 − 13.4% is the rest of a whole.
  const mixed = (a: Value, b: Value) =>
    !!a.percent !== !!b.percent && Math.abs((a.percent ? b : a).number) > 1;
  const atom = (): Value => {
    if (op('√')) {
      const value = atom();
      return plain(value, value, Math.sqrt(value.number));
    }
    if (op('(')) {
      const value = sum();
      return op(')') ? value : bad;
    }
    const next = tokens[at++];
    return next && 'literal' in next ? next.value : bad;
  };
  const factor = (): Value => {
    if (op('-')) {
      const value = factor();
      return { ...value, number: -value.number, clocks: -value.clocks };
    }
    if (op('+')) return factor();
    const base = atom();
    if (!op('^')) return base;
    const exponent = factor();
    return plain(base, exponent, base.number ** exponent.number);
  };
  const product = (): Value => {
    let value = factor();
    for (let next = op('*/'); next; next = op('*/')) {
      const other = factor();
      value = plain(
        value,
        other,
        next === '*'
          ? value.number * other.number
          : value.number / other.number,
      );
    }
    return value;
  };
  const sum = (): Value => {
    let value = product();
    for (let next = op('+-'); next; next = op('+-')) {
      const other = product();
      const sign = next === '+' ? 1 : -1;
      if (mixed(value, other)) return bad;
      value = step({
        number: value.number + sign * other.number,
        clocks: value.clocks + sign * other.clocks,
        percent: value.percent && other.percent,
        traced: value.traced || other.traced,
      });
    }
    return value;
  };
  const value = sum();
  return at === tokens.length && Number.isFinite(value.number)
    ? value
    : undefined;
}

const clockText = (value: number) => {
  const minutes = ((Math.round(value) % day) + day) % day;
  return [Math.floor(minutes / minute), minutes % minute]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
};

// A value may use another unit in the calculation, such as 0.018 s for 18 ms or
// 0.2 for the 20 in “split 70/10/20”. A whole number never becomes a thousand
// times smaller, because 44,000 is not 44.
const rescaled = (input: Quantity, value: Quantity) => {
  if (supportedReadings(input, value).length) return true;
  const number = Number(input.readings[0]);
  return (
    number < 1 &&
    !input.percent &&
    !value.percent &&
    value.readings.some((reading) =>
      [100, 1e3, 1e6].some(
        (scale) => Math.abs(number * scale - Number(reading)) <= number * 1e-9,
      ),
    )
  );
};

const common = (value: Quantity) =>
  smallCount(value) || value.readings[0] === '100';

const known = (text: string) => quantities(plainNumbers(text), exactSpellings);

/**
 * Computes one expression. The model only supplies the expression. Each number
 * in it needs an origin, and the origin is shown to the verifier, which decides
 * whether the calculation suits the question.
 */
export function calculate(
  { expression, measures, refs, constants }: CalculationRequest,
  { sources, totals, userText, earlier }: KnownNumbers,
): Calculation | CalculationError {
  const tokens =
    expression.length <= maxChars ? tokenize(expression) : undefined;
  const value = tokens && evaluate(tokens);
  if (!tokens || !value || ![0, 1].includes(value.clocks))
    return {
      error: 'invalid_expression',
      note: 'Use digits with a decimal point and no thousands separator, + - * / ^ ( ), sqrt(), % directly after a number, and times such as 03:50 + 26min. Do not add a percentage to a plain number: write 13.4 - 2 or 13.4% - 2%. Leave out all other units and words.',
    };
  const hasClock = tokens.some(
    (item) => 'literal' in item && item.value.clocks > 0,
  );
  if (
    !hasClock &&
    tokens.some((t) => 'literal' in t && /[a-z]/u.test(t.literal))
  )
    return {
      error: 'invalid_expression',
      note: 'Use min and h only together with a time of day. Convert other units with a factor, for example 120 * 60.',
    };
  if (refs.some((ref) => !sources.has(ref)))
    return { error: 'invalid_refs', note: 'Use the global refs of this turn.' };
  const inputs: CalculationInput[] = [];
  const basis: number[][] = [];
  const asked = known(userText);
  let traced = false;
  // 13.4 − 2 is a percentage if the source has 13.4%.
  let percent = false;
  const trace = (item: { value: Value }) => {
    item.value = { ...item.value, traced: true };
    traced = true;
  };
  for (const item of tokens) {
    if (!('literal' in item)) continue;
    const { literal: text, quantity } = item;
    if (!quantity) {
      // A time of day has to occur literally.
      const same = (source: string) => clocksIn(source).includes(clockOf(text));
      const cited = refs.filter((ref) => sources.get(ref)!.some(same));
      const empty = { index: 0, percent: false, readings: [] };
      if (cited.length) basis.push(cited);
      const origin = cited.length
        ? 'source'
        : same(userText)
          ? 'user'
          : undefined;
      if (!origin) return unknown(text);
      inputs.push({ text, value: empty, origin });
      trace(item);
      continue;
    }
    // The same digits say more about the origin than a change of unit.
    const literal = [
      ...refs.flatMap((ref) => sources.get(ref)!),
      userText,
    ].some((source) =>
      known(source).some((other) => sameValue(quantity, other)),
    );
    const supports = literal ? sameValue : rescaled;
    const from = (source: string) =>
      known(source).some((other) => supports(quantity, other));
    const add = (origin: CalculationInput['origin'], note?: string) =>
      inputs.push({ text, value: quantity, origin, ...(note && { note }) });
    const cited = refs.filter((ref) => sources.get(ref)!.some(from));
    percent ||=
      quantity.percent ||
      quantity.readings[0] === '100' ||
      [...cited.flatMap((ref) => sources.get(ref)!), userText].some((source) =>
        known(source).some(
          (other) => other.percent && sameValue(other, quantity),
        ),
      );
    const counted = totals.flatMap(({ value, scope }) =>
      sameValue(quantity, known(String(value))[0]) ? scope : [],
    );
    const before = earlier.find((other) => matchesResult(other, quantity));
    const constant = constants.find(
      (other) => Number(other.value) === Number(quantity.readings[0]),
    );
    const quoted = /^\s*["“”](.+)["“”]\s*$/u.exec(constant?.meaning ?? '')?.[1];
    if (cited.length) {
      basis.push(cited);
      add('source');
    } else if (asked.some((other) => supports(quantity, other))) add('user');
    else if (before) {
      basis.push(...before.basis);
      add('result', before.text);
    } else if (counted.length)
      add('total', [...new Set(counted)].slice(0, 3).join(' or '));
    else if (quoted !== undefined) {
      // The words of the user stand for this number. The verifier sees both.
      if (!plainWords(userText).includes(plainWords(quoted)))
        return unknown(text);
      add('user');
    } else if (constant?.meaning.trim())
      add('constant', constant.meaning.trim().slice(0, 200));
    else if (common(quantity)) {
      // Sources often write these as words. The verifier has to find them.
      if (refs.length) basis.push([...refs]);
      add('count');
    } else {
      const elsewhere = [...sources].flatMap(([ref, fields]) =>
        fields.some(from) ? [ref] : [],
      );
      return elsewhere.length
        ? {
            error: 'missing_ref',
            note: `${text} is in source ${elsewhere.join(', ')}. Add that ref if it is the value you mean.`,
          }
        : unknown(text);
    }
    if (!['count', 'constant'].includes(inputs.at(-1)!.origin)) trace(item);
  }
  // A constant alone proves nothing. Small counts may be words in a source.
  const assumed = inputs.find(
    ({ origin, value: input }) => origin === 'constant' && !common(input),
  );
  if (!traced && assumed) return unknown(assumed.text);
  if (!traced && !refs.length)
    return {
      error: 'missing_ref',
      note: 'None of these numbers comes from a source or the user. Give the refs that they come from.',
    };
  const { number, clocks } = value;
  const values: Value[] = [];
  evaluate(tokens, values);
  const steps = values
    .slice(0, -1)
    .flatMap((step) => (step.traced && !step.clocks ? step.number : []));
  const clock = clocks ? clockText(number) : undefined;
  // 75 minutes between two times may be written as 1 h 15 min.
  if (hasClock && !clock && Math.abs(number) >= minute)
    steps.push(Math.trunc(number / minute), number % minute);
  const rounded = Number(number.toPrecision(6));
  const whole = Math.round(number);
  const near = (other: number) =>
    Math.abs(number - other) <= 1e-9 * Math.max(1, Math.abs(number));
  const shown = clock ?? String(near(whole) ? whole : rounded);
  const sign = clock || near(whole) || near(rounded) ? '=' : '≈';
  const pretty = expression
    .trim()
    .replaceAll('*', '×')
    .replaceAll('/', '÷')
    .replace(/[-–]/gu, '−')
    .replace(/sqrt/gu, '√');
  return {
    text: `${pretty} ${sign} ${shown}`,
    measures: measures.trim().slice(0, 200),
    result: number,
    steps: clock ? [] : steps,
    ...(clock && { clock }),
    percent,
    inputs,
    basis,
    ...(inputs.some(({ origin }) => origin === 'user') && { userText }),
  };
}

const plainWords = (text: string) =>
  ` ${text
    .normalize('NFC')
    .toLowerCase()
    .match(/[\p{L}\p{M}\p{N}]+/gu)
    ?.join(' ')} `;

const bare = (expression: string) =>
  expression
    .replace(/\s+/gu, '')
    .replaceAll('×', '*')
    .replaceAll('÷', '/')
    .replaceAll('√', 'sqrt')
    .replace(/[−–]/gu, '-');

/** True if this was already calculated from the same sources. */
export const sameCalculation = (
  { text, basis }: Calculation,
  { expression, refs }: Pick<CalculationRequest, 'expression' | 'refs'>,
) =>
  bare(text.split(/[=≈]/u)[0]) === bare(expression) &&
  (!refs.length || basis.every((some) => some.some((r) => refs.includes(r))));

const timeUnits = [
  ['h|hrs?|hours?|heures?|giờ|tiếng', 3600],
  ['min|mins|minutes?|phút', 60],
  ['s|secs?|seconds?|secondes?|giây', 1],
].map(([names, seconds]) => ({
  pattern: new RegExp(
    String.raw`^[+−-]?\d[\d.,]*\s*(?:${names})(?![\p{L}\p{N}])`,
    'iu',
  ),
  seconds: Number(seconds),
}));

/**
 * The numbers that together give the result in larger units: 7,000 s is
 * “1 h 57 min” or “1 h 56 min 40 s”, and 95 s is “1 min 35 s”. A result can be
 * in seconds, minutes, hours or milliseconds. The verifier reads which.
 */
export function splitResults(
  calculations: readonly Calculation[],
  text: string,
  values: readonly Quantity[],
): Set<Quantity> {
  const parts = values.map((value) => ({
    value,
    amount: Number(value.readings[0]),
    unit: timeUnits.find(({ pattern }) => pattern.test(text.slice(value.index)))
      ?.seconds,
  }));
  const found = new Set<Quantity>();
  for (let from = 0; from < parts.length; from++) {
    const run = [parts[from]];
    // Each next part counts the rest in the next smaller unit.
    for (const part of parts.slice(from + 1)) {
      const last = run.at(-1)!;
      if (!last.unit || part.unit !== last.unit / 60 || part.amount >= 60)
        break;
      run.push(part);
    }
    if (run.length < 2) continue;
    const total = run.reduce((sum, p) => sum + p.amount * p.unit!, 0);
    const near = run.at(-1)!.unit! / 2;
    const matches = calculations.some(
      ({ result, steps, clock }) =>
        !clock &&
        [result, ...steps].some((value) =>
          [0.001, 1, 60, 3600].some(
            (factor) => Math.abs(Math.abs(value) * factor - total) <= near,
          ),
        ),
    );
    if (matches) run.forEach(({ value }) => found.add(value));
    from += run.length - 1;
  }
  return found;
}

const unknown = (text: string): CalculationError => ({
  error: 'unknown_number',
  note: `${text} is not in the given sources, the catalogue totals or the messages of the user. Read the source first. If the user wrote it in words, put it in constants with exactly these words in quotation marks as the meaning, such as "a million". Otherwise put only a unit conversion or a definition in constants, never a measurement or an assumed value.`,
});

// “3h50” is common in Vietnamese and French.
const clockPattern = /(?<![\d:.,])(?:[01]?\d|2[0-3])[:h][0-5]\d(?![\d:])/giu;
// 4:16 and 16:16 look alike in a twelve-hour format. The verifier reads the rest.
const clockOf = (text: string) => {
  const [hours, minutes] = text.split(/[:h]/iu).map(Number);
  return (hours % 12) * minute + minutes;
};
const clocksIn = (text: string) =>
  [...text.matchAll(clockPattern)].map(([clock]) => clockOf(clock));

/** The times of day in a text that a calculation used or produced. */
export function maskClocks(text: string, calculations: readonly Calculation[]) {
  const times = new Set(
    calculations.flatMap(({ clock, inputs }) =>
      [clock, ...inputs.map((input) => input.text)].flatMap((value) =>
        value?.includes(':') ? [clockOf(value)] : [],
      ),
    ),
  );
  return text.replace(clockPattern, (match) =>
    times.has(clockOf(match)) ? ' '.repeat(match.length) : match,
  );
}

export const showsClock = (text: string, { clock }: Calculation) =>
  clock !== undefined && clocksIn(text).includes(clockOf(clock));

/**
 * True if a written number is the result or a step to it, possibly rounded. 0.3 may be written
 * as 30%, and a difference of −5.5 as “5.5 lower”.
 */
export function matchesResult(
  { result, steps, percent, clock }: Calculation,
  value: Quantity,
) {
  if (clock) return false;
  // Whether 5.5 is a share, points or a relative change is up to the verifier.
  const results = [result, ...steps];
  const targets = value.percent && !percent ? [] : [...results];
  if (value.percent || percent) targets.push(...results.map((n) => n * 100));
  // “7.6 billion”
  if (!value.percent)
    targets.push(
      ...results.flatMap((n) =>
        [1e6, 1e9].flatMap((scale) => (Math.abs(n) >= scale ? n / scale : [])),
      ),
    );
  return value.readings.some((reading) => {
    const written = Math.abs(Number(reading));
    // The last digit that counts: 0.1 in 55.6, and 100 in 1900.
    const decimals = reading.split('.')[1]?.length;
    const zeros = decimals ? 0 : (/[1-9](0+)$/u.exec(reading)?.[1].length ?? 0);
    const half = 10 ** (decimals ? -decimals : zeros) / 2;
    return targets.some((target) => {
      const size = Math.abs(target);
      return (
        Math.abs(written - size) <= Math.min(half, size * 0.03) + size * 1e-9
      );
    });
  });
}
