import { describe, expect, it } from 'vitest';
import { projectPermissions, type Project } from './types';

const project: Project = {
  id: 'project',
  code: 'PRJ',
  title: 'Federated learning for clinical imaging',
  description: null,
  projectType: 'UNIVERSITY_GRANT',
  groupId: null,
  directionId: null,
  leadId: 'lead',
  leadName: 'Nguyen Van A',
  leadIds: ['lead'],
  groupName: null,
  status: 'IN_PROGRESS',
  fundingSource: null,
  budgetAmount: null,
  startDate: null,
  endDate: null,
  memberCount: 3,
  archivedAt: null,
};

describe('project hub management visibility', () => {
  it('gives the lead every capability the backend grants it', () => {
    expect(projectPermissions({ ...project, isCallerLead: true })).toEqual({
      isLead: true,
      canManageMembers: true,
      canManageMilestones: true,
      canEditMilestones: true,
    });
  });

  it('keeps a member read-only', () => {
    expect(projectPermissions({ ...project, isCallerLead: false })).toEqual({
      isLead: false,
      canManageMembers: false,
      canManageMilestones: false,
      canEditMilestones: true,
    });
  });

  it('treats a payload without the flag as a member rather than as a lead', () => {
    // The backend states the capability. A payload that does not state it
    // is not a lead's payload, so the client does not assume one.
    expect(projectPermissions(project).isLead).toBe(false);
  });
});
