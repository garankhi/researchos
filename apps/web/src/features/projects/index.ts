/**
 * Projects feature — public entry point.
 *
 * This barrel is the only import surface other modules should use.
 */

export { ProjectHub } from './components/project-hub';
export { CreateProjectButton } from './components/create-project-button';
export { CreateProjectFlow } from './components/create-project-flow';
export { ProjectShell } from './components/project-shell';
export { ProjectBoard } from './components/project-board';
export { ProjectBoardColumn } from './components/project-board-column';
export { ProjectMilestoneCard } from './components/project-milestone-card';
export { ProjectMembers } from './components/project-members';
export { ProjectOutputs } from './components/project-outputs';
export { ProjectDetails } from './components/project-details';
export { ProjectSidebar } from './components/project-sidebar';
export { ProjectCard } from './components/project-card';
export type { ProjectCardProps } from './components/project-card';
export { ProjectHubSkeleton } from './components/project-skeletons';
export { ProjectBoardSkeleton } from './components/project-skeletons';
export { useProjectHub } from './hooks/use-project-hub';
export { useProjectAssociations } from './hooks/use-project-associations';
export {
  PROJECT_HEALTHS,
  PROJECT_MEMBER_ROLES,
  PROJECT_STAGES,
  PROJECT_STATUSES,
  PROJECT_TYPES,
  projectPermissions,
  toProject,
} from './types';
export type {
  Project,
  ProjectHealth,
  ProjectMember,
  ProjectMemberRole,
  ProjectMilestone,
  ProjectStage,
  ProjectStatus,
  ProjectTab,
  ProjectType,
} from './types';
