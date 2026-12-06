import type { OutputLinkResponseDto } from '@/lib/api/models';

/**
 * The link type the creation flow writes.
 *
 * A Dataset, a Software or a Report names the article it belongs to, and
 * the link is stored with this type. The other link types are asserted by
 * hand, in the other direction, and are not shown on the linked works
 * tab.
 */
export const LINKED_ARTICLE_LINK_TYPE = 'LINKED_ARTICLE';

/**
 * One linked work, as the tab shows it.
 */
export type LinkedWork = {
  /** The id of the other work. */
  outputId: string;
  /** The title of the other work, when it has one. */
  title: string | null;
  /** The DOI of the other work, when it has one. */
  doi: string | null;
};

/**
 * The text of a field the API may send as a string or as null.
 *
 * The generated type of a nullable string is a record, so the value is
 * read through this helper: a title that is not a string is no title.
 */
function asText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

/**
 * The works a work is linked to, read off the API's rows.
 *
 * Only the links of the `LINKED_ARTICLE` type are kept: the tab is
 * about the works this one belongs to.
 */
export function toLinkedWorks(links: OutputLinkResponseDto[]): LinkedWork[] {
  return links
    .filter((link) => link.linkType === LINKED_ARTICLE_LINK_TYPE)
    .map((link) => ({
      outputId: link.otherOutputId,
      title: asText(link.otherTitle),
      doi: asText(link.otherDoi),
    }));
}
