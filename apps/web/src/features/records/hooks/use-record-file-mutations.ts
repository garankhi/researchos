'use client';

import { useQueryClient } from '@tanstack/react-query';
import {
  useRecordsControllerAttachFile,
  useRecordsControllerRemoveFile,
} from '@/lib/api';
import { useSession } from '@/features/identity';
import { recordQueryKey } from '../viewer-query-keys';

/**
 * The mutations that write a record's attachments.
 *
 * The attachment is the evidence behind the claim, so only the owner may
 * write it — and the backend refuses anyone else with
 * `record_not_owner`.
 *
 * The bytes are already in the storage by the time `attach` is called:
 * the caller uploaded them through the record upload session and got an
 * upload id back. This mutation consumes that session.
 */
export function useRecordFileMutations({ recordId }: { recordId: string }) {
  const queryClient = useQueryClient();
  const { user } = useSession();
  const attachMutation = useRecordsControllerAttachFile();
  const removeMutation = useRecordsControllerRemoveFile();

  async function refresh() {
    await queryClient.invalidateQueries({
      queryKey: recordQueryKey(recordId, user?.id ?? ''),
    });
  }

  async function attach(uploadId: string) {
    const file = await attachMutation.mutateAsync({
      recordId,
      data: { uploadId },
    });
    await refresh();

    return file;
  }

  async function remove(fileId: string) {
    const file = await removeMutation.mutateAsync({ recordId, fileId });
    await refresh();

    return file;
  }

  return {
    attach,
    remove,
    isAttaching: attachMutation.isPending,
    isRemoving: removeMutation.isPending,
  };
}
