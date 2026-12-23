import { describe, expect, it } from 'vitest';
import { fitWithin } from './figure-image';
import { toCardFigures } from './output-figure';

describe('figures of a work', () => {
  it('shows the thumbnail on a card and links to the full image', () => {
    const figure = {
      id: 'a',
      caption: null,
      width: 10,
      height: 10,
      imageUrl: '/outputs/1/figures/a/image',
      thumbnailUrl: '/outputs/1/figures/a/image?variant=thumbnail',
      uploadedAt: '2026-11-01T00:00:00Z',
      uploadedBy: { id: 'user', fullName: 'Mai Nguyen' },
    };
    const [card] = toCardFigures([figure]);
    expect(card.number).toBe(1);
    expect(card.src).toMatch(
      /^https?:\/\/.+\/outputs\/1\/figures\/a\/image\?variant=thumbnail$/,
    );
    expect(card.href).toMatch(/^https?:\/\/.+\/outputs\/1\/figures\/a\/image$/);
    expect(toCardFigures(undefined)).toEqual([]);
  });

  it('scales down to the longest side and never enlarges', () => {
    expect(fitWithin(8000, 2000, 4096)).toEqual({ width: 4096, height: 1024 });
    expect(fitWithin(300, 200, 480)).toEqual({ width: 300, height: 200 });
    expect(fitWithin(10000, 1, 480)).toEqual({ width: 480, height: 1 });
  });
});
