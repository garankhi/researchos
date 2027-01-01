import { describe, expect, it } from 'vitest';
import { estimateCostUsd } from './assistant-cost.js';

describe('estimateCostUsd', () => {
  const rates =
    '{"a/b":{"input":0.1,"output":0.5},"free":{"input":0,"output":0}}';
  it('prices each token direction per million without rounding small costs to zero', () => {
    expect(estimateCostUsd('a/b', 20, 5, rates)).toBe(0.0000045);
    expect(estimateCostUsd('free', 1, 2, rates)).toBe(0);
  });

  it('requires an explicit exact match and valid token counts', () => {
    expect(estimateCostUsd('b', 1, 2, rates)).toBeUndefined();
    expect(estimateCostUsd('constructor', 1, 2, rates)).toBeUndefined();
    expect(estimateCostUsd('a/b', -1, 2, rates)).toBeUndefined();
    expect(estimateCostUsd('a/b', 1, 0.5, rates)).toBeUndefined();
  });

  it.each([
    undefined,
    'invalid',
    'null',
    '[]',
    '{"m":{"input":1}}',
    '{"m":{"input":"0","output":1}}',
    '{"m":{"input":1,"output":-1}}',
    '{"m":{"input":1e999,"output":1}}',
    '{"m":{"input":1e308,"output":1}}',
  ])('omits the estimate for invalid or missing rates (%s)', (raw) => {
    expect(estimateCostUsd('m', 10, 20, raw)).toBeUndefined();
  });
});
