import { describe, expect, it } from 'vitest';
import {
  humanizeOutputType,
  isKnownOutputType,
  KNOWN_OUTPUT_TYPES,
  normalizeOutputType,
} from './output-type';

describe('normalizeOutputType', () => {
  it('keeps a type the platform knows', () => {
    expect(normalizeOutputType('ARTICLE')).toBe('ARTICLE');
    expect(normalizeOutputType('PREPRINT')).toBe('PREPRINT');
    expect(normalizeOutputType('BOOK_CHAPTER')).toBe('BOOK_CHAPTER');
  });

  it('maps the retired PAPER alias onto ARTICLE', () => {
    expect(normalizeOutputType('PAPER')).toBe('ARTICLE');
    expect(normalizeOutputType('paper')).toBe('ARTICLE');
    expect(normalizeOutputType('  PAPER  ')).toBe('ARTICLE');
  });

  it('trims and upper-cases a messy value', () => {
    expect(normalizeOutputType(' dataset ')).toBe('DATASET');
  });

  it('returns null for a type the platform has never heard of', () => {
    expect(normalizeOutputType('SOMETHING_ELSE')).toBeNull();
    expect(normalizeOutputType('')).toBeNull();
  });
});

describe('isKnownOutputType', () => {
  it('counts a legacy type as known', () => {
    expect(isKnownOutputType('PAPER')).toBe(true);
    expect(isKnownOutputType('ARTICLE')).toBe(true);
  });

  it('rejects an unknown type', () => {
    expect(isKnownOutputType('SOMETHING_ELSE')).toBe(false);
  });
});

describe('humanizeOutputType', () => {
  it('turns an unknown type into something readable', () => {
    expect(humanizeOutputType('CONFERENCE_PAPER')).toBe('Conference paper');
    expect(humanizeOutputType('BOOK_CHAPTER')).toBe('Book chapter');
  });
});

describe('KNOWN_OUTPUT_TYPES', () => {
  it('mirrors the platform vocabulary', () => {
    expect([...KNOWN_OUTPUT_TYPES]).toEqual([
      'ARTICLE',
      'PREPRINT',
      'REVIEW',
      'EDITORIAL',
      'BOOK_CHAPTER',
      'BOOK',
      'DATASET',
      'DISSERTATION',
      'CONFERENCE_PAPER',
      'DATA_PAPER',
      'SOFTWARE',
      'SOFTWARE_PAPER',
      'REPORT',
      'LETTER',
      'PARATEXT',
      'PEER_REVIEW',
      'REFERENCE_ENTRY',
      'CONFERENCE_ABSTRACT',
      'SUPPLEMENTARY_MATERIALS',
      'BOOK_REVIEW',
      'STANDARD',
      'STUDY_REGISTRATION',
      'ERRATUM',
      'RETRACTION',
      'OTHER',
      'POSTER',
      'PRESENTATION',
      'PATENT',
    ]);
  });

  it('carries no retired type of its own', () => {
    expect(KNOWN_OUTPUT_TYPES as readonly string[]).not.toContain('PAPER');
  });
});
