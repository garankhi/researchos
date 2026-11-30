'use client';

import { useOutputsControllerFindFiles } from '@/lib/api';
import { useSession } from '@/features/identity';
import { mapOutputFile, type OutputFile } from '../types';
import { outputFilesQueryKey } from '../viewer-query-keys';

export function useOutputFiles({ outputId }: { outputId?: string }) {
  const { user, isChecking } = useSession();
  const query = useOutputsControllerFindFiles(outputId ?? '', {
    query: {
      queryKey: outputFilesQueryKey(outputId ?? '', user?.id ?? ''),
      enabled: Boolean(outputId) && !isChecking,
      staleTime: 60 * 1000,
      // Access can be granted or revoked while the reader is elsewhere.
      refetchOnMount: 'always',
      refetchOnWindowFocus: 'always',
    },
  });

  const files: OutputFile[] | undefined = query.data?.map(mapOutputFile);

  const isLoading =
    isChecking || (query.isPending && query.fetchStatus !== 'idle');

  return {
    files,
    isLoading,
    isFetching: query.isFetching,
    isFailed: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}
