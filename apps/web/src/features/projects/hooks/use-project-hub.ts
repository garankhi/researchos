'use client';

import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import {
  projectMembersControllerAdd,
  projectMembersControllerFindAll,
  projectMembersControllerRemove,
  projectMembersControllerUpdate,
  projectMilestonesControllerCreate,
  projectMilestonesControllerFindAll,
  projectMilestonesControllerMove,
  projectMilestonesControllerRemove,
  projectMilestonesControllerUpdate,
  projectsControllerArchive,
  projectsControllerFindOne,
  projectsControllerUpdate,
  outputsControllerFindAll,
  getProjectMilestonesControllerFindAllQueryKey,
  getProjectsControllerFindOneQueryKey,
  getProjectMembersControllerFindAllQueryKey,
} from '@/lib/api';
import type { UpdateResearchProjectDto } from '@/lib/api/models';
import {
  asApiId,
  projectPermissions,
  toMilestone,
  toProject,
  PROJECT_STAGES,
  type Project,
  type ProjectHealth,
  type ProjectMember,
  type ProjectMilestone,
  type ProjectStage,
} from '../types';

/**
 * The project's own reads.
 *
 * The board, the roster and the project record are three separate
 * resources, and the board is the one that has to be ready before the
 * screen is useful — so each one is its own query.
 */
export function useProjectHub(projectId: string) {
  const project = useQuery({
    queryKey: getProjectsControllerFindOneQueryKey(projectId),
    // The payload is mapped onto the feature's own shape as it arrives,
    // so the cache holds the feature's shape and an optimistic write is
    // the same shape as a fetched one.
    queryFn: async ({ signal }) =>
      toProject(await projectsControllerFindOne(projectId, undefined, signal)),
    enabled: Boolean(projectId),
  });

  const members = useQuery({
    queryKey: getProjectMembersControllerFindAllQueryKey(projectId),
    queryFn: ({ signal }) =>
      projectMembersControllerFindAll(projectId, undefined, signal),
    enabled: Boolean(projectId && project.data),
  });

  const milestones = useQuery({
    queryKey: getProjectMilestonesControllerFindAllQueryKey(projectId),
    queryFn: async ({ signal }) =>
      (
        await projectMilestonesControllerFindAll(projectId, undefined, signal)
      ).map(toMilestone),
    enabled: Boolean(projectId && project.data),
  });

  /**
   * The works posted into the project.
   *
   * The outputs endpoint has no project filter — it filters by owner, by
   * group and by author. A project work carries the project in
   * `scopeProjectId`, and a project always sits in a group, so the read
   * asks for the group's works and keeps the ones whose scope names this
   * project. A standalone project has no group to ask for, and the tab
   * says so rather than showing the group's works as if they were the
   * project's.
   */
  const groupId = project.data?.groupId ?? null;
  const outputs = useQuery({
    queryKey: ['/outputs', { groupId, projectId }],
    queryFn: ({ signal }) =>
      outputsControllerFindAll(
        { limit: 50, page: 1, ...(groupId ? { groupId } : {}) },
        undefined,
        signal,
      ),
    enabled: Boolean(groupId && project.data),
  });

  const permissions = project.data ? projectPermissions(project.data) : null;

  return {
    project,
    members,
    milestones,
    outputs,
    permissions,
    /**
     * The works whose scope names this project.
     *
     * The filter is client-side because the endpoint cannot express it.
     */
    projectOutputs:
      outputs.data?.items.filter(
        (output) =>
          typeof output.scopeProjectId === 'string' &&
          output.scopeProjectId === projectId,
      ) ?? [],
  };
}

/**
 * The board's columns.
 *
 * The board renders all eight stages in pipeline order, whether or not a
 * stage holds a card, so the pipeline reads as a pipeline rather than as
 * a list of whatever happens to be there.
 */
