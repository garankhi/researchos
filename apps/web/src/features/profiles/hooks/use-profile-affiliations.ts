'use client';

import { useQueryClient } from '@tanstack/react-query';
import {
  getProfilesControllerGetMyAffiliationsQueryKey,
  useProfilesControllerCreateMyAffiliation,
  useProfilesControllerGetMyAffiliations,
  useProfilesControllerRemoveMyAffiliation,
  useProfilesControllerUpdateMyAffiliation,
} from '@/lib/api';
import type { ProfileAffiliationResponseDto } from '../types';

/**
 * The affiliation history of the caller.
 *
 * The writes invalidate the list rather than patching it in place, so
 * the primary row is never stale.
 */
export function useProfileAffiliations({
  enabled = true,
}: { enabled?: boolean } = {}) {
  const queryClient = useQueryClient();

  const query = useProfilesControllerGetMyAffiliations({
    query: { enabled, staleTime: 60 * 1000 },
  });

  const invalidate = async () => {
    await queryClient.invalidateQueries({
      queryKey: getProfilesControllerGetMyAffiliationsQueryKey(),
    });
  };

  const createMutation = useProfilesControllerCreateMyAffiliation({
    mutation: { onSuccess: invalidate },
  });

  const updateMutation = useProfilesControllerUpdateMyAffiliation({
    mutation: { onSuccess: invalidate },
  });

  const removeMutation = useProfilesControllerRemoveMyAffiliation({
    mutation: { onSuccess: invalidate },
  });

  const affiliations: ProfileAffiliationResponseDto[] = query.data ?? [];

  return {
    affiliations,
    isLoading: query.isPending && query.fetchStatus !== 'idle',
    isFetching: query.isFetching,
    isFailed: query.isError,
    error: query.error,
    refetch: query.refetch,
    createAffiliation: (
      data: Parameters<typeof createMutation.mutateAsync>[0]['data'],
    ) => createMutation.mutateAsync({ data }),
    isCreating: createMutation.isPending,
    createError: createMutation.error,
    updateAffiliation: (
      id: string,
      data: Parameters<typeof updateMutation.mutateAsync>[0]['data'],
    ) => updateMutation.mutateAsync({ affiliationId: id, data }),
    isUpdating: updateMutation.isPending,
    updateError: updateMutation.error,
    removeAffiliation: (id: string) =>
      removeMutation.mutateAsync({ affiliationId: id }),
    isRemoving: removeMutation.isPending,
    removeError: removeMutation.error,
  };
}
