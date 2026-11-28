'use client';

import { useOpportunitiesControllerFindAll } from '@/lib/api';
import type { Opportunity } from '../types';

/**
 * A list of opportunities the caller may see.
 *
 * The home page shows the open ones in its right column, so the list is
 * read with the same visibility rules the API applies everywhere else:
 * published opportunities and the ones the caller manages.
 */
export function useOpportunities({
  status,
  limit = 5,
  enabled = true,
}: {
  /** Filters by lifecycle status without widening visibility. */
  status?: Opportunity['status'];
  /** How many records one page holds. */
  limit?: number;
  enabled?: boolean;
}) {
  const query = useOpportunitiesControllerFindAll(
    {
      limit,
      ...(status ? { status } : {}),
      sort: '-applicationDeadline',
    },
    {
      query: {
        enabled,
        staleTime: 60 * 1000,
      },
    },
  );

  const opportunities: Opportunity[] = query.data?.items ?? [];

  return {
    opportunities,
    isLoading: query.isPending && query.fetchStatus !== 'idle',
    isFetching: query.isFetching,
    isFailed: query.isError,
    refetch: query.refetch,
  };
}
