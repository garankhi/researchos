import { describe, expect, it } from 'vitest';
import {
  calculate,
  sameCalculation,
  matchesResult,
  type Calculation,
  type CalculationRequest,
  type KnownNumbers,
} from './assistant-calculator.js';
import { quantities } from './assistant-numbers.js';

const known: KnownNumbers = {
  sources: new Map([
    [
      1,
      [
        'Set A has 2,400 images over 52 km², 20% for testing.',
        'Latency was 18 ms.',
      ],
    ],
    [2, ['Recall was 82%.', 'It recorded at 44,000 Hz. F1 was 0.812.']],
  ]),
  totals: [{ value: 11, scope: '{"unit":"papers"}' }],
  userText: 'My 150 corals, starting at 3h50',
  earlier: [],
};
const run = (
  expression: string,
  more: Partial<CalculationRequest> = {},
  numbers: Partial<KnownNumbers> = {},
) =>
  calculate(
    { expression, measures: 'x', refs: [1, 2], constants: [], ...more },
    { ...known, ...numbers },
  );
const done = (...args: Parameters<typeof run>) => {
  const result = run(...args);
  if ('error' in result) throw new Error(`${result.error}: ${result.note}`);
  return result;
};
const failure = (...args: Parameters<typeof run>) => {
  const result = run(...args);
  return 'error' in result ? result.error : result.text;
};

describe('arithmetic', () => {
  it.each([
    ['2400 * (1 - 0.2)', '2400 × (1 − 0.2) = 1920'],
    ['150 * (1 - 82%)', '150 × (1 − 82%) = 27'],
    ['100% - 82%', '100% − 82% = 0.18'],
    ['1 / 0.018', '1 ÷ 0.018 ≈ 55.5556'],
    ['sqrt(52)', '√(52) ≈ 7.2111'],
    ['√52', '√52 ≈ 7.2111'],
    ['-2 ^ 2 + 52', '−2 ^ 2 + 52 = 48'],
    ['2 ^ 3 ^ 2 / 52', '2 ^ 3 ^ 2 ÷ 52 ≈ 9.84615'],
    ['(18 + 52) / 2', '(18 + 52) ÷ 2 = 35'],
    ['18 − 52 × 2', '18 − 52 × 2 = -86'],
    ['2400 * 44000', '2400 × 44000 = 105600000'],
    ['0.812 - 0.82', '0.812 − 0.82 = -0.008'],
    ['03:50 + 26min', '03:50 + 26min = 04:16'],
    ['03:50 - 5h', '03:50 − 5h = 22:50'],
  ])('%s', (expression, text) => {
    const data = expression.includes('26min')
      ? {
          sources: new Map([
            [1, ['The lead time was 26 minutes.']],
            [2, []],
          ]),
        }
      : {};
    expect(failure(expression, {}, data)).toBe(text);
  });

  it.each([
    '',
    '18 +',
    '(18',
    '18)',
    '18 52',
    '2,400 * 2',
    '1.2.3',
    '18 / 0',
    '150 / (150 / 0)',
    'sqrt(0 - 52)',
    '18 ms * 2',
    '52 min',
    'process.exit(1)',
    'constructor',
    '03:50 * 2',
    '03:50 + 03:50',
    '25:10 + 1min',
    '82% - 18',
    '18 + 82%',
    '18' + ' + 18'.repeat(200),
  ])('rejects %s', (expression) => {
    expect(failure(expression)).toBe('invalid_expression');
  });

  it('stays fast on hostile input', () => {
    const start = performance.now();
    for (const text of ['(', '-', '1', '√', '9^', '1.', ' '])
      run(text.repeat(300 / text.length));
    expect(performance.now() - start).toBeLessThan(200);
  });
});

