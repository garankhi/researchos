import { describe, expect, it } from 'vitest';
import {
  groupDiscoveryHref,
  isSearchableGroupTerm,
  readGroupDiscoveryScope,
  readGroupSearchTerm,
} from './group-discovery-parameters';

describe('readGroupDiscoveryScope', () => {
  it('reads the scope out of the URL', () => {
    expect(readGroupDiscoveryScope('all')).toBe('all');
    expect(readGroupDiscoveryScope('mine')).toBe('mine');
  });

  it('falls back to the catalogue for an unknown scope', () => {
    expect(readGroupDiscoveryScope('nonsense')).toBe('all');
    expect(readGroupDiscoveryScope(null)).toBe('all');
  });
});

describe('readGroupSearchTerm', () => {
  it('reads the term out of the URL', () => {
    expect(readGroupSearchTerm('machine learning')).toBe('machine learning');
    expect(readGroupSearchTerm('  ai  ')).toBe('ai');
    expect(readGroupSearchTerm(null)).toBe('');
  });
});

describe('isSearchableGroupTerm', () => {
  it('needs the two characters the search index requires', () => {
    expect(isSearchableGroupTerm('ai')).toBe(true);
    expect(isSearchableGroupTerm('a')).toBe(false);
    expect(isSearchableGroupTerm('')).toBe(false);
    expect(isSearchableGroupTerm('  ')).toBe(false);
  });
});

describe('groupDiscoveryHref', () => {
  it('carries the scope and the term', () => {
    expect(groupDiscoveryHref('mine', 'machine learning')).toBe(
      '/groups?tab=mine&q=machine+learning',
    );
  });

  it('leaves out a term the index cannot match', () => {
    expect(groupDiscoveryHref('all', 'a')).toBe('/groups?tab=all');
    expect(groupDiscoveryHref('all')).toBe('/groups?tab=all');
    expect(groupDiscoveryHref('all', '')).toBe('/groups?tab=all');
  });
});