export function groupMilestonesByStage(
  milestones: ProjectMilestone[],
): Record<ProjectStage, ProjectMilestone[]> {
  const columns = Object.fromEntries(
    PROJECT_STAGES.map((stage) => [stage, [] as ProjectMilestone[]]),
  ) as Record<ProjectStage, ProjectMilestone[]>;

  for (const milestone of milestones) {
    columns[milestone.stage]?.push(milestone);
  }

  for (const stage of PROJECT_STAGES) {
    columns[stage].sort((a, b) => a.position - b.position);
  }

  return columns;
}

/**
 * The stage a stage may advance to.
 *
 * A milestone advances one column at a time and never moves backwards —
 * that is the server's rule, and the keyboard action follows it so the
 * button never offers a move the API would refuse.
 */
export function nextStage(stage: ProjectStage): ProjectStage | null {
  const index = PROJECT_STAGES.indexOf(stage);
  if (index < 0 || index >= PROJECT_STAGES.length - 1) return null;
  return PROJECT_STAGES[index + 1];
}

/**
 * The move that the cache applies first.
 *
 * The board's card list lives in the query cache, so the optimistic move
 * is a cache write: the card changes column immediately, and the request
 * follows. A failed move is reverted from the snapshot the caller keeps.
 */
export function applyStageMove(
  milestones: ProjectMilestone[],
  milestoneId: string,
  stage: ProjectStage,
  position: number,
): ProjectMilestone[] {
  const moved = milestones.find((milestone) => milestone.id === milestoneId);
  const source = moved?.stage ?? null;

  return milestones.map((milestone) => {
    if (milestone.id === milestoneId) {
      return { ...milestone, stage, position };
    }
    if (milestone.stage === stage) {
      // The card takes a slot in the target column, so the cards behind
      // it move up by one. This holds for a reorder inside a column too.
      return milestone.position >= position
        ? { ...milestone, position: milestone.position + 1 }
        : milestone;
    }
    if (milestone.stage === source && source !== stage) {
      // The column the card left closes the gap behind it.
      return { ...milestone, position: milestone.position - 1 };
    }
    return milestone;
  });
}

/**
 * A mutation on the project, with the project's queries refreshed after.
 *
 * The refresh is a narrow one: only the project's own queries are
 * invalidated, so a member change does not refetch the whole home feed.
 */
export function useProjectMutation<T>(
  projectId: string,
  mutationFn: (values: T) => Promise<unknown>,
) {
  const client = useQueryClient();
  const { showSnackbar } = useSnackbar();
  const t = useTranslations('projects');

  return useMutation({
    mutationFn,
    onSuccess: async () => {
      await invalidateProject(client, projectId);
      showSnackbar({ message: t('saved'), severity: 'success' });
    },
  });
}

/** Refetches everything the project screen shows. */
export async function invalidateProject(
  client: QueryClient,
  projectId: string,
) {
  await Promise.all([
    client.invalidateQueries({
      queryKey: getProjectsControllerFindOneQueryKey(projectId),
    }),
    client.invalidateQueries({
      queryKey: getProjectMembersControllerFindAllQueryKey(projectId),
    }),
    client.invalidateQueries({
      queryKey: getProjectMilestonesControllerFindAllQueryKey(projectId),
    }),
  ]);
}

/**
 * The member mutations.
 *
 * The lead only: the backend refuses the write for anybody else, and the
 * client hides the affordance rather than offering a button that fails.
 */
export function useProjectMemberMutations(projectId: string) {
  const add = useProjectMutation(
    projectId,
    (values: {
      userId: string;
      role: ProjectMember['role'];
      membershipRole?: ProjectMember['membershipRole'];
    }) => projectMembersControllerAdd(projectId, values),
  );
  const update = useProjectMutation(
    projectId,
    (values: {
      userId: string;
      role: ProjectMember['role'];
      membershipRole?: ProjectMember['membershipRole'];
    }) =>
      projectMembersControllerUpdate(projectId, values.userId, {
        role: values.role,
        ...(values.membershipRole !== undefined
          ? { membershipRole: values.membershipRole }
          : {}),
      }),
  );
  const remove = useProjectMutation(projectId, (values: { userId: string }) =>
    projectMembersControllerRemove(projectId, values.userId),
  );
  return { add, update, remove };
}

