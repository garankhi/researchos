'use client';

import { useQueryClient } from '@tanstack/react-query';
import {
  useRecordsControllerValidate,
  useRecordsControllerRemoveValidation,
} from '@/lib/api';
import type { CreateRecordValidationDto } from '@/lib/api/models';
import { apiErrorCode } from '@/lib/api-error';
import { useSession } from '@/features/identity';
import { recordQueryKey } from '../viewer-query-keys';

/**
 * The mutations that write a record's validations.
 *
 * A validation is an act somebody performs, so the validator is whoever
 * holds the session — the screen never names a validator. The backend
 * refuses a validation the caller holds no authority for with
 * `record_validation_not_permitted`, and the refusal arrives as a code
 * the screen resolves against the catalog.
 */
export function useRecordValidationMutations({
  recordId,
}: {
  recordId: string;
}) {
  const queryClient = useQueryClient();
  const { user } = useSession();
  const validateMutation = useRecordsControllerValidate();
  const removeMutation = useRecordsControllerRemoveValidation();

  async function refresh() {
    await queryClient.invalidateQueries({
      queryKey: recordQueryKey(recordId, user?.id ?? ''),
    });
  }

  async function validate(data: CreateRecordValidationDto) {
    const record = await validateMutation.mutateAsync({ recordId, data });
    await refresh();

    return record;
  }

  async function remove(validationId: string) {
    await removeMutation.mutateAsync({ recordId, validationId });
    await refresh();
  }

  return {
    validate,
    remove,
    isValidating: validateMutation.isPending,
    isRemoving: removeMutation.isPending,
    /** The code the last validation was refused with. */
    validateErrorCode: apiErrorCode(validateMutation.error),
  };
}
