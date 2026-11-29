import { describe, expect, it } from 'vitest';
import {
  AcademicDegree,
  AcademicRank,
  formatDisplayName,
  stripAcademicPrefixes,
  stripDiacritics,
} from './index.js';

describe('formatDisplayName', () => {
  it('writes the Vietnamese honorifics before the name', () => {
    expect(
      formatDisplayName(
        'Nguyễn Văn A',
        AcademicRank.ASSOC_PROF,
        AcademicDegree.PHD,
        'vi',
      ),
    ).toBe('PGS.TS. Nguyễn Văn A');
  });

  it('writes only the degree when the researcher holds no rank', () => {
    expect(
      formatDisplayName(
        'Nguyễn Văn A',
        AcademicRank.NONE,
        AcademicDegree.PHD,
        'vi',
      ),
    ).toBe('TS. Nguyễn Văn A');
  });

  it('writes only the rank when the researcher holds no degree', () => {
    expect(
      formatDisplayName(
        'Nguyễn Văn A',
        AcademicRank.ASSOC_PROF,
        null,
        'vi',
      ),
    ).toBe('PGS. Nguyễn Văn A');
  });

  it('writes the plain name when the researcher holds neither', () => {
    expect(
      formatDisplayName('Nguyễn Văn A', AcademicRank.NONE, null, 'vi'),
    ).toBe('Nguyễn Văn A');
  });

  it('writes the plain name when the degree is NONE', () => {
    expect(
      formatDisplayName(
        'Nguyễn Văn A',
        AcademicRank.ASSOC_PROF,
        AcademicDegree.NONE,
        'vi',
      ),
    ).toBe('PGS. Nguyễn Văn A');
  });

  it('writes the English rank first and the degree last', () => {
    expect(
      formatDisplayName(
        'Nguyễn Văn A',
        AcademicRank.ASSOC_PROF,
        AcademicDegree.PHD,
        'en',
      ),
    ).toBe('Assoc. Prof. Nguyen Van A, PhD');
  });

  it('writes the English degree after the name without a rank', () => {
    expect(
      formatDisplayName(
        'Nguyễn Văn A',
        AcademicRank.NONE,
        AcademicDegree.MASTER,
        'en',
      ),
    ).toBe('Nguyen Van A, MSc');
  });

  it('keeps the diacritics in the Vietnamese name', () => {
    expect(
      formatDisplayName(
        'Nguyễn Văn A',
        AcademicRank.NONE,
        AcademicDegree.PHD,
        'vi',
      ),
    ).toContain('Nguyễn');
  });

  it('resolves an unknown locale to Vietnamese', () => {
    expect(
      formatDisplayName(
        'Nguyễn Văn A',
        AcademicRank.ASSOC_PROF,
        AcademicDegree.PHD,
        'fr',
      ),
    ).toBe('PGS.TS. Nguyễn Văn A');
  });

  it('treats an unknown rank or degree as absent', () => {
    expect(
      formatDisplayName(
        'Nguyễn Văn A',
        'SOMEONE_ELSE' as AcademicRank,
        'ANOTHER' as AcademicDegree,
        'en',
      ),
    ).toBe('Nguyen Van A');
  });

  it('strips an honorific the stored name already carries', () => {
    expect(
      formatDisplayName(
        'PGS. TS. Nguyễn Văn A',
        AcademicRank.ASSOC_PROF,
        AcademicDegree.PHD,
        'vi',
      ),
    ).toBe('PGS.TS. Nguyễn Văn A');
  });

  it('returns an empty string for a missing name', () => {
    expect(
      formatDisplayName(
        null,
        AcademicRank.ASSOC_PROF,
        AcademicDegree.PHD,
        'vi',
      ),
    ).toBe('');
  });
});

describe('stripAcademicPrefixes', () => {
  it('removes several honorifics in a row', () => {
    expect(stripAcademicPrefixes('PGS. TS. Nguyễn Văn A')).toBe('Nguyễn Văn A');
  });

  it('removes an English title', () => {
    expect(stripAcademicPrefixes('Dr. Jane Doe')).toBe('Jane Doe');
  });

  it('leaves a name that only looks like an honorific alone', () => {
    expect(stripAcademicPrefixes('Trần Thị B')).toBe('Trần Thị B');
  });

  it('does not remove a word in the middle of a name', () => {
    expect(stripAcademicPrefixes('Nguyễn GS Văn A')).toBe('Nguyễn GS Văn A');
  });
});

describe('stripDiacritics', () => {
  it('removes the Vietnamese diacritics', () => {
    expect(stripDiacritics('Nguyễn Văn A')).toBe('Nguyen Van A');
  });

  it('leaves an unaccented name alone', () => {
    expect(stripDiacritics('Jane Doe')).toBe('Jane Doe');
  });
});
