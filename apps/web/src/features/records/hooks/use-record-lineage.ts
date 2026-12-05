'use client';

import { useMemo } from 'react';
import { useRecordsControllerFindLineage } from '@/lib/api';
import { useSession } from '@/features/identity';
import { mapRecordLineageEdge, type RecordLineageEdge } from '../types';
import { recordLineageQueryKey } from '../viewer-query-keys';

/**
 * The lineage of a finding.
 *
 * The lineage says which finding this one stands on, and which ones
 * stand on it. It is what makes a chain of reasoning visible.
 */
export function useRecordLineage({ recordId }: { recordId?: string }) {
  const { user, isChecking } = useSession();
  const query = useRecordsControllerFindLineage(recordId ?? '', {
    query: {
      queryKey: recordLineageQueryKey(recordId ?? '', user?.id ?? ''),
      enabled: Boolean(recordId) && !isChecking,
      staleTime: 60 * 1000,
      refetchOnWindowFocus: 'always',
    },
  });

  const edges: RecordLineageEdge[] = useMemo(
    () => (query.data ?? []).map(mapRecordLineageEdge),
    [query.data],
  );

  const isLoading =
    isChecking || (query.isPending && query.fetchStatus !== 'idle');

  return {
    edges,
    isLoading,
    isFetching: query.isFetching,
    isFailed: query.isError,
    isEmpty: !query.isError && !isLoading && edges.length === 0,
    refetch: query.refetch,
  };
}
