'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { homeResearchFeedKey } from '@/features/outputs/home-research-feed-key';
import { outputsControllerFindHomeFeed } from '@/lib/api';
import { toHomeOutputCards } from './research-feed-data';

const pageSize = 12;

export function useResearchFeed(userId: string) {
  const {
    data,
    error,
    isPending,
    isFetching,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
    refetch,
  } = useInfiniteQuery({
    queryKey: [...homeResearchFeedKey, userId],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      outputsControllerFindHomeFeed(
        { limit: pageSize, cursor: pageParam },
        undefined,
        signal,
      ),
    getNextPageParam: ({ meta }) => meta.nextCursor,
    staleTime: 60_000,
    // A card's request state can change on another page.
    refetchOnMount: 'always',
  });

  const cards = useMemo(() => {
    return (data?.pages ?? []).flatMap(({ items }) => toHomeOutputCards(items));
  }, [data]);

  return {
    cards,
    isInitialLoading: isPending,
    isInitialError: !data && Boolean(error),
    isFetching,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
    refetch,
  };
}
