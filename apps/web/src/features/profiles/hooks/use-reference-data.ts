'use client';

import {
  useReferenceControllerFindDepartments,
  useReferenceControllerFindInstitution,
  useReferenceControllerFindInstitutions,
  useReferenceControllerFindPositions,
} from '@/lib/api';
import type {
  DepartmentResponseDto,
  InstitutionResponseDto,
  PositionResponseDto,
} from '@/lib/api/models';

/**
 * The reference data the affiliation form reads.
 *
 * The institutions are searched rather than paged, so a term narrows a
 * long list to a handful of rows. The departments follow the chosen
 * institution, because a department belongs to one.
 */

/**
 * The institutions matching a term.
 *
 * The query is disabled while the term is empty: an empty term would
 * fetch the whole list.
 */
export function useInstitutionSearch(term: string, enabled = true) {
  const trimmed = term.trim();

  const query = useReferenceControllerFindInstitutions(
    { q: trimmed, limit: 20 },
    {
      query: {
        enabled: enabled && trimmed.length > 0,
        staleTime: 5 * 60 * 1000,
      },
    },
  );

  const institutions: InstitutionResponseDto[] = query.data ?? [];

  return {
    institutions,
    isLoading: query.isPending && query.fetchStatus !== 'idle',
    isFetching: query.isFetching,
    isFailed: query.isError,
  };
}

/**
 * The departments of one institution, plus the platform-wide ones.
 */
export function useDepartments(institutionId: string | null) {
  const query = useReferenceControllerFindDepartments(
    { institutionId: institutionId ?? undefined },
    {
      query: {
        enabled: Boolean(institutionId),
        staleTime: 5 * 60 * 1000,
      },
    },
  );

  const departments: DepartmentResponseDto[] = query.data ?? [];

  return {
    departments,
    isLoading: query.isPending && query.fetchStatus !== 'idle',
    isFailed: query.isError,
  };
}

/**
 * One institution of the reference table, by its id.
 *
 * It is used to show the institution a prefilled stint was resolved
 * against: the affiliation's own id is known, but the name and the
 * country live here.
 */
export function useInstitution(institutionId: string | null) {
  const query = useReferenceControllerFindInstitution(institutionId ?? '', {
    query: {
      enabled: Boolean(institutionId),
      staleTime: 10 * 60 * 1000,
    },
  });

  return {
    institution: query.data ?? null,
    isLoading: query.isPending && query.fetchStatus !== 'idle',
    isFailed: query.isError,
  };
}

/**
 * The positions.
 *
 * There are few of them, so the whole list is fetched once.
 */
export function usePositions() {
  const query = useReferenceControllerFindPositions({
    query: { staleTime: 10 * 60 * 1000 },
  });

  const positions: PositionResponseDto[] = query.data ?? [];

  return {
    positions,
    isLoading: query.isPending && query.fetchStatus !== 'idle',
    isFailed: query.isError,
  };
}
