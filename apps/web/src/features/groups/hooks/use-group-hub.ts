'use client';

import { useState } from 'react';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useCurrentUser } from '@/features/identity';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import {
  groupsControllerFindOne,
  groupMembersControllerFindAll,
  groupDirectionsControllerList,
  groupOutputLinksControllerList,
  opportunitiesControllerFindAll,
  applicationsControllerForGroup,
  projectsControllerFindAll,
  getDiscoveryControllerSearchQueryKey,
  getDiscoveryControllerCountsQueryKey,
} from '@/lib/api';
import { toProject } from '@/features/projects';
import { groupPermissions, type GroupTab } from '../types';

export function useHubCollection<T>(
  key: readonly unknown[],
  enabled: boolean,
  read: (
    page: number,
    signal: AbortSignal,
  ) => Promise<{ items: T[]; meta: { hasNextPage: boolean; page: number } }>,
) {
  const query = useInfiniteQuery({
    queryKey: key,
    enabled,
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) => read(pageParam, signal),
    getNextPageParam: (page) =>
      page.meta.hasNextPage ? page.meta.page + 1 : undefined,
  });
  return { ...query, data: query.data?.pages.flatMap((page) => page.items) };
}

export type HubCollection<T> = {
  data?: T[];
  isPending: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
  fetchNextPage?: () => unknown;
};

export type HubArchive<T> = {
  /** Whether the archive dialog is open. */
  showing: boolean;
  /** Opens or closes the archive dialog. */
  toggle: () => void;
  /** Closes the archive dialog. */
  close: () => void;
  /** The archived list, read inside the archive dialog. */
  query: HubCollection<T>;
};

export function useGroupArchiveViews(
  groupId: string,
  activeTab: GroupTab,
  canManageGroup: boolean,
  canManageOpportunities: boolean,
) {
  const user = useCurrentUser();
  const key = ['group-hub', user?.id, groupId];
  const [open, setOpen] = useState({
    members: false,
    directions: false,
    opportunities: false,
  });
  const members = useHubCollection(
    [...key, 'members', 'archived'],
    Boolean(user && canManageGroup && activeTab === 'members' && open.members),
    (page, signal) =>
      groupMembersControllerFindAll(
        groupId,
        { page, limit: 20, archived: 'true' },
        undefined,
        signal,
      ),
  );
  const directions = useHubCollection(
    [...key, 'directions', 'archived'],
    Boolean(
      user && canManageGroup && activeTab === 'directions' && open.directions,
    ),
    (page, signal) =>
      groupDirectionsControllerList(
        groupId,
        { page, limit: 20, archived: 'true' },
        undefined,
        signal,
      ),
  );
  const opportunities = useHubCollection(
    [...key, 'opportunities', 'archived'],
    Boolean(
      user &&
      canManageOpportunities &&
      activeTab === 'opportunities' &&
      open.opportunities,
    ),
    (page, signal) =>
      opportunitiesControllerFindAll(
        { groupId, page, limit: 20, archived: 'true' },
        undefined,
        signal,
      ),
  );

  function view<T>(
    tab: keyof typeof open,
    allowed: boolean,
    query: HubArchive<T>['query'],
  ): HubArchive<T> | undefined {
    if (!allowed) return undefined;
    return {
      showing: open[tab],
      toggle: () => setOpen((state) => ({ ...state, [tab]: !state[tab] })),
      close: () => setOpen((state) => ({ ...state, [tab]: false })),
      query,
    };
  }

  return {
    members: view('members', canManageGroup, members),
    directions: view('directions', canManageGroup, directions),
    opportunities: view('opportunities', canManageOpportunities, opportunities),
  };
}

