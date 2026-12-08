import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ON_PLATFORM_OUTPUT_TYPE,
  isOnPlatformOutputType,
  normalizeOnPlatformOutputType,
  ON_PLATFORM_OUTPUT_TYPES,
} from './on-platform-output-type';

describe('ON_PLATFORM_OUTPUT_TYPES', () => {
  it('lists the five kinds the design document names', () => {
    expect([...ON_PLATFORM_OUTPUT_TYPES]).toEqual([
      'ARTICLE',
      'DATASET',
      'SOFTWARE',
      'REPORT',
      'PATENT',
    ]);
  });

  it('carries no type of the wider import vocabulary', () => {
    for (const type of ON_PLATFORM_OUTPUT_TYPES) {
      expect(type).not.toBe('PREPRINT');
      expect(type).not.toBe('POSTER');
      expect(type).not.toBe('PRESENTATION');
      expect(type).not.toBe('CONFERENCE_PAPER');
      expect(type).not.toBe('OTHER');
    }
  });
});

describe('normalizeOnPlatformOutputType', () => {
  it('keeps a type the platform offers', () => {
    expect(normalizeOnPlatformOutputType('DATASET')).toBe('DATASET');
    expect(normalizeOnPlatformOutputType('SOFTWARE')).toBe('SOFTWARE');
    expect(normalizeOnPlatformOutputType('REPORT')).toBe('REPORT');
    expect(normalizeOnPlatformOutputType('PATENT')).toBe('PATENT');
  });

  it('trims and upper-cases a messy value', () => {
    expect(normalizeOnPlatformOutputType(' dataset ')).toBe('DATASET');
  });

  it('falls back to the Article for an absent value', () => {
    expect(normalizeOnPlatformOutputType(undefined)).toBe(
      DEFAULT_ON_PLATFORM_OUTPUT_TYPE,
    );
    expect(normalizeOnPlatformOutputType(null)).toBe('ARTICLE');
    expect(normalizeOnPlatformOutputType('')).toBe('ARTICLE');
  });

  it('falls back to the Article for a type outside the five', () => {
    expect(normalizeOnPlatformOutputType('PREPRINT')).toBe('ARTICLE');
    expect(normalizeOnPlatformOutputType('BOOK_CHAPTER')).toBe('ARTICLE');
    expect(normalizeOnPlatformOutputType('SOMETHING_ELSE')).toBe('ARTICLE');
  });
});

describe('isOnPlatformOutputType', () => {
  it('accepts the five kinds', () => {
    expect(isOnPlatformOutputType('ARTICLE')).toBe(true);
    expect(isOnPlatformOutputType(' patent ')).toBe(true);
  });

  it('rejects anything else, without a fallback', () => {
    expect(isOnPlatformOutputType('PREPRINT')).toBe(false);
    expect(isOnPlatformOutputType('')).toBe(false);
    expect(isOnPlatformOutputType(undefined)).toBe(false);
  });
});
