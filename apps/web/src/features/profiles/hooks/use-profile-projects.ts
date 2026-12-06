'use client';

import { useProjectsControllerFindAll } from '@/lib/api';
import type { ResearchProjectResponseDto } from '@/lib/api/models';

/**
 * The projects shown on a researcher's profile.
 *
 * The endpoint filters on the *caller's* relationship to a project — it
 * cannot be asked for another researcher's memberships — so the two lists
 * are read for the signed-in reader and the caller's own projects are what
 * the query returns.
 *
 * On someone else's profile the list is therefore narrowed to the projects
 * that researcher leads: those are the projects the payload attributes to
 * them by `leadIds`, and they are the ones the reader can see. On one's own
 * profile the whole list is shown — the projects led plus the ones joined.
 */
export function useProfileProjects({
  userId,
  isOwner = false,
  enabled = true,
}: {
  userId?: string;
  isOwner?: boolean;
  enabled?: boolean;
}) {
  const ledQuery = useProjectsControllerFindAll(
    { relation: 'LEAD', page: 1, limit: 50 },
    {
      query: {
        enabled,
        staleTime: 60 * 1000,
      },
    },
  );

  const memberQuery = useProjectsControllerFindAll(
    { relation: 'MEMBER', page: 1, limit: 50 },
    {
      query: {
        enabled,
        staleTime: 60 * 1000,
      },
    },
  );

  const projectsLed: ResearchProjectResponseDto[] = ledQuery.data?.items ?? [];
  const projectsMember: ResearchProjectResponseDto[] =
    memberQuery.data?.items ?? [];

  // A project the caller leads is also one they belong to, so the led
  // projects are taken out of the member list to avoid duplicates.
  const ledIds = new Set(projectsLed.map((project) => project.id));
  const memberOnlyProjects = projectsMember.filter(
    (project) => !ledIds.has(project.id),
  );

  const ownProjects = [...projectsLed, ...memberOnlyProjects];

  /*
   * Another researcher's profile shows the projects they lead. The
   * membership list cannot be read for them, so a project they merely
   * belong to is left out rather than guessed at.
   *
   * Leadership lives in the membership table, so the project states every
   * leader it has — the reader is one of them or not.
   */
  const allProjects = isOwner
    ? ownProjects
    : ownProjects.filter((project) => project.leadIds.includes(userId ?? ''));

  const isLoading =
    (ledQuery.isPending && ledQuery.fetchStatus !== 'idle') ||
    (memberQuery.isPending && memberQuery.fetchStatus !== 'idle');
  const isFetching = ledQuery.isFetching || memberQuery.isFetching;
  const isFailed = ledQuery.isError || memberQuery.isError;

  return {
    allProjects,
    projectsLed,
    memberOnlyProjects,
    isLoading,
    isFetching,
    isFailed,
    refetch: () => {
      void ledQuery.refetch();
      void memberQuery.refetch();
    },
  };
}
