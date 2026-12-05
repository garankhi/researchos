'use client';

import { useMemo } from 'react';
import { useRecordsControllerFindOutputs } from '@/lib/api';
import { useSession } from '@/features/identity';
import { mapRecordWork, type RecordWork } from '../types';
import { recordOutputsQueryKey } from '../viewer-query-keys';

/**
 * The works that report a finding.
 *
 * A record is internal until a work reports it, so this list is how the
 * researcher sees the finding reach the world.
 */
export function useRecordOutputs({ recordId }: { recordId?: string }) {
  const { user, isChecking } = useSession();
  const query = useRecordsControllerFindOutputs(recordId ?? '', {
    query: {
      queryKey: recordOutputsQueryKey(recordId ?? '', user?.id ?? ''),
      enabled: Boolean(recordId) && !isChecking,
      staleTime: 60 * 1000,
      refetchOnWindowFocus: 'always',
    },
  });

  const works: RecordWork[] = useMemo(
    () => (query.data ?? []).map(mapRecordWork),
    [query.data],
  );

  const isLoading =
    isChecking || (query.isPending && query.fetchStatus !== 'idle');

  return {
    works,
    isLoading,
    isFetching: query.isFetching,
    isFailed: query.isError,
    isEmpty: !query.isError && !isLoading && works.length === 0,
    refetch: query.refetch,
  };
}
