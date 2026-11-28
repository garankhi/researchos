import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { KNOWN_OUTPUT_TYPES } from './output-type';

/**
 * The output-type catalog must speak the platform's vocabulary.
 *
 * The API stores a work's type in `output_revisions.output_type` and
 * returns it verbatim. The frontend looks the raw value up in the
 * catalog, so the catalog's keys and the platform's values have to be the
 * same strings — when they are not, the lookup misses and the pill
 * renders the raw enum (`ARTICLE`) instead of a name.
 *
 * This was a live bug: the catalog was keyed on `PAPER` while the
 * platform had renamed the type to `ARTICLE`, and the two had drifted
 * apart unnoticed because `next-intl` in this repo is not type-checked
 * against the catalog — a missing key renders the key path at runtime
 * rather than failing the build.
 *
 * So the check has to live in a test.
 */
const MESSAGES = resolve(import.meta.dirname, '..', '..', '..', 'messages');

type Catalog = {
  outputs?: {
    types?: Record<string, string>;
  };
};

function readCatalog(locale: 'en' | 'vi'): Catalog {
  const path = resolve(MESSAGES, `${locale}.json`);
  return JSON.parse(readFileSync(path, 'utf8')) as Catalog;
}

describe('the output-type catalog', () => {
  it.each(['en', 'vi'] as const)(
    'carries a name for every type the platform knows (%s)',
    (locale) => {
      const types = readCatalog(locale).outputs?.types ?? {};

      for (const type of KNOWN_OUTPUT_TYPES) {
        expect(types[type], `${locale}.outputs.types.${type}`).toBeDefined();
      }
    },
  );

  it.each(['en', 'vi'] as const)(
    'carries no type the platform does not know (%s)',
    (locale) => {
      const types = readCatalog(locale).outputs?.types ?? {};

      for (const key of Object.keys(types)) {
        expect(
          (KNOWN_OUTPUT_TYPES as readonly string[]).includes(key),
          `${locale}.outputs.types.${key} is not a platform output type`,
        ).toBe(true);
      }
    },
  );

  it.each(['en', 'vi'] as const)(
    'has the same keys in every locale (%s)',
    (locale) => {
      const types = Object.keys(
        readCatalog(locale).outputs?.types ?? {},
      ).sort();
      const expected = [...KNOWN_OUTPUT_TYPES].sort();

      expect(types).toEqual(expected);
    },
  );

  it('does not carry the retired PAPER alias as a key of its own', () => {
    // `PAPER` is still accepted on read — a row may predate the rename.
    // It is not a type the platform writes, so the catalog has no key for
    // it; the alias is resolved in `normalizeOutputType` instead.
    expect(readCatalog('en').outputs?.types).not.toHaveProperty('PAPER');
    expect(readCatalog('vi').outputs?.types).not.toHaveProperty('PAPER');
  });
});
