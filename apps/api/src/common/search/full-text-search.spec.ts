import { describe, expect, it } from 'vitest';
import { fullTextTerm, relaxPhrases } from './full-text-search.js';
import { MAX_SEARCH_QUERY_LENGTH } from './search-index.js';

describe('fullTextTerm', () => {
  it('normalizes to NFKC like the extracted text', () => {
    expect(fullTextTerm('nghiên'.normalize('NFD'))).toBe(
      'nghiên'.normalize('NFC'),
    );
    expect(fullTextTerm('ﬁle')).toBe('file');
  });

  it('returns null when normalization pushes the term past the limit', () => {
    expect(fullTextTerm('a'.repeat(MAX_SEARCH_QUERY_LENGTH))).toHaveLength(
      MAX_SEARCH_QUERY_LENGTH,
    );
    // 70 ligatures pass the length check but expand to 210 characters.
    expect(fullTextTerm('ﬃ'.repeat(70))).toBeNull();
  });

  it('counts astral characters once, like the request validation', () => {
    const term = Array.from({ length: 70 }, () => '𠀀').join(' ');
    expect(term.length).toBeGreaterThan(MAX_SEARCH_QUERY_LENGTH);
    expect(fullTextTerm(term)).toBe(term);
  });
});

describe('relaxPhrases', () => {
  it('turns a wanted phrase into an AND of its words', () => {
    expect(relaxPhrases("'alpha' <-> 'beta' & 'gamma'")).toBe(
      "'alpha' & 'beta' & 'gamma'",
    );
    expect(relaxPhrases("'alpha' <2> 'beta'")).toBe("'alpha' & 'beta'");
  });

  it('keeps an excluded phrase as a phrase', () => {
    expect(relaxPhrases("'alpha' & !( 'beta' <-> 'gamma' )")).toBe(
      "'alpha' & !( 'beta' <-> 'gamma' )",
    );
    expect(
      relaxPhrases("( 'a' <-> 'b' ) & !( 'c' <-> 'd' ) & 'e' <-> 'f'"),
    ).toBe("( 'a' & 'b' ) & !( 'c' <-> 'd' ) & 'e' & 'f'");
  });

  it('leaves operators inside quoted lexemes alone', () => {
    expect(relaxPhrases("'x<->y' <-> '!(z' & !'w'")).toBe(
      "'x<->y' & '!(z' & !'w'",
    );
  });
});
