'use client';

import { useOutputsControllerFindOne } from '@/lib/api';
import { apiStatusCode } from '@/lib/api-error';
import { useSession } from '@/features/identity';
import { mapOutputDetail, type OutputDetail } from '../types';
import { outputQueryKey } from '../viewer-query-keys';

export function useOutput({ outputId }: { outputId?: string }) {
  const { user, isChecking } = useSession();
  const query = useOutputsControllerFindOne(outputId ?? '', {
    query: {
      queryKey: outputQueryKey(outputId ?? '', user?.id ?? ''),
      enabled: Boolean(outputId) && !isChecking,
      staleTime: 60 * 1000,
      // Access can be granted or revoked while the reader is elsewhere.
      refetchOnMount: 'always',
      refetchOnWindowFocus: 'always',
    },
  });

  const data: OutputDetail | undefined = query.data
    ? mapOutputDetail(query.data)
    : undefined;

  const isLoading =
    isChecking || (query.isPending && query.fetchStatus !== 'idle');
  const isFetching = query.isFetching;
  const isFailed = query.isError;
  const statusCode = query.error ? apiStatusCode(query.error) : null;
  const isForbidden = statusCode === 403;
  const isNotFound = statusCode === 404;

  /**
   * The request succeeded but carried no output.
   *
   * A failure is never rendered as "not found": a transient API error
   * must not read as a fact about the publication.
   */
  const isEmpty = !isFailed && !isLoading && data === undefined;

  return {
    output: data,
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
