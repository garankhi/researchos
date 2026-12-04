'use client';

import { useMemo } from 'react';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { discoveryControllerSearch } from '@/lib/api';
import { resolveApiUrl } from '@/lib/api-url';
import { useDebouncedValue } from '@/features/taxonomy';

/**
 * How many people one page holds.
 *
 * A byline is short — a handful of names at most — so a page is small
 * enough to arrive in one request, but the list is a search over every
 * researcher on the platform, so it is paged rather than returned whole.
 */
const PAGE_SIZE = 20;

/**
 * The researcher a byline row shows.
 *
 * The avatar travels with the row because a byline is read by face and
 * name: two "Minh An"s are told apart by the picture, and the picture is
 * the only thing the search index carries about them.
 */
export interface PeopleOption {
  /** The ResearchOS account of the researcher. */
  userId: string;
  /** The name as the byline spells it. */
  displayName: string;
  /** The URL of the researcher's avatar, when they have one. */
  avatarUrl: string | null;
}

/**
 * The researchers a byline picker offers, loaded a page at a time.
 *
 * The query rides the `people` slice of the discovery search, so the
 * results are the same researchers the platform finds by name, and they
 * are filtered by what the caller may read.
 *
 * ## Why the term is part of the query key
 *
 * The term is part of the key, so a new term is a new query with its own
 * pages — the pages of the previous term never mix into it.
 */
export function usePeopleSearch({
  search,
  enabled = true,
  userId,
}: {
  /** The term the researcher typed. */
  search: string;
  /** Whether the query may run. */
  enabled?: boolean;
  /** The caller, whose permissions decide what the search returns. */
  userId?: string;
}) {
  const term = useDebouncedValue(search.trim());

  /*
   * The search endpoint refuses a term shorter than two characters, so
   * the query does not run until the term is long enough to be a term.
   */
  const usable = enabled && term.length >= 2 && term.length <= 200;

  const query = useInfiniteQuery({
    queryKey: [
      '/search',
      { tab: 'people', q: term || null, limit: PAGE_SIZE },
      ...(userId ? [userId] : []),
    ],
    queryFn: ({ pageParam, signal }) =>
      discoveryControllerSearch(
        { tab: 'people', q: term, page: pageParam, limit: PAGE_SIZE },
        undefined,
        signal,
      ),
    initialPageParam: 1,
    getNextPageParam: (lastPage) =>
      lastPage.meta.hasNextPage ? lastPage.meta.page + 1 : undefined,
    placeholderData: keepPreviousData,
    enabled: usable,
    staleTime: 60 * 1000,
  });

  const people = useMemo<PeopleOption[]>(() => {
    const merged = new Map<string, PeopleOption>();
    for (const page of query.data?.pages ?? []) {
      for (const item of page.items) {
        if (item.entityType !== 'RESEARCHER') continue;
        merged.set(item.entityId, {
          userId: item.entityId,
          displayName:
            typeof item.authorsText === 'string' && item.authorsText
              ? item.authorsText
              : item.title,
          avatarUrl: resolveApiUrl(item.avatarUrl),
        });
      }
    }
    return [...merged.values()];
  }, [query.data]);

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
