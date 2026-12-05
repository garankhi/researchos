'use client';

import { useRecordsControllerFindOne } from '@/lib/api';
import { apiStatusCode } from '@/lib/api-error';
import { useSession } from '@/features/identity';
import { mapRecord, type RecordDetail } from '../types';
import { recordQueryKey } from '../viewer-query-keys';

export function useRecord({ recordId }: { recordId?: string }) {
  const { user, isChecking } = useSession();
  const query = useRecordsControllerFindOne(recordId ?? '', {
    query: {
      queryKey: recordQueryKey(recordId ?? '', user?.id ?? ''),
      enabled: Boolean(recordId) && !isChecking,
      staleTime: 60 * 1000,
      // Access can be granted or revoked while the reader is elsewhere.
      refetchOnMount: 'always',
      refetchOnWindowFocus: 'always',
    },
  });

  const data: RecordDetail | undefined = query.data
    ? mapRecord(query.data)
    : undefined;

  const isLoading =
    isChecking || (query.isPending && query.fetchStatus !== 'idle');
  const isFetching = query.isFetching;
  const isFailed = query.isError;
  const statusCode = query.error ? apiStatusCode(query.error) : null;
  const isForbidden = statusCode === 403;
  const isNotFound = statusCode === 404;

  /**
   * The request succeeded but carried no record.
   *
   * A failure is never rendered as "not found": a transient API error
   * must not read as a fact about the finding.
   */
  const isEmpty = !isFailed && !isLoading && data === undefined;

  return {
    record: data,
    isLoading,
    isFetching,
    isFailed,
    isForbidden,
    isNotFound,
    isEmpty,
    error: query.error,
    refetch: query.refetch,
  };
}
