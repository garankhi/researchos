import { describe, expect, it } from 'vitest';
import {
  applyStageMove,
  groupMilestonesByStage,
  nextStage,
} from './use-project-hub';
import { PROJECT_STAGES, type ProjectMilestone } from '../types';

function milestone(
  id: string,
  stage: ProjectMilestone['stage'],
  position: number,
): ProjectMilestone {
  return {
    id,
    projectId: 'project',
    title: id,
    dueDate: '2026-12-31',
    notes: null,
    stage,
    status: 'ON_TRACK',
    ownerId: null,
    position,
  };
}

describe('the board columns', () => {
  it('holds every stage of the pipeline, in order, even when a stage is empty', () => {
    const columns = groupMilestonesByStage([]);
    expect(Object.keys(columns)).toEqual([...PROJECT_STAGES]);
  });

  it('sorts the cards of a column by their slot', () => {
    const columns = groupMilestonesByStage([
      milestone('b', 'IDEA', 1),
      milestone('a', 'IDEA', 0),
    ]);
    expect(columns.IDEA.map((row) => row.id)).toEqual(['a', 'b']);
  });
});

describe('the stage a milestone may advance to', () => {
  it('advances one stage at a time', () => {
    expect(nextStage('IDEA')).toBe('PROPOSAL');
    expect(nextStage('IN_PROGRESS')).toBe('FINDING');
  });

  it('has no stage after the last one', () => {
    expect(nextStage('FOLLOW_UP')).toBeNull();
  });
});

describe('the optimistic move', () => {
  it('puts the card into the target column at the requested slot', () => {
    const milestones = [
      milestone('a', 'IDEA', 0),
      milestone('b', 'IDEA', 1),
      milestone('c', 'PROPOSAL', 0),
    ];
    const moved = applyStageMove(milestones, 'a', 'PROPOSAL', 1);

    const a = moved.find((row) => row.id === 'a');
    expect(a?.stage).toBe('PROPOSAL');
    expect(a?.position).toBe(1);
  });

  it('closes the gap the card leaves behind', () => {
    const milestones = [milestone('a', 'IDEA', 0), milestone('b', 'IDEA', 1)];
    const moved = applyStageMove(milestones, 'a', 'PROPOSAL', 0);

    expect(moved.find((row) => row.id === 'b')?.position).toBe(0);
  });

  it('pushes the cards behind the target slot down by one', () => {
    const milestones = [
      milestone('a', 'IDEA', 0),
      milestone('c', 'PROPOSAL', 0),
      milestone('d', 'PROPOSAL', 1),
    ];
    const moved = applyStageMove(milestones, 'a', 'PROPOSAL', 0);

    expect(moved.find((row) => row.id === 'c')?.position).toBe(1);
    expect(moved.find((row) => row.id === 'd')?.position).toBe(2);
  });

  it('leaves the other columns alone', () => {
    const milestones = [
      milestone('a', 'IDEA', 0),
      milestone('z', 'FINDING', 0),
    ];
    const moved = applyStageMove(milestones, 'a', 'PROPOSAL', 0);

    expect(moved.find((row) => row.id === 'z')?.position).toBe(0);
  });

  it('reorders a card inside its own column', () => {
    const milestones = [
      milestone('a', 'IDEA', 0),
      milestone('b', 'IDEA', 1),
      milestone('c', 'IDEA', 2),
    ];
    const moved = applyStageMove(milestones, 'c', 'IDEA', 0);

    expect(moved.find((row) => row.id === 'c')?.position).toBe(0);
    expect(moved.find((row) => row.id === 'a')?.position).toBe(1);
    expect(moved.find((row) => row.id === 'b')?.position).toBe(2);
  });
});
