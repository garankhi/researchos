'use client';

import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { taxonomyControllerFindAllTopics } from '@/lib/api';
import type { TopicOption } from '../types';

/**
 * How many topics one page holds.
 *
 * The taxonomy holds thousands of rows, so the list is paginated and the
 * picker asks for one page at a time. Thirty fills a comfortable popup
 * and keeps the page cheap.
 */
const PAGE_SIZE = 30;

/**
 * A value that only settles after it has stopped changing.
 *
 * The picker queries the taxonomy on every keystroke, so the term has to
 * settle first — otherwise a five-letter word costs five requests and the
 * results flicker on the way.
 *
 * @param value The value to settle.
 * @param delay How long the value has to stay still, in milliseconds.
 */
export function useDebouncedValue<T>(value: T, delay = 250): T {
  const [settled, setSettled] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);

  return settled;
}

/**
 * The research topics a picker offers, loaded a page at a time.
 *
 * ## Why the list is infinite rather than paged
 *
 * The taxonomy holds thousands of topics and the researcher is looking
 * for one of them. A page-number control would make them page through
 * the tree to find a word; an endless list lets them scroll to the end
 * of a search, and lets the list grow as they scroll.
 *
 * ## Why the term is part of the query key
 *
 * The term is part of the key, so a new term is a new query with its own
 * pages — the pages of the previous term never mix into it.
 */
export function useTopicSearch({
  search,
  enabled = true,
}: {
  /** The term the researcher typed. */
  search: string;
  /** Whether the query may run. */
  enabled?: boolean;
}) {
  const term = search.trim() || undefined;

  const query = useInfiniteQuery({
    queryKey: [
      'taxonomy',
      'topics',
      { search: term ?? null, isActive: true, limit: PAGE_SIZE },
    ],
    queryFn: ({ pageParam, signal }) =>
      taxonomyControllerFindAllTopics(
        {
          page: pageParam,
          limit: PAGE_SIZE,
          search: term,
          isActive: true,
        },
        undefined,
        signal,
      ),
    initialPageParam: 1,
    getNextPageParam: (lastPage) =>
      lastPage.meta.hasNextPage ? lastPage.meta.page + 1 : undefined,
    placeholderData: keepPreviousData,
    enabled,
    staleTime: 60 * 1000,
  });

  const topics = useMemo<TopicOption[]>(
    () =>
      (query.data?.pages ?? []).flatMap((page) =>
        page.items.map((topic) => ({ id: topic.id, name: topic.name })),
      ),
    [query.data],
  );

  return {
    /** The topics loaded so far, across every page. */
    topics,
    /** How many topics the term matched in total. */
    total: query.data?.pages[0]?.meta.total ?? 0,
    /** Whether another page is waiting behind the last one. */
    hasNextPage: query.hasNextPage,
    /** Whether a page is on its way. */
    isFetching: query.isFetching,
    /** Whether the next page is on its way. */
    isFetchingNextPage: query.isFetchingNextPage,
    /** Loads the next page. */
    fetchNextPage: query.fetchNextPage,
    /** Whether the first page is on its way. */
    isLoading: query.isPending && query.fetchStatus !== 'idle',
    /** Whether the last request failed. */
    isFailed: query.isError,
    /** Runs the query again. */
    refetch: query.refetch,
  };
}