/**
 * The milestone mutations.
 *
 * The move is separate from the rest, because it is the only one the
 * board applies optimistically and the only one whose failure has to be
 * shown next to the board rather than in a snackbar.
 */
export function useProjectMilestoneMutations(projectId: string) {
  const create = useProjectMutation(
    projectId,
    (values: {
      title: string;
      dueDate: string;
      stage: ProjectStage;
      status?: ProjectHealth;
      ownerId?: string | null;
      notes?: string | null;
    }) =>
      projectMilestonesControllerCreate(projectId, {
        ...values,
        ownerId: asApiId(values.ownerId ?? null),
      }),
  );
  const update = useProjectMutation(
    projectId,
    (values: {
      milestoneId: string;
      title?: string;
      dueDate?: string;
      status?: ProjectHealth;
      ownerId?: string | null;
      notes?: string | null;
    }) =>
      projectMilestonesControllerUpdate(projectId, values.milestoneId, {
        ...(values.title !== undefined ? { title: values.title } : {}),
        ...(values.dueDate !== undefined ? { dueDate: values.dueDate } : {}),
        ...(values.status !== undefined ? { status: values.status } : {}),
        ...(values.ownerId !== undefined
          ? { ownerId: asApiId(values.ownerId) }
          : {}),
        ...(values.notes !== undefined ? { notes: values.notes } : {}),
      }),
  );
  const remove = useProjectMutation(
    projectId,
    (values: { milestoneId: string }) =>
      projectMilestonesControllerRemove(projectId, values.milestoneId),
  );
  return { create, update, remove };
}

/**
 * The move mutation.
 *
 * It carries no success snackbar of its own: the board owns the outcome,
 * and a failed move is a state next to the board rather than a toast
 * that disappears before it is read.
 */
export function useProjectMilestoneMove(projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (values: {
      milestoneId: string;
      stage: ProjectStage;
      position: number;
    }) =>
      projectMilestonesControllerMove(projectId, values.milestoneId, {
        stage: values.stage,
        position: values.position,
      }),
    onSuccess: async () => {
      await client.invalidateQueries({
        queryKey: getProjectMilestonesControllerFindAllQueryKey(projectId),
      });
    },
  });
}

/** The project's own edit and archive actions. */
export function useProjectRecordMutations(projectId: string) {
  const update = useProjectMutation(
    projectId,
    (values: {
      title: string;
      code?: string | null;
      projectType?: Project['projectType'];
      groupId?: string | null;
      directionId?: string | null;
      description?: string | null;
      fundingSource?: string | null;
      budgetAmount?: number | null;
      startDate?: string | null;
      endDate?: string | null;
      status?: Project['status'];
    }) =>
      projectsControllerUpdate(projectId, {
        title: values.title,
        ...(values.code !== undefined ? { code: values.code } : {}),
        ...(values.projectType !== undefined
          ? { projectType: values.projectType }
          : {}),
        ...(values.groupId !== undefined ? { groupId: values.groupId } : {}),
        ...(values.directionId !== undefined
          ? { directionId: values.directionId }
          : {}),
        ...(values.description !== undefined
          ? { description: values.description }
          : {}),
        ...(values.fundingSource !== undefined
          ? { fundingSource: values.fundingSource }
          : {}),
        ...(values.budgetAmount !== undefined
          ? { budgetAmount: values.budgetAmount }
          : {}),
        ...(values.startDate !== undefined
          ? { startDate: values.startDate }
          : {}),
        ...(values.endDate !== undefined ? { endDate: values.endDate } : {}),
        ...(values.status !== undefined ? { status: values.status } : {}),
        // The generated model types a nullable uuid and a nullable number
        // as open objects, because the OpenAPI document describes them
        // that way. The API takes the plain values, so the payload is cast
        // once, here, instead of in every field.
      } as unknown as UpdateResearchProjectDto),
  );
  const archive = useProjectMutation(projectId, () =>
    projectsControllerArchive(projectId),
  );
  return { update, archive };
}
