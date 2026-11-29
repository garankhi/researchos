'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { taxonomyControllerFindAllSubfields } from '@/lib/api';
import { useLocale } from 'next-intl';

/**
 * One research subfield, reduced to what a picker needs.
 *
 * The API returns more — the description, the origin source, the
 * internal code — but a picker shows a name and stores an id, so the
 * extra fields are dropped here rather than carried through every
 * list.
 */
export interface SubfieldOption {
  /** The subfield id. */
  id: string;
  /** The subfield name, in the reader's language. */
  name: string;
  /** The English name, kept for the tooltip and the search. */
  nameEn: string;
  /** The parent field's name, in the reader's language. */
  fieldName: string;
}

/**
 * The research subfields, loaded in one go.
 *
 * ## Why the whole list is loaded at once
 *
 * The subfields are the *majors* — the fields a researcher is
 * qualified in. There are a few hundred of them, they do not change
 * often, and the picker filters them on the client as the researcher
 * types. A paginated list would need a request per keystroke and
 * would make the filter's result depend on which page the researcher
 * happened to be looking at.
 *
 * The topics, which are far more numerous, are the opposite case: they
 * are paged and searched on the server. See `useTopicSearch`.
 */
export function useSubfields({ enabled = true }: { enabled?: boolean } = {}) {
  const locale = useLocale();
  const isVietnamese = locale.toLowerCase().startsWith('vi');

  const query = useQuery({
    queryKey: ['taxonomy', 'subfields', { isActive: true }],
    queryFn: ({ signal }) =>
      taxonomyControllerFindAllSubfields(
        { isActive: true },
        undefined,
        signal,
      ),
    enabled,
    staleTime: 5 * 60 * 1000,
  });

  const subfields = useMemo<SubfieldOption[]>(
    () =>
      (query.data ?? []).map((subfield) => ({
        id: subfield.id,
        /*
         * The taxonomy carries a Vietnamese name for most rows but not
         * for all of them, so the English name is the fallback. The
         * fallback is the rule the whole platform follows.
         */
        name: isVietnamese ? (subfield.nameVi || subfield.name) : subfield.name,
        nameEn: subfield.name,
        fieldName: isVietnamese
          ? (subfield.fieldNameVi || subfield.fieldName || '')
          : (subfield.fieldName || ''),
      })),
    [query.data, isVietnamese],
  );

  return {
    /** Every subfield the taxonomy holds. */
    subfields,
    /** Whether the list is on its way. */
    isLoading: query.isPending && query.fetchStatus !== 'idle',
    /** Whether the list failed to load. */
    isFailed: query.isError,
    /** Runs the query again. */
    refetch: query.refetch,
  };
}

/**
 * The name of a subfield, in the reader's language.
 *
 * The API's own fallback rule — the Vietnamese name when the taxonomy
 * has one, the English name otherwise — is applied here so a screen
 * that already holds the subfield does not have to hold the whole
 * list to render it.
 */
export function subfieldName(
  subfield: { name: string; nameVi: string | null },
  locale: string,
): string {
  return locale.toLowerCase().startsWith('vi')
    ? (subfield.nameVi || subfield.name)
    : subfield.name;
}
