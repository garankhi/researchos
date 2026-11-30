'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  fileAccessGrantsControllerRevoke,
  fileAccessRequestsControllerApprove,
  fileAccessRequestsControllerDecline,
  fileAccessRequestsControllerList,
  fileAccessRequestsControllerWithdraw,
  getFileAccessRequestsControllerListQueryKey,
} from '@/lib/api';
import type { RequestAction, RequestsTab } from '../types';

const PAGE_SIZE = 20;

export function useFileRequests(
  userId: string,
  tab: RequestsTab,
  page: number,
) {
  const client = useQueryClient();
  const key = [...getFileAccessRequestsControllerListQueryKey(), userId];
  const list = useQuery({
    queryKey: [...key, tab, page],
    queryFn: ({ signal }) =>
      fileAccessRequestsControllerList(
        { box: tab, page, limit: PAGE_SIZE },
        undefined,
        signal,
      ),
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
  });
  const action = useMutation({
    mutationFn: ({
      action,
      response,
    }: {
      action: RequestAction;
      response: string;
    }) => {
      const data = response ? { response } : {};
      const { kind, targetId } = action;
      switch (kind) {
        case 'approve':
          return fileAccessRequestsControllerApprove(targetId, data);
        case 'decline':
          return fileAccessRequestsControllerDecline(targetId, data);
        case 'revoke':
          return fileAccessGrantsControllerRevoke(targetId);
        case 'withdraw':
          return fileAccessRequestsControllerWithdraw(targetId);
      }
    },
    // A conflict can mean the server has already changed the row.
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });

  return {
    data: list.data,
    isLoading: !list.data && list.isPending,
    isFetching: list.isFetching,
    listError: list.error,
    retry: list.refetch,
    decide: action.mutateAsync,
    isDeciding: action.isPending,
  };
}
