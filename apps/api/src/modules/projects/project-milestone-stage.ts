import { MilestoneStage } from '@researchos/database';

/**
 * The ordinal of a stage in the pipeline.
 *
 * The enum's declaration order *is* the pipeline: IDEA comes before
 * PROPOSAL, PROPOSAL before APPROVED, and so on. Reading the rank off
 * `Object.values` keeps the rule in step with the enum — adding a stage
 * to the database moves the pipeline without touching this file.
 */
const STAGE_RANKS: Record<MilestoneStage, number> = Object.values(
  MilestoneStage,
).reduce<Record<MilestoneStage, number>>(
  (ranks, stage, index) => {
    ranks[stage] = index;

    return ranks;
  },
  {} as Record<MilestoneStage, number>,
);

/**
 * The stage rank of a stage.
 *
 * The enum is the source of truth, so a stage the server does not know
 * cannot reach this function: the DTO validates it before the service
 * does.
 */
export function stageRank(stage: MilestoneStage): number {
  return STAGE_RANKS[stage];
}

/**
 * How far a stage may move in one step.
 *
 * A milestone advances one column at a time. It may stay where it is, it
 * may move to the next column, and it may never move backwards — a
 * milestone that has been reported on does not become un-reported.
 *
 * This is the first rule to relax if researchers find it too rigid: it
 * lives in one place so that loosening it is a single edit rather than a
 * hunt through the service.
 */
export const MAX_STAGE_ADVANCE = 1;

/**
 * Whether a stage change is allowed.
 *
 * A move that skips a column or goes backwards is refused. The database
 * enforces the same rule through a trigger that raises `23514`, so this
 * check and the trigger have to agree: the API rejects the move with a
 * readable code, and the trigger is the backstop for a write that
 * bypasses the API.
 */
export function isStageChangeAllowed(
  from: MilestoneStage,
  to: MilestoneStage,
): boolean {
  const delta = stageRank(to) - stageRank(from);

  return delta >= 0 && delta <= MAX_STAGE_ADVANCE;
}
