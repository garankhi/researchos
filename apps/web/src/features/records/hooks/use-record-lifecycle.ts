'use client';

import { useQueryClient } from '@tanstack/react-query';
import {
  useRecordsControllerArchive,
  useRecordsControllerConfirm,
  useRecordsControllerUpdate,
  useRecordsControllerValidate,
} from '@/lib/api';
import { apiErrorCode } from '@/lib/api-error';
import type { UpdateRecordDto } from '@/lib/api/models/updateRecordDto';
import { useSession } from '@/features/identity';
import { recordQueryKey } from '../viewer-query-keys';

/**
 * The mutations that move a finding through its lifecycle.
 *
 * The lifecycle only moves forward: DRAFT → RESEARCHER_CONFIRMED →
 * VALIDATED, and ARCHIVED is reachable from anywhere. The backend
 * refuses a transition the record is not ready for — a confirm without
 * a claim and a method, a validate without evidence — and the refusal
 * arrives as a code the screen resolves against the catalog.
 *
 * Each mutation keeps its own error, so the screen can show the refusal
 * next to the action that was refused rather than in one shared place.
 */
export function useRecordLifecycle() {
  const queryClient = useQueryClient();
  const { user } = useSession();
  const confirmMutation = useRecordsControllerConfirm();
  const validateMutation = useRecordsControllerValidate();
  const archiveMutation = useRecordsControllerArchive();
  const updateMutation = useRecordsControllerUpdate();

  async function refresh(recordId: string) {
    await queryClient.invalidateQueries({
      queryKey: recordQueryKey(recordId, user?.id ?? ''),
    });
  }

  async function confirm(recordId: string) {
    const record = await confirmMutation.mutateAsync({ recordId });
    await refresh(recordId);
    return record;
  }

  async function validate(recordId: string) {
    const record = await validateMutation.mutateAsync({ recordId });
    await refresh(recordId);
    return record;
  }

  async function archive(recordId: string) {
    const record = await archiveMutation.mutateAsync({ recordId });
    await refresh(recordId);
    return record;
  }

  async function update(recordId: string, data: UpdateRecordDto) {
    const record = await updateMutation.mutateAsync({ recordId, data });
    await refresh(recordId);
    return record;
  }

  return {
    confirm,
    validate,
    archive,
    update,
    isConfirming: confirmMutation.isPending,
    isValidating: validateMutation.isPending,
    isArchiving: archiveMutation.isPending,
    isUpdating: updateMutation.isPending,
    /** The code the last confirmation was refused with. */
    confirmErrorCode: apiErrorCode(confirmMutation.error),
    /** The code the last validation was refused with. */
    validateErrorCode: apiErrorCode(validateMutation.error),
    /** The code the last archival was refused with. */
    archiveErrorCode: apiErrorCode(archiveMutation.error),
    /** The code the last update was refused with. */
    updateErrorCode: apiErrorCode(updateMutation.error),
  };
}
