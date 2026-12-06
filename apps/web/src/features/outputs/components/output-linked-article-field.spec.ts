import { describe, expect, it } from 'vitest';
import type { OutputResponseDto } from '@/lib/api/models';
import { toLinkedArticleOptions } from './output-linked-article-field';

const userId = 'b1f0a5a2-4f2c-4c4f-9c4a-9d2b1f0a5a21';

function output(
  id: string,
  title: string,
  owner: string | null,
  doi: string | null,
): OutputResponseDto {
  return {
    id,
    doi,
    ownerId: owner,
    currentRevision: { title },
  } as unknown as OutputResponseDto;
}

/**
 * The picker offers the articles of the researcher, and only theirs.
 *
 * The backend refuses a link to an article the caller does not own, so
 * an article of somebody else must never be offered: a choice the
 * backend will refuse is a choice the researcher cannot keep.
 */
describe('the articles the picker offers', () => {
  it('keeps the articles the researcher owns', () => {
    const options = toLinkedArticleOptions(
      [
        output('a', 'Water quality in the Mekong Delta', userId, '10.1234/x'),
        output('b', 'Seasonal flooding records', userId, null),
      ],
      userId,
    );

    expect(options).toEqual([
      {
        id: 'a',
        title: 'Water quality in the Mekong Delta',
        doi: '10.1234/x',
      },
      { id: 'b', title: 'Seasonal flooding records', doi: null },
    ]);
  });

  it('drops an article the researcher does not own', () => {
    const options = toLinkedArticleOptions(
      [
        output('a', 'Mine', userId, null),
        output('b', 'Somebody else’s', 'other-user', null),
      ],
      userId,
    );

    expect(options.map((option) => option.id)).toEqual(['a']);
  });

  it('keeps every article when the caller is not known', () => {
    const options = toLinkedArticleOptions([
      output('a', 'Mine', userId, null),
      output('b', 'Theirs', null, null),
    ]);

    expect(options.map((option) => option.id)).toEqual(['a', 'b']);
  });

  it('reads no articles as no options', () => {
    expect(toLinkedArticleOptions([], userId)).toEqual([]);
  });
});
