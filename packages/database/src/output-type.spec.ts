import { describe, expect, it } from 'vitest';
import { isOutputType, OUTPUT_TYPES, OutputType } from './output-type.js';

/**
 * The output-type vocabulary.
 *
 * The stored column is a plain string, so this list is the only
 * definition of what the platform accepts. The values below are the
 * OpenAlex work types (the import path writes them), the manual-entry
 * kinds OpenAlex does not model, and the `OTHER` fallback.
 */
describe('the output type vocabulary', () => {
  it('carries every OpenAlex work type', () => {
    expect(Object.values(OutputType)).toEqual(
      expect.arrayContaining([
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
      ]),
    );
  });

  it('carries the manual-entry kinds OpenAlex does not model', () => {
    expect(Object.values(OutputType)).toEqual(
      expect.arrayContaining(['POSTER', 'PRESENTATION', 'PATENT']),
    );
  });

  it('has no duplicate values', () => {
    expect(new Set(OUTPUT_TYPES).size).toBe(OUTPUT_TYPES.length);
  });

  it('recognises its own values and nothing else', () => {
    for (const type of OUTPUT_TYPES) {
      expect(isOutputType(type)).toBe(true);
    }

    expect(isOutputType('PAPER')).toBe(false);
    expect(isOutputType('article')).toBe(false);
    expect(isOutputType('')).toBe(false);
    expect(isOutputType(null)).toBe(false);
  });
});
