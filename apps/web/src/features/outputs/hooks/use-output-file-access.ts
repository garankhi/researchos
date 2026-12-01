'use client';

import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useRefreshFileAccess,
  useRequestFileAccess,
} from '@/features/file-access';
import { getOutputsControllerFindAllQueryKey } from '@/lib/api';
import { homeResearchFeedKey } from '../home-research-feed-key';

/**
 * Asking for a Private file, from the detail page or from a card.
 *
 * The home feed and the profile list report the reader's request on each
 * card, so they are read again along with the work and its files.
 */
export function useOutputFileAccess(outputId: string) {
  const queryClient = useQueryClient();
  const requestFileAccess = useRequestFileAccess(outputId);
  const refreshFileAccess = useRefreshFileAccess(outputId);

  const refreshLists = useCallback(
    () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: homeResearchFeedKey }),
        queryClient.invalidateQueries({
          queryKey: getOutputsControllerFindAllQueryKey(),
        }),
      ]),
    [queryClient],
  );

  const request = useCallback(
    async (fileId: string, message: string) => {
      try {
        await requestFileAccess(fileId, message);
      } finally {
        // A refusal also means the cards are out of date.
        await refreshLists();
      }
    },
    [requestFileAccess, refreshLists],
  );

  const refresh = useCallback(async () => {
    await Promise.all([refreshFileAccess(), refreshLists()]);
  }, [refreshFileAccess, refreshLists]);

  return { request, refresh };
}