describe('the origin of every number', () => {
  it('names each one', () => {
    const { inputs, basis } = done('150 * 82% * 18 / 1000 / 2 * 11', {
      constants: [{ value: '1000', meaning: 'ms in a second' }],
    });
    expect(inputs.map(({ text, origin }) => [text, origin])).toEqual([
      ['150', 'user'],
      ['82%', 'source'],
      ['18', 'source'],
      ['1000', 'constant'],
      ['2', 'count'],
      ['11', 'total'],
    ]);
    expect(basis).toEqual([[2], [1], [1, 2]]);
  });

  it.each([
    ['52 * 200', {}, 'unknown_number'],
    // 44,000 is not 44, and 18 is not 18,000,000,000.
    ['44 * 2400', {}, 'unknown_number'],
    [
      '52 * 1000',
      { constants: [{ value: '1000', meaning: ' ' }] },
      'unknown_number',
    ],
    [
      '97 * 1',
      { constants: [{ value: '97', meaning: 'accuracy' }] },
      'unknown_number',
    ],
    ['82 - 52', { refs: [1] }, 'missing_ref'],
    ['7 + 8', { refs: [] }, 'missing_ref'],
    ['18 * 2', { refs: [3] }, 'invalid_refs'],
    ['04:10 + 18min', {}, 'unknown_number'],
  ])('refuses %s', (expression, more, error) => {
    expect(failure(expression, more)).toBe(error);
  });

  it('prefers the same digits over a change of unit', () => {
    const { inputs } = done(
      '10000 * 0.2 * 0.018',
      {},
      {
        sources: new Map([
          [1, ['The split was 70/10/20. Latency was 18 ms.']],
          [2, []],
        ]),
        userText: 'What about 10,000 frames?',
      },
    );
    expect(inputs.map(({ origin }) => origin)).toEqual([
      'user',
      'source',
      'source',
    ]);
  });

  it('accepts counts that a source may write as words', () => {
    const constants = [{ value: '100', meaning: 'percent' }];
    expect(done('2 / 4 * 100', { constants }).basis).toContainEqual([1, 2]);
  });

  it('accepts the result of an earlier calculation with its sources', () => {
    const first = done('1000 / 18', {
      constants: [{ value: '1000', meaning: 'ms in a second' }],
    });
    const second = done('55.56 * 150', { refs: [] }, { earlier: [first] });
    expect(second.inputs[0]).toMatchObject({
      origin: 'result',
      note: '1000 ÷ 18 ≈ 55.5556',
    });
    expect(second.basis).toEqual([[1]]);
  });
});

describe('a written result', () => {
  const of = (result: number, percent = false) =>
    ({ result, percent, steps: [], inputs: [] }) as unknown as Calculation;
  it.each([
    [55.5556, '55.6', true],
    [55.5556, '56', true],
    [55.5556, '55', false],
    [55.5556, '60', false],
    [7.2111, '7', true],
    [1920, '1.920', true],
    [1920, '1,900', true],
    [1920, '2,000', false],
    [27, '27.2', false],
    [0.3, '30%', true],
    [0.3, '0.3', true],
    [0.3, '3%', false],
    [0.3, '0', false],
    [1.4, '1', false],
    [-5.5, '5.5', true],
    [5.5, '5.5%', false],
    [0, '0', true],
    [7_603_200_000, '7.6', true],
    [43_200, '43.2', false],
  ])('%s as %s: %s', (result, text, same) => {
    expect(matchesResult(of(result), quantities(text)[0])).toBe(same);
  });
  it('may be a step, but not a product of constants alone', () => {
    const item = done('150 * 18 / (60 * 60)', {
      constants: [{ value: '60', meaning: 'seconds in a minute' }],
    });
    const states = (text: string) => matchesResult(item, quantities(text)[0]);
    expect(states('2,700')).toBe(true);
    expect(states('0.75')).toBe(true);
    expect(states('3600')).toBe(false);
    expect(matchesResult(done('150 * (1 - 0.82)'), quantities('18%')[0])).toBe(
      true,
    );
  });
  it('may give a duration in hours and minutes', () => {
    const item = done('16:10 - 14:55', {}, { userText: 'From 14:55 to 16:10' });
    expect(item.text).toBe('16:10 − 14:55 = 75');
    const [hours, minutes] = quantities('1 h 15 min');
    expect(matchesResult(item, hours)).toBe(true);
    expect(matchesResult(item, minutes)).toBe(true);
  });
  it('is a percentage if the source has one', () => {
    const points = done('82 - 11', { refs: [2] });
    expect(matchesResult(points, quantities('71%')[0])).toBe(true);
    const plain = done('52 - 11', { refs: [1] });
    expect(matchesResult(plain, quantities('41%')[0])).toBe(false);
  });
  it('may be in percentage points already', () => {
    expect(matchesResult(of(18, true), quantities('18%')[0])).toBe(true);
    expect(matchesResult(of(0.055, true), quantities('5.5')[0])).toBe(true);
  });
});

it.each([
  [[1], true],
  [[], true],
  // The same digits in another paper measure something else.
  [[2], false],
])('reuses a finished calculation for refs %j: %s', (refs, reused) => {
  const done = calculate(
    { expression: '9 + 60', measures: 'total', refs: [1], constants: [] },
    {
      sources: new Map([[1, ['9 of 60 sites']]]),
      totals: [],
      userText: '',
      earlier: [],
    },
  );
  if ('error' in done) throw new Error(done.error);
  expect(sameCalculation(done, { expression: '9+60', refs })).toBe(reused);
});

it.each([
  ['How long for a million images?', 'user'],
  ['How long for all images?', undefined],
])('takes a number in words only from the user: %s', (userText, origin) => {
  const done = calculate(
    {
      expression: '7 * 1000000',
      measures: 'extra time',
      refs: [1],
      constants: [{ value: '1000000', meaning: '"a million"' }],
    },
    {
      sources: new Map([[1, ['7 ms per image']]]),
      totals: [],
      userText,
      earlier: [],
    },
  );
  expect('inputs' in done ? done.inputs[1].origin : undefined).toBe(origin);
});
