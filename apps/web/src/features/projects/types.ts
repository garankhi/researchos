import type {
  ResearchProjectResponseDto,
  ProjectMemberResponseDto,
  ProjectMilestoneResponseDto,
} from '@/lib/api/models';
/*
 * The generated enums are imported as values, because a feature that
 * enumerates them needs the runtime constants — `Object.values` on them
 * is what keeps the frontend's copy of the vocabulary from drifting away
 * from the API's.
 */
import {
  ProjectMemberResponseDtoMembershipRole,
  ProjectMemberResponseDtoRole,
  ProjectMilestoneResponseDtoStage,
  ProjectMilestoneResponseDtoStatus,
  ResearchProjectResponseDtoProjectType,
  ResearchProjectResponseDtoStatus,
} from '@/lib/api/models';

/**
 * The generated model types a nullable uuid as an open object, because the
 * OpenAPI document describes it as `type: 'object'` with a `uuid` format.
 * The API sends a string, so the feature narrows the field back to the
 * string it is. The narrowing happens once, here, so the rest of the
 * feature reads the ids as ids.
 */
function readId(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/** Casts a string into the open-object shape the generated models use. */
export function asApiId(
  value: string | null,
): { [key: string]: unknown } | null {
  if (value === null) return null;
  return value as unknown as { [key: string]: unknown };
}

export type Project = Omit<
  ResearchProjectResponseDto,
  'groupId' | 'directionId'
> & {
  /** The group the project belongs to. Null for a standalone project. */
  groupId: string | null;
  /** The research direction the project follows. */
  directionId: string | null;
};

export type ProjectMember = ProjectMemberResponseDto;
export type ProjectMilestone = Omit<ProjectMilestoneResponseDto, 'ownerId'> & {
  /** The person responsible for the milestone. Null when it is unowned. */
  ownerId: string | null;
};
export type ProjectType = ResearchProjectResponseDtoProjectType;
export type ProjectStatus = ResearchProjectResponseDtoStatus;
export type ProjectMemberRole = ProjectMemberResponseDtoRole;
export type ProjectMembershipRole = ProjectMemberResponseDtoMembershipRole;
export type ProjectStage = ProjectMilestoneResponseDtoStage;
export type ProjectHealth = ProjectMilestoneResponseDtoStatus;

/** The tabs of the project workspace, in the order they appear. */
export type ProjectTab = 'board' | 'members' | 'outputs' | 'details';

/**
 * The eight lifecycle stages, in pipeline order.
 *
 * The order is fixed: it is the research pipeline the design doc lays out,
 * not a workflow the project may rearrange. The board renders the columns
 * in this order, and a move may only advance one stage.
 *
 * The values and their order come from the generated client, and that is
 * not a coincidence: the API's stage enum *is* the pipeline — the
 * database ranks a stage by its position in that enum, so "one step
 * further along" means "one place further down this list". Reading the
 * order from the generated enum is therefore the same order the server
 * moves cards in.
 */
export const PROJECT_STAGES = Object.values(ProjectMilestoneResponseDtoStage);

/**
 * The four health states a milestone reports.
 *
 * The health is a self-report: `ON_TRACK` means nobody reported a
 * problem. No inference is involved, so the card states it plainly.
 */
export const PROJECT_HEALTHS = Object.values(ProjectMilestoneResponseDtoStatus);

/**
 * The kinds of project the platform knows.
 *
 * The list is the API's own enum, read from the generated client rather
 * than written out again here. A hand-written copy is a second source of
 * truth for the same vocabulary, and it drifts: the API renames a type
 * and the copy keeps offering the old one.
 *
 * `Object.values` keeps the literal union, so the array is still typed
 * as the generated `ProjectType` and a renamed type fails the typecheck
 * here rather than rendering as an unknown option.
 */
export const PROJECT_TYPES = Object.values(
  ResearchProjectResponseDtoProjectType,
);

/**
 * The lifecycle statuses a project may be in.
 *
 * The same reasoning as the project types: the values are the API's, read
 * from the generated client instead of copied.
 */
export const PROJECT_STATUSES = Object.values(ResearchProjectResponseDtoStatus);

/** The roles a person may play in a project. */
export const PROJECT_MEMBER_ROLES = Object.values(ProjectMemberResponseDtoRole);

/**
 * The authorities a person may hold in a project.
 *
 * Leadership lives in the membership table, so a project may have more
 * than one leader — unlike the contribution role above, which says what
 * the person *does* in the project.
 */
export const PROJECT_MEMBERSHIP_ROLES = Object.values(
  ProjectMemberResponseDtoMembershipRole,
);

/** Maps the generated project payload onto the feature's own shape. */
export function toProject(dto: ResearchProjectResponseDto): Project {
  return {
    ...dto,
    groupId: readId(dto.groupId),
    directionId: readId(dto.directionId),
  };
}

/** Maps the generated milestone payload onto the feature's own shape. */
export function toMilestone(
  dto: ProjectMilestoneResponseDto,
): ProjectMilestone {
  return {
    ...dto,
    ownerId: readId(dto.ownerId),
  };
}

/**
 * The capabilities the caller has on a project.
 *
 * The backend decides them and the payload states them: `isCallerLead`
 * is the only authority the client reads. The client never re-derives a
 * capability from the caller's role, because the rule that matters lives
 * on the server.
 */
export function projectPermissions(project: Project) {
  const lead = project.isCallerLead === true;
  return {
    /** Whether the caller leads the project. */
    isLead: lead,
    /** Whether the caller may add, re-role and remove members. */
    canManageMembers: lead,
    /** Whether the caller may add and delete milestones. */
    canManageMilestones: lead,
    /**
     * Whether the caller may edit a milestone.
     *
     * The health of a milestone is a self-report, so the server lets any
     * member of the project change one. Only adding and deleting a card
     * are the lead's, because the board is the project's own statement of
     * where it stands.
     */
    canEditMilestones: true,
  };
}
