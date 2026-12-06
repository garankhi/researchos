'use client';

import { useMemo } from 'react';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import {
  groupMembersControllerFindCandidates,
  projectMembersControllerFindCandidates,
} from '@/lib/api';
import { resolveApiUrl } from '@/lib/api-url';
import { useDebouncedValue } from '@/features/taxonomy';

/**
 * How many people one page holds.
 *
 * The candidate list is a search over every researcher on the platform,
 * so it is paged rather than returned whole, and a page is small enough
 * to arrive in one request.
 */
const PAGE_SIZE = 20;

/**
 * A researcher who may be added to a group or a project.
 */
export interface PeopleCandidate {
  /** The ResearchOS account of the researcher. */
  id: string;
  /** The name the platform knows the researcher by. */
  fullName: string;
  /** The URL of the researcher's avatar, when they have one. */
  avatarUrl: string | null;
}

/**
 * The people who may be added to a container, loaded a page at a time.
 *
 * The people come from the search index — the same people the discovery
 * tab finds by name — so the picker and the platform agree on who a
 * researcher is. The current members of the container and the caller
 * are left out by the API.
 *
 * ## Why the container is part of the query key
 *
 * The container id is part of the key, so the candidates of a group and
 * the candidates of a project never share a cache entry: the two
 * containers exclude different people.
 */
export function usePeopleCandidates({
  container,
  containerId,
  search,
  enabled = true,
}: {
  /** The kind of container the people are added to. */
  container: 'group' | 'project';
  /** The id of the group or the project. */
  containerId: string | undefined;
  /** The term the researcher typed. */
  search: string;
  /** Whether the query may run. */
  enabled?: boolean;
}) {
  const term = useDebouncedValue(search.trim());

  /*
   * The endpoint refuses a term shorter than two characters, so the
   * query does not run until the term is long enough to be a term.
   */
  const usable =
    enabled && Boolean(containerId) && term.length >= 2 && term.length <= 200;

  const query = useInfiniteQuery({
    queryKey: [
      container === 'group' ? '/research-groups' : '/research-projects',
      containerId ?? null,
      'members/candidates',
      { q: term, limit: PAGE_SIZE },
    ],
    queryFn: ({ pageParam, signal }) => {
      const params = { q: term, limit: PAGE_SIZE, page: pageParam };
      if (container === 'group') {
        return groupMembersControllerFindCandidates(
          containerId ?? '',
          params,
          undefined,
          signal,
        );
      }
      return projectMembersControllerFindCandidates(
        containerId ?? '',
        params,
        undefined,
        signal,
      );
    },
    initialPageParam: 1,
    getNextPageParam: (lastPage) =>
      lastPage.meta.hasNextPage ? lastPage.meta.page + 1 : undefined,
    placeholderData: keepPreviousData,
    enabled: usable,
    staleTime: 60 * 1000,
  });

  const people = useMemo<PeopleCandidate[]>(() => {
    /*
     * Without a usable term there is no search to show, so the picker
     * opens on its hint rather than on the results of the last term.
     */
    if (!usable) return [];

    const merged = new Map<string, PeopleCandidate>();
    for (const page of query.data?.pages ?? []) {
      for (const item of page.items) {
        merged.set(item.id, {
          id: item.id,
          fullName: item.fullName,
          avatarUrl: resolveApiUrl(item.avatarUrl),
        });
      }
    }
    return [...merged.values()];
  }, [query.data, usable]);

  return {
    /** The researchers loaded so far, across every page. */
    people,
    /** Whether another page is waiting behind the last one. */
    hasNextPage: query.hasNextPage,
    /** Whether the next page is on its way. */
    isFetchingNextPage: query.isFetchingNextPage,
    /** Loads the next page. */
    fetchNextPage: query.fetchNextPage,
    /** Whether the first page is on its way. */
    isLoading: usable && query.isPending && query.fetchStatus !== 'idle',
    /** Whether the last request failed. */
    isFailed: usable && query.isError,
  };
}
