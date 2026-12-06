'use client';

import { useMemo } from 'react';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { discoveryControllerSearch } from '@/lib/api';
import { resolveApiUrl } from '@/lib/api-url';
import { useDebouncedValue } from '@/features/taxonomy';
import type { PeopleCandidate } from './use-people-candidates';

/**
 * How many people one page holds.
 *
 * The directory is a search over every researcher on the platform, so it
 * is paged rather than returned whole, and a page is small enough to
 * arrive in one request.
 */
const PAGE_SIZE = 20;

/**
 * The researchers the platform knows by name, loaded a page at a time.
 *
 * The people come from the `people` slice of the discovery search — the
 * same slice the search page's **People** tab reads — so the picker and
 * the platform agree on who a researcher is.
 *
 * ## When this hook is used
 *
 * The candidates endpoint of a group and of a project excludes the
 * people who are already on the roster, but it needs a container that
 * already exists. The creation flows have no container yet: their roster
 * is being written. So they read the directory itself, and the picker
 * shows every researcher the caller may see.
 *
 * ## Why the term is part of the query key
 *
 * The term is part of the key, so a new term is a new query with its own
 * pages — the pages of the previous term never mix into it.
 */
export function usePeopleDirectory({
  search,
  enabled = true,
}: {
  /** The term the researcher typed. */
  search: string;
  /** Whether the query may run. */
  enabled?: boolean;
}) {
  const term = useDebouncedValue(search.trim());

  /*
   * The search endpoint refuses a term shorter than two characters, so
   * the query does not run until the term is long enough to be a term.
   */
  const usable = enabled && term.length >= 2 && term.length <= 200;

  const query = useInfiniteQuery({
    queryKey: ['/search', { tab: 'people', q: term || null, limit: PAGE_SIZE }],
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

  const people = useMemo<PeopleCandidate[]>(() => {
    const merged = new Map<string, PeopleCandidate>();
    for (const page of query.data?.pages ?? []) {
      for (const item of page.items) {
        if (item.entityType !== 'RESEARCHER') continue;
        /*
         * The index holds the honorific-prefixed name in `title` and the
         * bare name in `authors_text`; a roster shows the bare name.
         *
         * The generated type of `authorsText` is an open record rather
         * than a string, so it is narrowed by hand.
         */
        const authorsText = item.authorsText as string | null;
        const fullName =
          typeof authorsText === 'string' && authorsText.trim()
            ? authorsText.trim()
            : item.title;
        merged.set(item.entityId, {
          id: item.entityId,
          fullName,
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
