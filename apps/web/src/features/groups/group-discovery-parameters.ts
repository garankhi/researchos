import type { DiscoverableResearchGroupResponseDto } from '@/lib/api/models';

/**
 * A research group as the discovery catalogue offers it.
 *
 * It is the ordinary group record plus the reason it was surfaced: how
 * many of its published research directions point at one of the reader's
 * own research interests.
 */
export type DiscoverableGroup = DiscoverableResearchGroupResponseDto;

/** The slices the groups screen offers. */
export type GroupDiscoveryScope = 'all' | 'mine';

export const groupDiscoveryScopes = [
  'all',
  'mine',
] as const satisfies readonly GroupDiscoveryScope[];

export const defaultGroupDiscoveryScope: GroupDiscoveryScope = 'all';

/**
 * Reads the scope out of a query parameter.
 *
 * An unknown value falls back to the catalogue, so a hand-edited URL
 * never lands the reader on an empty screen.
 */
export function readGroupDiscoveryScope(
  value: string | null,
): GroupDiscoveryScope {
  return (
    groupDiscoveryScopes.find((scope) => scope === value) ??
    defaultGroupDiscoveryScope
  );
}

/**
 * The search term of the groups screen.
 *
 * The term is read as it is written in the URL. Whether it is long
 * enough to match is the search field's business, not the URL's — the
 * reader needs to see the term they typed while they are still typing
 * it.
 */
export function readGroupSearchTerm(value: string | null): string {
  return value?.trim() ?? '';
}

/**
 * The shortest term the search index can match.
 *
 * The bound is the search screen's own bound — one character is a
 * trigram scan of the whole index, and the index rejects it.
 */
export const MIN_GROUP_SEARCH_LENGTH = 2;

/**
 * Whether a term is long enough to be sent to the search index.
 */
export function isSearchableGroupTerm(term: string): boolean {
  return term.trim().length >= MIN_GROUP_SEARCH_LENGTH;
}

/**
 * The path of the groups screen for one scope.
 *
 * A term the index cannot match is left out, so the URL only ever
 * carries a term the server can answer.
 */
export function groupDiscoveryHref(
  scope: GroupDiscoveryScope,
  search?: string,
) {
  const parameters = new URLSearchParams({ tab: scope });
  const term = search?.trim() ?? '';
  if (isSearchableGroupTerm(term)) {
    parameters.set('q', term);
  }
  return `/groups?${parameters.toString()}`;
}

/**
 * Whether a group is one the reader leads or belongs to.
 *
 * The catalogue marks the reader's own groups, and the "my groups" slice
 * is exactly the groups this holds for.
 */
export function isOwnGroup(
  group: Pick<DiscoverableGroup, 'leadId' | 'isCallerMember'>,
  userId: string,
): boolean {
  return group.leadId === userId || group.isCallerMember === true;
}
