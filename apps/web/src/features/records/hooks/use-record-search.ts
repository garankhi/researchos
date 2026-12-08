'use client';

import { useMemo } from 'react';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { recordsControllerFindAll } from '@/lib/api';

/**
 * How many records one page holds.
 *
 * The picker is a combobox over a list that may run to hundreds of
 * records, so the list is paginated and the picker asks for one page
 * at a time. Thirty fills a comfortable popup and keeps the page cheap.
 */
const PAGE_SIZE = 30;

/**
 * One record, as the picker offers it.
 */
export interface RecordSearchOption {
  /** The id of the record. */
  id: string;
  /** The headline of the record. */
  title: string;
  /** The short statement of what the record says, when it has one. */
  claim: string | null;
  /** The audience, as the API stores it. */
  visibility: string;
}

/**
 * The text of a field the API may send as a string or as null.
 *
 * The generated model types a nullable string as a record, so the value
 * is read through this helper: a value that is not a string is no value.
 */
function asText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * The records a picker offers, loaded a page at a time.
 *
 * ## Why the list is infinite rather than paged
 *
 * The researcher is looking for one record, and the platform holds
 * many. A page-number control would make them page through the list to
 * find a word; an endless list lets them scroll to the end of a search,
 * and lets the list grow as they scroll.
 *
 * ## Why the term is part of the query key
 *
 * The term is part of the key, so a new term is a new query with its
 * own pages — the pages of the previous term never mix into it.
 *
 * ## What the list holds
 *
 * The API answers with the records the CALLER MAY READ: their own, the
 * ones of a group or a project they belong to, and the community
 * records. The picker therefore offers a work's owner every record
 * they are able to name, not only the ones they wrote.
 */
export function useRecordSearch({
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
    queryKey: ['records', 'search', { search: term ?? null, limit: PAGE_SIZE }],
    queryFn: ({ pageParam, signal }) =>
      recordsControllerFindAll(
        {
          page: pageParam,
          limit: PAGE_SIZE,
          search: term,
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

  const records = useMemo<RecordSearchOption[]>(
    () =>
      (query.data?.pages ?? []).flatMap((page) =>
        page.items.map((record) => ({
          id: record.id,
          title: record.title,
          claim: asText(record.claim),
          visibility: record.visibility,
        })),
      ),
    [query.data],
  );

  return {
    /** The records loaded so far, across every page. */
    records,
    /** How many records the term matched in total. */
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
