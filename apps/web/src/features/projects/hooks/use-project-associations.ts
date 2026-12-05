'use client';

import {
  useGroupDirectionsControllerList,
  useGroupsControllerFindOne,
} from '@/lib/api';

/**
 * The names behind a project's two foreign keys.
 *
 * A project points at a group and at a research direction, but it
 * carries only their ids — the names live with the entities that own
 * them. This hook reads them back, so a screen can say *which* group a
 * project belongs to instead of printing a uuid.
 *
 * The reads are lazy: a standalone project has neither a group nor a
 * direction, and a project with only one of them only fetches that one.
 *
 * @param groupId The group the project belongs to, if any.
 * @param directionId The research direction the project follows, if any.
 */
export function useProjectAssociations(
  groupId: string | null,
  directionId: string | null,
) {
  const groupQuery = useGroupsControllerFindOne(groupId ?? '', {
    query: { enabled: Boolean(groupId) },
  });

  /*
   * A direction has no screen of its own — it is listed under its
   * group — so the direction's title is read from the group's list.
   */
  const directionsQuery = useGroupDirectionsControllerList(
    groupId ?? '',
    { page: 1, limit: 100 },
    { query: { enabled: Boolean(groupId) } },
  );

  const direction = directionId
    ? (directionsQuery.data?.items ?? []).find(
        (item) => item.id === directionId,
      )
    : undefined;

  return {
    /** The name of the group the project belongs to. */
    groupName: groupQuery.data?.name ?? null,
    /** The title of the research direction the project follows. */
    directionTitle: direction?.title ?? null,
    /** Whether the names are still on their way. */
    isLoading:
      (Boolean(groupId) &&
        groupQuery.isPending &&
        groupQuery.fetchStatus !== 'idle') ||
      (Boolean(directionId) &&
        Boolean(groupId) &&
        directionsQuery.isPending &&
        directionsQuery.fetchStatus !== 'idle'),
    /** Whether a read of the names failed. */
    isFailed:
      (Boolean(groupId) && groupQuery.isError) ||
      (Boolean(directionId) && Boolean(groupId) && directionsQuery.isError),
  };
}
