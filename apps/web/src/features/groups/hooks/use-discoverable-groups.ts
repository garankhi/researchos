'use client';

import { useGroupsControllerDiscover } from '@/lib/api';
import type { GroupDiscoveryScope } from '../group-discovery-parameters';
import type { DiscoverableGroup } from '../group-discovery-parameters';
import { isSearchableGroupTerm } from '../group-discovery-parameters';

/**
 * The discoverable research groups for one slice.
 *
 * The `all` scope is the browsable catalogue — the groups whose
 * published research directions match the reader's research interests
 * come first, followed by the rest. The `mine` scope is the groups the
 * reader leads or is an active member of.
 *
 * A search term narrows either scope to the groups the term matches,
 * ranked by text relevance.
 *
 * The hook normalises the query state so the UI branches on explicit
 * flags rather than on raw query flags.
 */
export function useDiscoverableGroups({
  scope,
  search,
  page = 1,
  limit = 20,
  enabled = true,
}: {
  /** Which slice to read. */
  scope: GroupDiscoveryScope;
  /** The term to match, or an empty string to browse. */
  search?: string;
  /** The page to read, 1-based. */
  page?: number;
  /** How many groups one page holds. */
  limit?: number;
  enabled?: boolean;
}) {
  const term = search?.trim() ?? '';
  const query = useGroupsControllerDiscover(
    {
      scope,
      page,
      limit,
      /**
       * A term the index cannot match is not sent — the index rejects
       * it, and the screen browses the catalogue instead.
       */
      ...(isSearchableGroupTerm(term) ? { q: term } : {}),
    },
    {
      query: {
        enabled,
        staleTime: 60 * 1000,
      },
    },
  );

  const groups: DiscoverableGroup[] = query.data?.items ?? [];

  return {
    groups,
    pageInfo: query.data?.meta,
    isLoading: query.isPending && query.fetchStatus !== 'idle',
    isFetching: query.isFetching,
    isFailed: query.isError,
    /**
     * A list that loaded with zero rows is a success, not an error — the
     * screen shows an empty state rather than a failure.
     */
    isEmpty: !query.isPending && !query.isError && groups.length === 0,
    error: query.error,
    refetch: query.refetch,
  };
}
