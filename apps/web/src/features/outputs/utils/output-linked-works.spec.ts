import { describe, expect, it } from 'vitest';
import type { OutputLinkResponseDto } from '@/lib/api/models';
import { toLinkedWorks } from './output-linked-works';

/**
 * The linked works tab reads the relations of a work.
 *
 * Only the relations of the `LINKED_ARTICLE` type belong on the tab:
 * the other link types are asserted by hand, in the other direction, and
 * are not about the work this one belongs to.
 */
describe('the linked works of a work', () => {
  it('keeps the links of the linked-article type', () => {
    const links = [
      {
        id: 'link-1',
        otherOutputId: 'output-1',
        linkType: 'LINKED_ARTICLE',
        direction: 'SOURCE',
        otherTitle: 'Water quality in the Mekong Delta',
        otherDoi: '10.1234/mekong',
        createdBy: null,
        note: null,
        createdAt: '2026-12-01T00:00:00Z',
      },
    ] as unknown as OutputLinkResponseDto[];

    expect(toLinkedWorks(links)).toEqual([
      {
        linkId: 'link-1',
        outputId: 'output-1',
        title: 'Water quality in the Mekong Delta',
        doi: '10.1234/mekong',
        direction: 'SOURCE',
      },
    ]);
  });

  it('drops the links of the other types', () => {
    const links = [
      {
        id: 'link-1',
        otherOutputId: 'output-1',
        linkType: 'PREPRINT_OF',
        direction: 'SOURCE',
        otherTitle: 'A preprint',
        otherDoi: null,
        createdBy: null,
        note: null,
        createdAt: '2026-12-01T00:00:00Z',
      },
    ] as unknown as OutputLinkResponseDto[];

    expect(toLinkedWorks(links)).toEqual([]);
  });

  it('reads a missing title and DOI as no title and no DOI', () => {
    const links = [
      {
        id: 'link-1',
        otherOutputId: 'output-1',
        linkType: 'LINKED_ARTICLE',
        direction: 'SOURCE',
        otherTitle: null,
        otherDoi: null,
        createdBy: null,
        note: null,
        createdAt: '2026-12-01T00:00:00Z',
      },
    ] as unknown as OutputLinkResponseDto[];

    expect(toLinkedWorks(links)).toEqual([
      {
        linkId: 'link-1',
        outputId: 'output-1',
        title: null,
        doi: null,
        direction: 'SOURCE',
      },
    ]);
  });

  it('reads no links as no linked works', () => {
    expect(toLinkedWorks([])).toEqual([]);
  });
});
