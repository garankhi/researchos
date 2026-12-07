import { describe, expect, it } from 'vitest';
import type { RecordResponseDto } from '@/lib/api/models';
import { toSourceRecordOptions } from './output-source-records-field';

function record(id: string, title: string): RecordResponseDto {
  return {
    id,
    title,
    recordStatus: 'VALIDATED',
  } as unknown as RecordResponseDto;
}

/**
 * The picker offers the findings the caller may read.
 *
 * The backend refuses a link to a finding the caller may not read, so a
 * finding of somebody else must never be offered: a choice the backend
 * will refuse is a choice the researcher cannot keep.
 */
describe('the findings the picker offers', () => {
  it('keeps every finding the caller may read', () => {
    const options = toSourceRecordOptions([
      record('a', 'Salinity rises fastest in the dry season'),
      record('b', 'Seasonal flooding records'),
    ]);

    expect(options).toEqual([
      {
        id: 'a',
        title: 'Salinity rises fastest in the dry season',
        status: 'VALIDATED',
      },
      {
        id: 'b',
        title: 'Seasonal flooding records',
        status: 'VALIDATED',
      },
    ]);
  });

  it('reads no findings as no options', () => {
    expect(toSourceRecordOptions([])).toEqual([]);
  });

  it('names a finding without a title as an empty one', () => {
    const options = toSourceRecordOptions([
      { id: 'a', title: null } as unknown as RecordResponseDto,
    ]);

    expect(options[0].id).toBe('a');
    expect(options[0].title).toBe('');
  });
});
