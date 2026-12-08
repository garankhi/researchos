'use client';

import { useQueryClient } from '@tanstack/react-query';
import {
  useOutputRecordLinksControllerAddRecordLink,
  useOutputRecordLinksControllerRemoveRecordLink,
} from '@/lib/api';
import { getOutputsControllerFindLinkedRecordsQueryKey } from '@/lib/api';

/**
 * The mutations that change the records a work reports.
 *
 * The relation is many to many, so a record is added on its own and
 * removed on its own: the other records the work reports are left
 * alone. Restating the whole set would take them away.
 *
 * The work is named by the caller rather than bound to the hook, because
 * one screen may act on several works — the list of the works behind a
 * record, for one, holds a removal per row.
 *
 * Only the owner of the work may change the relation — the backend
 * refuses anyone else with `output_not_owner`. The refusal arrives as a
 * code the screen resolves against the catalog.
 */
export function useOutputRecordLinkMutations() {
  const queryClient = useQueryClient();
  const addMutation = useOutputRecordLinksControllerAddRecordLink();
  const removeMutation = useOutputRecordLinksControllerRemoveRecordLink();

  async function refresh(outputId: string) {
    await queryClient.invalidateQueries({
      queryKey: getOutputsControllerFindLinkedRecordsQueryKey(outputId),
    });
  }

  /**
   * Adds one record to the set a work reports.
   *
   * The release travels with the request: the link is written against
   * the work's current release, and a researcher who was looking at an
   * older release should not have their link written against a newer
   * one without noticing.
   */
  async function add(
    outputId: string,
    recordId: string,
    expectedRevisionId: string,
  ) {
    const records = await addMutation.mutateAsync({
      outputId,
      data: { recordId, expectedRevisionId },
    });
    await refresh(outputId);

    return records;
  }

  /**
   * Withdraws one record from the set a work reports.
   *
   * The other records the work reports are left alone, and the
   * published state of the withdrawn record is recomputed by the
   * backend — a record whose last SHARED work stopped reporting it is
   * no longer published.
   */
  async function remove(outputId: string, recordId: string) {
    const records = await removeMutation.mutateAsync({ outputId, recordId });
    await refresh(outputId);

    return records;
  }

  return {
    add,
    remove,
    isAdding: addMutation.isPending,
    isRemoving: removeMutation.isPending,
  };
}
