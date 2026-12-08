'use client';

import { useQueryClient } from '@tanstack/react-query';
import {
  useRecordsControllerCreateLineage,
  useRecordsControllerRemoveLineage,
} from '@/lib/api';
import type { CreateRecordLineageDto } from '@/lib/api/models';
import { useSession } from '@/features/identity';
import { recordLineageQueryKey } from '../viewer-query-keys';

/**
 * The mutations that write a record's lineage.
 *
 * The lineage is the record's own claim about what it stands on, so only
 * the owner may write it — and the backend refuses anyone else with
 * `record_not_owner`. The refusal arrives as a code the screen resolves
 * against the catalog.
 */
export function useRecordLineageMutations({ recordId }: { recordId: string }) {
  const queryClient = useQueryClient();
  const { user } = useSession();
  const createMutation = useRecordsControllerCreateLineage();
  const removeMutation = useRecordsControllerRemoveLineage();

  async function refresh() {
    await queryClient.invalidateQueries({
      queryKey: recordLineageQueryKey(recordId, user?.id ?? ''),
    });
  }

  async function create(data: CreateRecordLineageDto) {
    const edge = await createMutation.mutateAsync({ recordId, data });
    await refresh();

    return edge;
  }

  async function remove(lineageId: string) {
    const edge = await removeMutation.mutateAsync({ lineageId });
    await refresh();

    return edge;
  }

  return {
    create,
    remove,
    isCreating: createMutation.isPending,
    isRemoving: removeMutation.isPending,
  };
}
