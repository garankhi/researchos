'use client';

import { useGroupsControllerFindAll } from '@/lib/api';
import type { Group } from '../types';

/**
 * A list of research groups the caller may see.
 *
 * The home page shows the active ones in its right column, so the list is
 * read with the same visibility rules the API applies everywhere else:
 * public active groups plus the ones the caller leads or belongs to.
 */
export function useGroups({
  limit = 5,
  enabled = true,
}: {
  /** How many records one page holds. */
  limit?: number;
  enabled?: boolean;
}) {
  const query = useGroupsControllerFindAll(
    { limit, isActive: true, sort: '-updatedAt' },
    {
      query: {
        enabled,
        staleTime: 60 * 1000,
      },
    },
  );

  const groups: Group[] = query.data?.items ?? [];

  return {
    groups,
    isLoading: query.isPending && query.fetchStatus !== 'idle',
    isFetching: query.isFetching,
    isFailed: query.isError,
    refetch: query.refetch,
  };
}
