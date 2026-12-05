import { describe, expect, it } from 'vitest';
import {
  allowedFileVisibilities,
  isBroaderThan,
  VISIBILITY_ORDER,
} from './record-visibility';

describe('VISIBILITY_ORDER', () => {
  it('runs from the narrowest to the widest', () => {
    expect([...VISIBILITY_ORDER]).toEqual([
      'PRIVATE',
      'RESEARCH_GROUP',
      'FPTU_COMMUNITY',
    ]);
  });
});

describe('isBroaderThan', () => {
  it('says a wider tier is broader', () => {
    expect(isBroaderThan('FPTU_COMMUNITY', 'PRIVATE')).toBe(true);
    expect(isBroaderThan('RESEARCH_GROUP', 'PRIVATE')).toBe(true);
  });

  it('says an equal tier is not broader', () => {
    expect(isBroaderThan('PRIVATE', 'PRIVATE')).toBe(false);
  });

  it('says a narrower tier is not broader', () => {
    expect(isBroaderThan('PRIVATE', 'FPTU_COMMUNITY')).toBe(false);
  });
});

describe('allowedFileVisibilities', () => {
  it('offers only the private tier for a private record', () => {
    expect(allowedFileVisibilities('PRIVATE')).toEqual(['PRIVATE']);
  });

  it('offers the private and the group tier for a group record', () => {
    expect(allowedFileVisibilities('RESEARCH_GROUP')).toEqual([
      'PRIVATE',
      'RESEARCH_GROUP',
    ]);
  });

  it('offers every tier for a community record', () => {
    expect(allowedFileVisibilities('FPTU_COMMUNITY')).toEqual([
      'PRIVATE',
      'RESEARCH_GROUP',
      'FPTU_COMMUNITY',
    ]);
  });

  it('never offers a tier broader than the record', () => {
    for (const record of VISIBILITY_ORDER) {
      for (const file of allowedFileVisibilities(record)) {
        expect(isBroaderThan(file, record)).toBe(false);
      }
    }
  });
});
