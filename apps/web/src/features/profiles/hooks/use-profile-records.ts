'use client';

import { useRecordsControllerFindAll } from '@/lib/api';
import type { RecordResponseDto } from '@/lib/api/models';

/**
 * The research records of a researcher.
 *
 * The endpoint filters by owner, but it never widens what the caller may
 * read: the list is only the records this reader is allowed to see of
 * that researcher. A private record of somebody else simply does not
 * come back, so the profile can render the list without a second filter.
 */
export function useProfileRecords({
  userId,
  enabled = true,
}: {
  userId?: string;
  enabled?: boolean;
}) {
  const query = useRecordsControllerFindAll(
    { ownerId: userId, limit: 100 },
    {
      query: {
        enabled: enabled && Boolean(userId),
        staleTime: 60 * 1000,
        refetchOnMount: 'always',
      },
    },
  );

  const records: RecordResponseDto[] = query.data?.items ?? [];

  return {
    records,
    total: query.data?.meta.total ?? records.length,
    isLoading: query.isPending && query.fetchStatus !== 'idle',
    isFetching: query.isFetching,
    isFailed: query.isError,
    refetch: query.refetch,
  };
}
