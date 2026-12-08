'use client';

import { useMemo } from 'react';
import { useOutputsControllerFindLinkedRecords } from '@/lib/api';
import {
  toRecordsCardData,
  type RecordsCardData,
} from '../components/records-card';

/**
 * The records a work reports.
 *
 * The endpoint leaves out a record the caller may not read, so the
 * list is only ever the records this reader may see — the relation
 * itself never leaks.
 */
export function useOutputLinkedRecords({
  outputId,
  enabled = true,
}: {
  /** The work whose records are listed. */
  outputId?: string;
  /** Whether the list is fetched at all. */
  enabled?: boolean;
}) {
  const query = useOutputsControllerFindLinkedRecords(outputId ?? '', {
    query: {
      enabled: enabled && Boolean(outputId),
      staleTime: 60 * 1000,
    },
  });

  const records: RecordsCardData[] = useMemo(
    () => (query.data ?? []).map(toRecordsCardData),
    [query.data],
  );

  return {
    records,
    isLoading: query.isPending && query.fetchStatus !== 'idle',
    isFetching: query.isFetching,
    isFailed: query.isError,
    refetch: query.refetch,
  };
}
