-- The milestone stage, the owner and the position (RES-215).
--
-- A milestone of a project had a title, a due date, a status and some
-- notes. It had nothing that said *where the milestone sits* in the
-- research lifecycle, nobody that was on the hook for it, and no order
-- inside its column of the board.
--
-- The stage is the missing half of the milestone.
--
-- The milestone already had a `status`, and it would have been tempting to
-- reuse it for the stage. That would be wrong. The status is the *health*
-- of the milestone, reported by the researcher: ON_TRACK, DELAYED, BLOCKED,
-- COMPLETED. The stage is *where the milestone is* in the pipeline of
-- meaning: IDEA, PROPOSAL, APPROVED, IN_PROGRESS, FINDING, OUTPUT,
-- PUBLICATION, FOLLOW_UP.
--
-- They are two axes, not one. A milestone that goes ON_TRACK -> DELAYED has
-- not advanced; it has started to slip. A milestone that goes
-- IN_PROGRESS -> FINDING has advanced but may still be ON_TRACK. Fusing the
-- two would lose one of the two facts, and the board would have to guess
-- which one a status value meant. So the stage is a new column on its own
-- axis, and `milestone_status` keeps its meaning and its place.
--
-- The lifecycle is a pipeline of meaning, not a set of parallel labels. A
-- milestone cannot be PUBLISHED without having gone through FINDING: the
-- publication is the finding, written down. So the stage advances one step
-- at a time and never moves backwards, and the database enforces it rather
-- than trusting every caller to remember.
--
-- The refusal answers SQLSTATE `23514` with a message that begins with
-- `project_milestone_stage_invalid`, which is the code the API maps the
-- failure onto. A trigger cannot name a constraint the way a CHECK can, so
-- the message is the only handle the API has, and it is machine-readable
-- on purpose.
--
-- The `owner_id` is nullable on purpose. A milestone may be unassigned:
-- nobody has to be on the hook for it yet, and forcing an owner would make
-- the early stages of a project unrecordable. The foreign key is ON DELETE
-- SET NULL, so deleting the user leaves the milestone on the board, unowned,
-- rather than deleting the milestone with it.
--
-- The `position` orders the milestones inside their stage column. It is
-- best effort and NOT unique: a reorder is a normal operation on a board,
-- and a unique index on `(project_id, stage, position)` would make a
-- reorder fight the index instead of the other way round. The readers tie
-- break on `id`, which is stable, so the board order is total even when
-- two milestones share a position.
BEGIN;

-- ---------------------------------------------------------------------------
-- The enum
-- ---------------------------------------------------------------------------

CREATE TYPE milestone_stage AS ENUM (
  'IDEA',
  'PROPOSAL',
  'APPROVED',
  'IN_PROGRESS',
  'FINDING',
  'OUTPUT',
  'PUBLICATION',
  'FOLLOW_UP'
);

-- ---------------------------------------------------------------------------
-- The columns
-- ---------------------------------------------------------------------------

ALTER TABLE "project_milestones"
  ADD COLUMN "stage" milestone_stage NOT NULL DEFAULT 'IDEA';

ALTER TABLE "project_milestones"
  ADD COLUMN "owner_id" uuid;

ALTER TABLE "project_milestones"
  ADD COLUMN "position" integer NOT NULL DEFAULT 0;

-- A deleted user leaves the milestone, unowned.
ALTER TABLE "project_milestones"
  ADD FOREIGN KEY ("owner_id") REFERENCES "users" ("id")
  ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;

-- ---------------------------------------------------------------------------
-- The indexes
-- ---------------------------------------------------------------------------

-- The whole board of a project in board order, in one query.
CREATE INDEX "idx_project_milestones_board"
  ON "project_milestones" ("project_id", "stage", "position");

-- The owner of a milestone, for the "my milestones" read.
CREATE INDEX "idx_project_milestones_owner"
  ON "project_milestones" ("owner_id");

-- ---------------------------------------------------------------------------
-- The stage guard
-- ---------------------------------------------------------------------------

CREATE FUNCTION guard_milestone_stage() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE old_rank integer; new_rank integer;
BEGIN
 IF NEW.stage IS NOT DISTINCT FROM OLD.stage THEN RETURN NEW; END IF;
 -- The ordinal of the stage in the enum is the position in the pipeline.
 -- `enum_range` yields the values in that order, so the position in the
 -- array is the rank.
 old_rank := array_position(enum_range(NULL::milestone_stage), OLD.stage);
 new_rank := array_position(enum_range(NULL::milestone_stage), NEW.stage);
 IF new_rank < old_rank OR new_rank > old_rank + 1 THEN
   RAISE EXCEPTION 'project_milestone_stage_invalid: a milestone stage advances one step at a time and never moves backwards' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;

CREATE TRIGGER guard_milestone_stage BEFORE UPDATE OF stage ON project_milestones
  FOR EACH ROW EXECUTE FUNCTION guard_milestone_stage();

-- ---------------------------------------------------------------------------
-- The comments that say what the new columns mean
-- ---------------------------------------------------------------------------

COMMENT ON COLUMN "project_milestones"."stage" IS 'Where the milestone sits in the research lifecycle. It is a different axis from the status: the status is the health of the milestone, the stage is its position in the pipeline.';

COMMENT ON COLUMN "project_milestones"."owner_id" IS 'The person responsible for the milestone. Nullable: an unassigned milestone is legitimate, and a deleted user leaves the milestone unowned.';

COMMENT ON COLUMN "project_milestones"."position" IS 'The order of the milestone inside its stage column. Best effort and not unique; the readers tie break on id.';

-- The `touch_updated_at` trigger already covers `project_milestones`, so a
-- stage change moves `updated_at` on its own. It fires on every update of
-- the row, not only on a stage change, which is what the board wants: the
-- ordering of a milestone changes when it is moved, and the move has to
-- show up in the "recently changed" read.

COMMIT;
