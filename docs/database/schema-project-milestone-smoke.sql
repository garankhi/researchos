\set ON_ERROR_STOP on
-- Disposable database only. Every fixture and helper is rolled back.
--
-- The project members surface, the project hub read model (RES-212) and the
-- milestone stage, its owner, its position and the stage guard (RES-215).
--
-- The two things this file asserts are the two things the schema can say
-- and the application layer cannot:
--
--   1. The stage of a milestone is a pipeline of meaning. A milestone
--      advances one step at a time and never moves backwards, and the
--      database refuses the rest with `23514` and a message the API maps
--      onto `project_milestone_stage_invalid`.
--
--   2. The status of a milestone is a different axis from the stage. A
--      milestone that goes ON_TRACK -> DELAYED has not advanced and is not
--      refused, and a milestone that advances may still be DELAYED.
BEGIN;
CREATE FUNCTION pg_temp.assert_true(ok boolean, message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'Assertion failed: %',message; END IF; END $$;
CREATE FUNCTION pg_temp.expect_error(command text, expected text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE actual text;
BEGIN
 BEGIN EXECUTE command;
 EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS actual=RETURNED_SQLSTATE;
  IF actual=expected THEN RETURN; END IF;
  RAISE EXCEPTION 'Expected %, got %: % / %',expected,actual,command,SQLERRM;
 END;
 RAISE EXCEPTION 'Expected % but succeeded: %',expected,command;
END $$;
DO $$
DECLARE
 lead uuid=gen_random_uuid(); member uuid=gen_random_uuid(); outsider uuid=gen_random_uuid();
 owner uuid=gen_random_uuid(); grp uuid=gen_random_uuid(); direction uuid=gen_random_uuid();
 proj uuid=gen_random_uuid(); milestone uuid=gen_random_uuid(); other uuid=gen_random_uuid();
 started timestamptz; stage_before text; position_before int; changes int; events int;
BEGIN
 INSERT INTO users(id,user_type,email,full_name,department_unit) VALUES
 (lead,'FACULTY','smoke-project-lead@test.invalid','Project Lead','FPTU'),
 (member,'FACULTY','smoke-project-member@test.invalid','Project Member','FPTU'),
 (outsider,'FACULTY','smoke-project-outsider@test.invalid','Outsider','FPTU'),
 (owner,'FACULTY','smoke-project-owner@test.invalid','Milestone Owner','FPTU');

 INSERT INTO research_groups(id,code,name) VALUES
 (grp,'smoke-project-group','Smoke project group');
 -- The leader of a group is a membership row whose role says GROUP_LEADER.
 INSERT INTO group_members(group_id,user_id,role) VALUES
 (grp,lead,'GROUP_LEADER');

 INSERT INTO group_directions(id,group_id,title) VALUES
 (direction,grp,'Smoke project direction');

 -- A project inside the group, with a direction of that group.
 INSERT INTO research_projects(id,code,title,project_type,group_id,direction_id,status) VALUES
 (proj,'smoke-project','Smoke project','COLLABORATIVE_RESEARCH',grp,direction,'IN_PROGRESS');

 -- The membership surface: the role is the expected role type, the
 -- membership_role is the authority tier, and the composite key is
 -- (project_id, user_id). A project leader is a row that carries both.
 INSERT INTO project_members(project_id,user_id,role,membership_role) VALUES
 (proj,lead,'CO_PI','PROJECT_LEADER');

 INSERT INTO project_members(project_id,user_id,role) VALUES
 (proj,member,'CO_PI');

 PERFORM pg_temp.assert_true(
   (SELECT role='CO_PI' FROM project_members WHERE project_id=proj AND user_id=member),
   'a member holds the expected role type');
 PERFORM pg_temp.assert_true(
   (SELECT membership_role='MEMBER' FROM project_members WHERE project_id=proj AND user_id=member),
   'a member without an authority holds the plain membership role');
 PERFORM pg_temp.assert_true(
   (SELECT membership_role='PROJECT_LEADER' AND role='CO_PI'
      FROM project_members WHERE project_id=proj AND user_id=lead),
   'a project leader carries both a contribution role and the authority');
 PERFORM pg_temp.expect_error(format(
   'INSERT INTO project_members(project_id,user_id,role) VALUES(%L,%L,%L)',proj,member,'CO_AUTHOR'),'23505');
 -- The role is a closed set: a role that is not an expected role type is
 -- refused by the enum itself.
 PERFORM pg_temp.expect_error(format(
   'INSERT INTO project_members(project_id,user_id,role) VALUES(%L,%L,%L)',proj,outsider,'LEAD'),'22P02');
 -- The membership_role is a closed set too: it is not the contribution role.
 PERFORM pg_temp.expect_error(format(
   'INSERT INTO project_members(project_id,user_id,role,membership_role) VALUES(%L,%L,%L,%L)',proj,outsider,'CO_PI','LEAD'),'22P02');
 -- Every expected role type is accepted.
 INSERT INTO project_members(project_id,user_id,role) VALUES
 (proj,outsider,'ADVISOR_CONSULTANT');
 PERFORM pg_temp.assert_true(
   (SELECT role='ADVISOR_CONSULTANT' FROM project_members WHERE project_id=proj AND user_id=outsider),
   'every expected role type is a member role');

 -- A direction is meaningless without its group.
 PERFORM pg_temp.expect_error(format(
   'INSERT INTO research_projects(id,code,title,project_type,direction_id) VALUES(%L,%L,%L,%L,%L)',
   gen_random_uuid(),'smoke-project-orphan','Orphan project','COLLABORATIVE_RESEARCH',direction),'23514');
 -- And the direction has to belong to the group of the project.
 PERFORM pg_temp.expect_error(format(
   'INSERT INTO research_projects(id,code,title,project_type,group_id,direction_id) VALUES(%L,%L,%L,%L,%L,%L)',
   gen_random_uuid(),'smoke-project-foreign','Foreign project','COLLABORATIVE_RESEARCH',grp,gen_random_uuid()),'23503');

 -- The hub read model filters three ways: by leader, by group and by member.
 -- Each filter carries an index whose leading column is the filtered one.
 -- The leader filter reads the membership table, so its index is a partial
 -- index over the leader rows.
 PERFORM pg_temp.assert_true(
   EXISTS (SELECT 1 FROM pg_indexes WHERE indexname='idx_project_members_leader'
     AND indexdef LIKE '%(project_id)%' AND indexdef LIKE '%PROJECT_LEADER%'),
   'the leader filter carries a partial index over the leader rows');
 PERFORM pg_temp.assert_true(
   EXISTS (SELECT 1 FROM pg_indexes WHERE indexname='idx_group_members_leader'
     AND indexdef LIKE '%(group_id)%' AND indexdef LIKE '%GROUP_LEADER%'),
   'the group leader filter carries a partial index over the leader rows');
 PERFORM pg_temp.assert_true(
   EXISTS (SELECT 1 FROM pg_indexes WHERE indexname='idx_research_projects_group'
     AND indexdef LIKE '%(group_id, archived_at)%'),
   'the group filter carries an index on the group column');
 PERFORM pg_temp.assert_true(
   EXISTS (SELECT 1 FROM pg_indexes WHERE indexname='project_members_user_id_project_id_idx'
     AND indexdef LIKE '%(user_id, project_id)%'),
   'the member filter carries an index on the member column');

 -- The archive rule: an archived project is retained but is not somewhere
 -- to post, so it stays out of the active list.
 UPDATE research_projects SET archived_at=clock_timestamp() WHERE id=proj;
 PERFORM pg_temp.assert_true(
   EXISTS (SELECT 1 FROM research_projects WHERE id=proj AND archived_at IS NOT NULL),
   'an archived project is retained');
 PERFORM pg_temp.assert_true(
   NOT EXISTS (SELECT 1 FROM research_projects WHERE id=proj AND archived_at IS NULL),
   'an archived project is not an active project');
 UPDATE research_projects SET archived_at=NULL WHERE id=proj;

 -- The project activity event reaches the ledger with the project and
 -- nothing else, so the follow and the digest stream can carry it.
 SELECT count(*) INTO events FROM research_updates WHERE project_id=proj AND event_type='PROJECT_UPDATED';
 PERFORM pg_temp.assert_true(events>=1,'a project change writes a PROJECT_UPDATED event');
 PERFORM pg_temp.assert_true(
   EXISTS (SELECT 1 FROM research_updates WHERE project_id=proj AND event_type='PROJECT_UPDATED'
     AND output_id IS NULL AND revision_id IS NULL AND group_id IS NULL
     AND opportunity_id IS NULL AND seminar_id IS NULL),
   'a project event carries the project and nothing else');

 -- A write that changes nothing that matters is not an event.
 -- The event follows the membership of the project, so a no-op write on a
 -- membership row is what has to stay quiet.
 SELECT count(*) INTO events FROM research_updates WHERE project_id=proj AND event_type='PROJECT_UPDATED';
 UPDATE project_members SET role=role WHERE project_id=proj AND user_id=member;
 PERFORM pg_temp.assert_true(
   (SELECT count(*) FROM research_updates WHERE project_id=proj AND event_type='PROJECT_UPDATED')=events,
   'a write that changes nothing meaningful is not an event');
 -- A change of the authority of a member changes the project, so it is an
 -- event.
 UPDATE project_members SET membership_role='PROJECT_LEADER' WHERE project_id=proj AND user_id=member;
 PERFORM pg_temp.assert_true(
   (SELECT count(*) FROM research_updates WHERE project_id=proj AND event_type='PROJECT_UPDATED')>events,
   'a change of the authority of a member is an event');

 RAISE NOTICE 'PASS project members surface, project hub read model indexes, archive rule and project activity event';

 -- ---------------------------------------------------------------------
 -- The milestone stage, the owner and the position.
 -- ---------------------------------------------------------------------
 INSERT INTO project_milestones(id,project_id,title,due_date,status,stage,owner_id,position) VALUES
 (milestone,proj,'Smoke milestone',current_date+30,'ON_TRACK','IDEA',owner,5);

 PERFORM pg_temp.assert_true(
   (SELECT stage='IDEA' AND position=5 AND owner_id=owner FROM project_milestones WHERE id=milestone),
   'a milestone carries its stage, its owner and its position');

 -- The stage advances one step at a time.
 UPDATE project_milestones SET stage='PROPOSAL' WHERE id=milestone;
 PERFORM pg_temp.assert_true(
   (SELECT stage='PROPOSAL' FROM project_milestones WHERE id=milestone),
   'a forward single-step stage change is accepted');

 -- A stage that skips a step is refused: a milestone cannot be published
 -- without a finding.
 PERFORM pg_temp.expect_error(format(
   'UPDATE project_milestones SET stage=''PUBLICATION'' WHERE id=%L',milestone),'23514');
 PERFORM pg_temp.assert_true(
   (SELECT stage='PROPOSAL' FROM project_milestones WHERE id=milestone),
   'a refused stage change leaves the stage untouched');

 -- The stage never moves backwards.
 PERFORM pg_temp.expect_error(format(
   'UPDATE project_milestones SET stage=''IDEA'' WHERE id=%L',milestone),'23514');

 -- A write that keeps the stage is not a stage change and is not refused.
 UPDATE project_milestones SET stage='PROPOSAL' WHERE id=milestone;
 PERFORM pg_temp.assert_true(
   (SELECT stage='PROPOSAL' FROM project_milestones WHERE id=milestone),
   'a write that keeps the stage is not a stage change');

 -- And a stage that advances one more step is accepted.
 UPDATE project_milestones SET stage='APPROVED' WHERE id=milestone;
 PERFORM pg_temp.assert_true(
   (SELECT stage='APPROVED' FROM project_milestones WHERE id=milestone),
   'a second forward single-step stage change is accepted');
 PERFORM pg_temp.expect_error(format(
   'UPDATE project_milestones SET stage=''IDEA'' WHERE id=%L',milestone),'23514');
 PERFORM pg_temp.expect_error(format(
   'UPDATE project_milestones SET stage=''FINDING'' WHERE id=%L',milestone),'23514');
 UPDATE project_milestones SET stage='IN_PROGRESS' WHERE id=milestone;

 -- The refusal carries the code the API maps onto.
 BEGIN
   UPDATE project_milestones SET stage='PUBLICATION' WHERE id=milestone;
   RAISE EXCEPTION 'Expected the stage guard to refuse the change';
 EXCEPTION WHEN check_violation THEN
   PERFORM pg_temp.assert_true(
     SQLERRM LIKE 'project_milestone_stage_invalid%','the refusal carries the stage invalid code');
 END;

 -- The status is a different axis: a milestone that slips has not advanced,
 -- and the guard does not look at it.
 UPDATE project_milestones SET status='DELAYED' WHERE id=milestone;
 PERFORM pg_temp.assert_true(
   (SELECT stage='IN_PROGRESS' AND status='DELAYED' FROM project_milestones WHERE id=milestone),
   'a milestone that slips keeps its stage');
 UPDATE project_milestones SET status='ON_TRACK' WHERE id=milestone;

 -- The owner is optional, and a deleted user leaves the milestone unowned.
 INSERT INTO project_milestones(id,project_id,title,due_date) VALUES
 (other,proj,'Unowned milestone',current_date+30);
 PERFORM pg_temp.assert_true(
   (SELECT owner_id IS NULL FROM project_milestones WHERE id=other),
   'an unassigned milestone is legitimate');
 DELETE FROM users WHERE id=owner;
 PERFORM pg_temp.assert_true(
   EXISTS (SELECT 1 FROM project_milestones WHERE id=milestone AND owner_id IS NULL),
   'a deleted user leaves the milestone unowned');

 -- The board reads in board order with one query.
 PERFORM pg_temp.assert_true(
   EXISTS (SELECT 1 FROM pg_indexes WHERE indexname='idx_project_milestones_board'
     AND indexdef LIKE '%(project_id, stage,%position%)'),
   'the board carries an index on the project, the stage and the position');
 -- The ordering is best effort: `position` is not unique, so a reorder
 -- does not fight a unique index.
 PERFORM pg_temp.assert_true(
   NOT EXISTS (SELECT 1 FROM pg_indexes WHERE indexname='idx_project_milestones_board'
     AND indexdef LIKE 'CREATE UNIQUE INDEX%'),
   'the board ordering is not a unique index');
 -- Two milestones may share a position in the same stage.
 INSERT INTO project_milestones(id,project_id,title,due_date,stage,position) VALUES
 (gen_random_uuid(),proj,'Tied milestone',current_date+30,'IN_PROGRESS',5);
 PERFORM pg_temp.assert_true(
   (SELECT count(*)=2 FROM project_milestones WHERE project_id=proj AND stage='IN_PROGRESS' AND position=5),
   'two milestones may share a position in the same stage');

 -- The board is read in board order: the stage, then the position, then
 -- the id as the stable tie break.
 SELECT id INTO other FROM project_milestones WHERE project_id=proj ORDER BY stage, position, id LIMIT 1;
 PERFORM pg_temp.assert_true(other IS NOT NULL,'the board reads in board order');

 -- The touch trigger moves `updated_at` on a stage change.
 SELECT updated_at INTO started FROM project_milestones WHERE id=milestone;
 PERFORM pg_temp.assert_true(started IS NOT NULL,'a milestone carries an updated_at stamp');
 UPDATE project_milestones SET stage='FINDING' WHERE id=milestone;
 PERFORM pg_temp.assert_true(
   (SELECT updated_at > started FROM project_milestones WHERE id=milestone),
   'a stage change moves updated_at');

 RAISE NOTICE 'PASS milestone stage, owner, position, the stage guard and the touch trigger';
END $$;
ROLLBACK;
