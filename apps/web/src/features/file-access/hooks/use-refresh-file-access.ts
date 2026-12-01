'use client';

import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getOutputsControllerFindFilesQueryKey,
  getOutputsControllerFindOneQueryKey,
} from '@/lib/api';

/**
 * Asks the server again what the reader may see on one work.
 *
 * Access changes without the reader doing anything — an owner approves or
 * revokes — so the work and its files are read again together. The keys
 * match by prefix, which covers the viewer id the outputs feature appends.
 */
export function useRefreshFileAccess(outputId: string) {
  const queryClient = useQueryClient();

  return useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: getOutputsControllerFindOneQueryKey(outputId),
      }),
      queryClient.invalidateQueries({
        queryKey: getOutputsControllerFindFilesQueryKey(outputId),
      }),
    ]);
  }, [outputId, queryClient]);
}