export function useGroupHub(groupId: string) {
  const user = useCurrentUser();
  const key = ['group-hub', user?.id, groupId];
  const group = useQuery({
    queryKey: [...key, 'info'],
    queryFn: ({ signal }) =>
      groupsControllerFindOne(groupId, undefined, signal),
    enabled: Boolean(groupId && user),
  });
  const enabled = Boolean(group.data && user);
  /*
   * The group's projects.
   *
   * They are read from the projects endpoint rather than from the group's
   * own hub, so the list follows the projects endpoint's own visibility
   * rules. The read is paginated like the others, so the section can
   * offer a *Load more* the way the members and directions sections do.
   */
  const projects = useHubCollection(
    [...key, 'projects'],
    enabled,
    async (page, signal) => {
      const response = await projectsControllerFindAll(
        { groupId, page, limit: 20 },
        undefined,
        signal,
      );
      /*
       * The payload is mapped onto the feature's own shape as it
       * arrives, so the ids are ids rather than the open objects the
       * generated models type them as.
       */
      return {
        items: response.items.map(toProject),
        meta: response.meta,
      };
    },
  );
  const members = useHubCollection(
    [...key, 'members'],
    enabled,
    (page, signal) =>
      groupMembersControllerFindAll(
        groupId,
        { page, limit: 20 },
        undefined,
        signal,
      ),
  );
  const permissions =
    group.data && user ? groupPermissions(group.data, user) : null;
  const directions = useHubCollection(
    [...key, 'directions'],
    enabled,
    (page, signal) =>
      groupDirectionsControllerList(
        groupId,
        { page, limit: 20 },
        undefined,
        signal,
      ),
  );
  const outputs = useHubCollection(
    [...key, 'outputs', 'ACCEPTED'],
    enabled,
    (page, signal) =>
      groupOutputLinksControllerList(
        groupId,
        { page, limit: 20, status: 'ACCEPTED' },
        undefined,
        signal,
      ),
  );
  const pendingOutputs = useHubCollection(
    [...key, 'outputs', 'PENDING'],
    enabled && Boolean(permissions?.manageOutputs),
    (page, signal) =>
      groupOutputLinksControllerList(
        groupId,
        { page, limit: 20, status: 'PENDING' },
        undefined,
        signal,
      ),
  );
  const manageOpportunities = Boolean(permissions?.manageOpportunities);
  const opportunities = useHubCollection(
    [...key, 'opportunities', manageOpportunities],
    enabled,
    (page, signal) =>
      opportunitiesControllerFindAll(
        {
          groupId,
          page,
          limit: 20,
          archived: 'false',
          ...(!manageOpportunities ? { status: 'OPEN' as const } : {}),
        },
        undefined,
        signal,
      ),
  );
  const applications = useHubCollection(
    [...key, 'applications'],
    enabled && manageOpportunities,
    (page, signal) =>
      applicationsControllerForGroup(
        groupId,
        { page, limit: 20 },
        undefined,
        signal,
      ),
  );
  return {
    group,
    members,
    directions,
    outputs,
    pendingOutputs,
    opportunities,
    applications,
    projects,
    permissions,
  };
}

export function useHubMutation<T>(
  groupId: string,
  mutationFn: (values: T) => Promise<unknown>,
) {
  const client = useQueryClient();
  const { showSnackbar } = useSnackbar();
  const t = useTranslations('groups');
  return useMutation({
    mutationFn,
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({
          predicate: (query) =>
            query.queryKey[0] === 'group-hub' && query.queryKey[2] === groupId,
        }),
        client.invalidateQueries({
          predicate: (query) => {
            const url = query.queryKey[0];
            return (
              typeof url === 'string' &&
              (url.startsWith('/research-groups') ||
                url === '/opportunities' ||
                url.startsWith('/opportunities/') ||
                url === '/my/applications' ||
                url === getDiscoveryControllerSearchQueryKey()[0] ||
                url === getDiscoveryControllerCountsQueryKey()[0])
            );
          },
        }),
      ]);
      showSnackbar({ message: t('saved'), severity: 'success' });
    },
  });
}
