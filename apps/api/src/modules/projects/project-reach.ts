import { Prisma, ProjectMemberRole } from '@researchos/database';

/**
 * The part of the Prisma client the reach helper needs.
 *
 * The helper is called from inside and outside a transaction, so it takes
 * the client it is given rather than constructing one.
 */
export type ReachClient = {
  $queryRaw: <T = unknown>(
    query: TemplateStringsArray | Prisma.Sql,
    ...values: unknown[]
  ) => Promise<T>;
};

/**
 * How a caller reaches a project.
 *
 * The three ways are the whole model: the project lead, a member of the
 * project, and a member of the group that owns it.
 */
export interface ProjectReach {
  /** The project exists. */
  projectExists: boolean;
  /** The caller leads the project. */
  isLead: boolean;
  /** The caller is a row on the project's membership table. */
  isMember: boolean;
  /** The caller is a member of the group that owns the project. */
  isGroupMember: boolean;
  /** The caller reaches the project by any of the three ways. */
  canReach: boolean;
}

/**
 * Decides whether a caller reaches a project.
 *
 * A project is a container of its own, so the project page and the works
 * posted into it have to agree on who may see it. That agreement is the
 * point of this helper: it lives in one place, and the project list, the
 * project detail, the members and the milestones all read it — as does
 * the output scope check, which uses exactly the same triple.
 *
 * The three ways are:
 *
 * - the caller **leads** the project — a `project_members` row whose
 *   `membership_role` is `PROJECT_LEADER`;
 * - the caller is a **`project_members` row** on it;
 * - the caller is a **member of the group** that owns it, because a
 *   project post belongs to the whole group and the group leads manage it
 *   too.
 *
 * The rule is written as SQL rather than as three Prisma lookups so it
 * costs one round trip and so the database decides the answer, exactly
 * as it does for the output scope.
 */
export async function resolveProjectReach(
  client: ReachClient,
  projectId: string,
  callerId: string,
): Promise<ProjectReach> {
  const [row] = await client.$queryRaw<
    {
      project_exists: boolean;
      is_lead: boolean;
      is_member: boolean;
      is_group_member: boolean;
    }[]
  >`
    SELECT
      TRUE AS project_exists,
      EXISTS (
        SELECT 1 FROM project_members pm
        WHERE pm.project_id = p.id
          AND pm.user_id = ${callerId}::uuid
          AND pm.membership_role = 'PROJECT_LEADER'::project_member_role
      ) AS is_lead,
      EXISTS (
        SELECT 1 FROM project_members pm
        WHERE pm.project_id = p.id AND pm.user_id = ${callerId}::uuid
      ) AS is_member,
      (
        p.group_id IS NOT NULL
        AND is_group_member(${callerId}::uuid, p.group_id)
      ) AS is_group_member
    FROM research_projects p
    WHERE p.id = ${projectId}::uuid
  `;

  const isLead = row?.is_lead === true;
  const isMember = row?.is_member === true;
  const isGroupMember = row?.is_group_member === true;

  return {
    projectExists: row !== undefined,
    isLead,
    isMember,
    isGroupMember,
    canReach: isLead || isMember || isGroupMember,
  };
}

/**
 * The reach clause every project list shares.
 *
 * It is the same triple as `resolveProjectReach`, expressed as a filter so
 * a list query can narrow to the projects the caller may see without
 * reading the rows one by one.
 *
 * The group clause mirrors the database's `is_group_member` exactly: the
 * owning group has to be active, and the caller reaches it through an
 * active membership row. A group leader is a membership row too, so the
 * one clause covers both. It is spelled out rather than delegated because
 * Prisma cannot call a database function in a filter, and a different
 * rule here would mean a project the caller may open is missing from
 * their list.
 */
export function reachableProjectsWhere(
  callerId: string,
): Prisma.research_projectsWhereInput {
  return {
    OR: [
      {
        project_members: {
          some: {
            user_id: callerId,
            membership_role: ProjectMemberRole.PROJECT_LEADER,
          },
        },
      },
      { project_members: { some: { user_id: callerId } } },
      {
        research_groups: {
          is: {
            is_active: true,
            archived_at: null,
            group_members: {
              some: { user_id: callerId, archived_at: null },
            },
          },
        },
      },
    ],
  };
}
