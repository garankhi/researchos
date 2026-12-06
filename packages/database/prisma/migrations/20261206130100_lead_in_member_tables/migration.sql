-- Leadership moves into the membership tables.
--
-- A group used to carry the leader in `research_groups.lead_id`, and a
-- project used to carry it in `research_projects.lead_id`. Both columns are
-- dropped here: leadership is now expressed by a membership row, and only by
-- a membership row.
--
-- Groups keep their single authority role. `group_members.role` is already
-- `group_member_role` (MEMBER, GROUP_LEADER), so a group leader is a
-- membership row whose role says GROUP_LEADER, and several leaders per group
-- are allowed.
--
-- Projects gain a second, separate role column. The contribution role
-- (`project_members.role`, of type `expected_role_type`) is untouched: it
-- says what a member contributes. The new `project_members.membership_role`
-- (of type `project_member_role`) says what authority the member holds.
--
-- The two axes are deliberately separate. A project leader is a row that
-- carries BOTH a contribution role (say CO_PI) and membership_role
-- PROJECT_LEADER.
--
-- Ordering matters inside this file. PostgreSQL validates a function body
-- when the function is created, so every function that reads `lead_id` has
-- to be replaced BEFORE the column is dropped. The backfill has to run
-- before the column is dropped as well, because it is the only place the old
-- value still exists.
--
-- The whole migration is written so that running it twice is a no-op: every
-- DDL is guarded, and every write is an upsert.

-- ---------------------------------------------------------------------------
-- 1. The new column.
-- ---------------------------------------------------------------------------

ALTER TABLE "project_members"
  ADD COLUMN IF NOT EXISTS "membership_role" project_member_role NOT NULL DEFAULT 'MEMBER';

-- ---------------------------------------------------------------------------
-- 2. Backfill the project leaders.
--
-- Every project lead becomes a project member row that carries the authority.
-- The contribution role has no meaningful backfill value — `role` is NOT NULL
-- and says what the member contributes — so it takes the closest neutral
-- contribution role, CO_PI. The authority is what this migration is about.
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  -- The column is gone in a database that already ran this migration, so
  -- the backfill only runs where the old value still exists.
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name='research_projects' AND column_name='lead_id'
  ) THEN
    INSERT INTO "project_members" ("project_id","user_id","role","membership_role","joined_at")
    SELECT p.id, p.lead_id, 'CO_PI', 'PROJECT_LEADER', p.created_at
    FROM "research_projects" p
    WHERE p.lead_id IS NOT NULL
    ON CONFLICT ("project_id","user_id")
    DO UPDATE SET "membership_role" = 'PROJECT_LEADER';
  END IF;
END $$;
-- ---------------------------------------------------------------------------
-- 3. Backfill the group leaders.
--
-- The lead of a group may have no membership row at all, or may already have
-- one with the role MEMBER, or — for a group that was handed over and
-- archived — one with `archived_at` set. The upsert covers all three: it
-- creates the row, promotes it to GROUP_LEADER and revives it.
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  -- The column is gone in a database that already ran this migration, so
  -- the backfill only runs where the old value still exists.
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name='research_groups' AND column_name='lead_id'
  ) THEN
    INSERT INTO "group_members" ("group_id","user_id","role","joined_at")
    SELECT g.id, g.lead_id, 'GROUP_LEADER', g.created_at
    FROM "research_groups" g
    WHERE g.lead_id IS NOT NULL
    ON CONFLICT ("group_id","user_id")
    DO UPDATE SET "role" = 'GROUP_LEADER', "archived_at" = NULL;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 4. The permission functions.
--
-- Every function keeps its signature and its return type, so
-- CREATE OR REPLACE is enough. What changes is where the authority comes
-- from: from a column on the container to a row in its membership table.
-- ---------------------------------------------------------------------------

-- A member of a group is anybody with an active membership row. A leader has
-- such a row too, so the single EXISTS covers both.
CREATE OR REPLACE FUNCTION is_group_member(actor uuid, target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS (SELECT 1 FROM research_groups g JOIN users u ON u.id=actor AND u.is_active
 WHERE g.id=target AND g.is_active AND g.archived_at IS NULL
 AND EXISTS (SELECT 1 FROM group_members m
   WHERE m.group_id=g.id AND m.user_id=actor AND m.archived_at IS NULL));
$$;

-- Leadership lives in group_members: a leader is a membership row whose role
-- says GROUP_LEADER. Delegation requires an active membership. Keep lifecycle
-- checks separate so managers can restore groups.
CREATE OR REPLACE FUNCTION has_group_management_authority(actor uuid, target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT is_researcher(actor) AND EXISTS (
   SELECT 1 FROM research_groups g WHERE g.id=target
     AND EXISTS (
       SELECT 1 FROM group_members m WHERE m.group_id=g.id AND m.user_id=actor
         AND m.role='GROUP_LEADER' AND m.archived_at IS NULL));
$$;

CREATE OR REPLACE FUNCTION output_scope_audience(actor uuid, target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM research_outputs o
    WHERE o.id=target
      AND (
        (o.scope_type='GROUP' AND is_group_member(actor, o.scope_group_id))
        OR (o.scope_type='PROJECT' AND (
          EXISTS (SELECT 1 FROM research_projects p
            WHERE p.id=o.scope_project_id AND EXISTS (
              SELECT 1 FROM project_members pm
                WHERE pm.project_id=p.id AND pm.user_id=actor AND pm.membership_role='PROJECT_LEADER'))
          OR (o.scope_group_id IS NOT NULL AND is_group_member(actor, o.scope_group_id))
          OR (o.scope_group_id IS NULL AND EXISTS (
            SELECT 1 FROM project_members pm
              WHERE pm.project_id=o.scope_project_id AND pm.user_id=actor)
          )
        ))
      ));
$$;

CREATE OR REPLACE FUNCTION can_manage_output_content(actor uuid, target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT is_researcher(actor) AND EXISTS (
    SELECT 1 FROM research_outputs o
    WHERE o.id=target
      AND (
        (o.scope_type='PERSONAL' AND o.owner_id=actor)
        OR (o.scope_type='GROUP' AND o.scope_group_id IS NOT NULL
            AND can_manage_group(actor, o.scope_group_id))
        OR (o.scope_type='PROJECT' AND o.scope_project_id IS NOT NULL AND (
          EXISTS (SELECT 1 FROM research_projects p
            WHERE p.id=o.scope_project_id AND p.archived_at IS NULL AND EXISTS (
              SELECT 1 FROM project_members pm
                WHERE pm.project_id=p.id AND pm.user_id=actor AND pm.membership_role='PROJECT_LEADER'))
          OR (o.scope_group_id IS NOT NULL AND can_manage_group(actor, o.scope_group_id))
        ))
      ));
$$;

CREATE OR REPLACE FUNCTION can_manage_opportunity(actor uuid, target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT is_researcher(actor) AND EXISTS (
   SELECT 1 FROM research_opportunities o WHERE o.id=target AND CASE
     WHEN o.group_id IS NOT NULL THEN can_manage_group(actor,o.group_id) AND (
       o.project_id IS NULL OR EXISTS (
         SELECT 1 FROM research_projects p WHERE p.id=o.project_id
           AND p.group_id=o.group_id AND p.archived_at IS NULL))
     WHEN o.project_id IS NOT NULL THEN EXISTS (
       SELECT 1 FROM research_projects p WHERE p.id=o.project_id
         AND p.group_id IS NULL AND p.archived_at IS NULL AND EXISTS (
           SELECT 1 FROM project_members pm
             WHERE pm.project_id=p.id AND pm.user_id=actor AND pm.membership_role='PROJECT_LEADER'))
     ELSE o.creator_id=actor
   END);
$$;

CREATE OR REPLACE FUNCTION visible_search_index(actor uuid) RETURNS SETOF search_index LANGUAGE sql STABLE AS $$
 SELECT s.* FROM search_index s
 JOIN users u ON u.id=actor AND u.is_active
 WHERE s.owner_id = actor
    OR (s.entity_type <> 'OUTPUT' AND s.entity_type <> 'PROJECT')
    OR (s.entity_type <> 'PROJECT' AND s.audience = 'FPTU_COMMUNITY')
    OR (s.entity_type = 'PROJECT' AND EXISTS (
         SELECT 1 FROM research_projects p
          WHERE p.id = s.entity_id
            AND ( EXISTS (SELECT 1 FROM project_members pm
                           WHERE pm.project_id = p.id AND pm.user_id = actor
                             AND pm.membership_role = 'PROJECT_LEADER')
               OR (p.group_id IS NOT NULL AND is_group_member(actor, p.group_id))
               OR EXISTS (SELECT 1 FROM project_members pm
                           WHERE pm.project_id = p.id AND pm.user_id = actor)
            )
       ))
    OR (s.audience = 'CONTAINER' AND (
         (s.scope_type='GROUP' AND is_group_member(actor, s.scope_group_id))
         OR (s.scope_type='PROJECT' AND (
           EXISTS (SELECT 1 FROM research_projects p
             WHERE p.id=s.scope_project_id AND EXISTS (
               SELECT 1 FROM project_members pm
                 WHERE pm.project_id=p.id AND pm.user_id=actor AND pm.membership_role='PROJECT_LEADER'))
           OR (s.scope_group_id IS NOT NULL AND is_group_member(actor, s.scope_group_id))
           OR (s.scope_group_id IS NULL AND EXISTS (
             SELECT 1 FROM project_members pm
               WHERE pm.project_id=s.scope_project_id AND pm.user_id=actor)
           )
         ))
       ));
$$;

-- ---------------------------------------------------------------------------
-- 5. The handover.
--
-- A handover moves the holder of a resource. For an output the holder is a
-- column. For a group the holders are the leaders, so the handover promotes
-- the recipient to GROUP_LEADER and steps the previous leaders down to MEMBER.
-- The history row keeps the chain of holders, and the error codes and their
-- conditions are unchanged.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION apply_resource_handover() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE current_holder uuid; holder_active boolean; locked_group uuid;
BEGIN
 IF num_nonnulls(NEW.output_id,NEW.group_id)<>1 THEN
   RAISE EXCEPTION 'Handover must target exactly one output or group' USING ERRCODE='23514';
 END IF;
 IF NEW.output_id IS NOT NULL THEN
   -- Holder changes do not change resource keys. This lock serializes transfers
   -- without conflicting with FK KEY SHARE locks taken by history inserts.
   SELECT owner_id INTO current_holder FROM research_outputs WHERE id=NEW.output_id FOR NO KEY UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Handover resource does not exist' USING ERRCODE='23503'; END IF;
 ELSE
   -- The holders of a group are its leaders. The lock serializes the transfer.
   SELECT g.id INTO locked_group FROM research_groups g WHERE g.id=NEW.group_id FOR NO KEY UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Handover resource does not exist' USING ERRCODE='23503'; END IF;
 END IF;
 IF NEW.output_id IS NOT NULL THEN
   IF current_holder IS NULL OR current_holder IS DISTINCT FROM NEW.previous_user_id THEN
     RAISE EXCEPTION 'Previous holder is missing or changed; reload before handover' USING ERRCODE='23514';
   END IF;
 ELSE
   -- A group may have several leaders, so the expected previous holder has to
   -- be one of the current leaders rather than the only one.
   IF NOT EXISTS (
     SELECT 1 FROM group_members m WHERE m.group_id=NEW.group_id AND m.user_id=NEW.previous_user_id
       AND m.role='GROUP_LEADER' AND m.archived_at IS NULL
   ) THEN
     RAISE EXCEPTION 'Previous holder is missing or changed; reload before handover' USING ERRCODE='23514';
   END IF;
   current_holder:=NEW.previous_user_id;
 END IF;
 IF NOT is_admin(NEW.performed_by) OR NOT is_researcher(NEW.new_user_id) OR NEW.performed_by=NEW.new_user_id THEN
   RAISE EXCEPTION 'Handover requires an active admin and a different active researcher recipient' USING ERRCODE='23514';
 END IF;
 SELECT is_active INTO holder_active FROM users WHERE id=current_holder;
 IF NEW.basis='HOLDER_CONSENT' AND NOT holder_active THEN
   RAISE EXCEPTION 'Inactive holder requires institutional authorization' USING ERRCODE='23514';
 END IF;
 IF NEW.output_id IS NOT NULL THEN
   UPDATE research_outputs SET owner_id=NEW.new_user_id WHERE id=NEW.output_id;
 ELSE
   -- The handover moves the leadership of the group: the recipient becomes a
   -- GROUP_LEADER and the previous leaders step down to plain members. The
   -- history row keeps the chain of holders.
   INSERT INTO group_members (group_id,user_id,role,joined_at)
   VALUES (NEW.group_id, NEW.new_user_id, 'GROUP_LEADER', clock_timestamp())
   ON CONFLICT (group_id,user_id) DO UPDATE SET role='GROUP_LEADER', archived_at=NULL;
   UPDATE group_members SET role='MEMBER'
    WHERE group_id=NEW.group_id AND role='GROUP_LEADER' AND user_id<>NEW.new_user_id;
 END IF;
 RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------
-- 6. The project event.
--
-- The event used to be emitted when a project row changed: its title, its
-- scope, its lead, its dates. It now follows the membership of a project,
-- because that is where the leadership lives. A change to the authority of a
-- member changes the meaning of the project, so it is an event.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION emit_project_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE existing integer; meaningful boolean; leader uuid;
BEGIN
 IF TG_OP='INSERT' THEN
   meaningful := true;
 ELSE
   meaningful := (NEW.project_id, NEW.user_id, NEW.role, NEW.membership_role)
                 IS DISTINCT FROM
                 (OLD.project_id, OLD.user_id, OLD.role, OLD.membership_role);
 END IF;
 IF NOT meaningful THEN RETURN NEW; END IF;

 PERFORM pg_advisory_xact_lock(hashtext('researchos:project-event:' || NEW.project_id::text)::bigint);

 SELECT count(*) INTO existing FROM research_updates
  WHERE event_type='PROJECT_UPDATED' AND project_id=NEW.project_id;

 -- The event is attributed to a leader of the project: the primary one, the
 -- oldest PROJECT_LEADER row, tie-broken by the user id. A project without a
 -- leader has nobody to attribute the event to, so no event is written.
 SELECT m.user_id INTO leader FROM project_members m
  WHERE m.project_id=NEW.project_id AND m.membership_role='PROJECT_LEADER'
  ORDER BY m.joined_at ASC, m.user_id ASC LIMIT 1;
 IF leader IS NULL THEN RETURN NEW; END IF;

 INSERT INTO research_updates (event_key, event_type, actor_id, project_id, occurred_at)
 VALUES ('project:' || NEW.project_id::text || ':' || existing::text, 'PROJECT_UPDATED', leader, NEW.project_id, clock_timestamp())
 ON CONFLICT (event_key) DO NOTHING;

 RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------
-- 7. The search index.
--
-- The leaders of a container are its members, so a change to a membership
-- row changes the document of the container. The document lists every
-- leader, and the index row is owned by the primary one: the oldest leader,
-- tie-broken by the user id.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION sync_group_search_index(target uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  g research_groups%ROWTYPE;
  etitle text;
  ebody text;
  eauthors text;
  eowner uuid;
BEGIN
  SELECT * INTO g FROM research_groups WHERE id=target;
  IF NOT FOUND THEN
    DELETE FROM search_index WHERE entity_type='GROUP' AND entity_id=target;
    RETURN;
  END IF;
  IF NOT g.is_active OR g.archived_at IS NOT NULL THEN
    DELETE FROM search_index WHERE entity_type='GROUP' AND entity_id=target;
    RETURN;
  END IF;
  etitle:=g.name; ebody:=coalesce(g.description,'');
  -- The leaders of a group are its GROUP_LEADER members. Several of them are
  -- allowed and none of them outranks another, so all of them are listed as
  -- the authors of the group.
  eauthors:=coalesce((
    SELECT string_agg(usr.full_name, ' ' ORDER BY m.joined_at ASC, m.user_id ASC)
    FROM group_members m JOIN users usr ON usr.id=m.user_id
    WHERE m.group_id=g.id AND m.role='GROUP_LEADER' AND m.archived_at IS NULL),'');
  -- The owner of the index row is the primary leader: the oldest active
  -- GROUP_LEADER row, tie-broken by the user id. A group without a leader has
  -- no owner.
  SELECT m.user_id INTO eowner FROM group_members m
   WHERE m.group_id=g.id AND m.role='GROUP_LEADER' AND m.archived_at IS NULL
   ORDER BY m.joined_at ASC, m.user_id ASC LIMIT 1;
  INSERT INTO search_index(entity_type,entity_id,revision_id,owner_id,scope_type,scope_group_id,scope_project_id,audience,access_group_id,title,body,authors_text,doc)
  VALUES ('GROUP',g.id,NULL,eowner,'PERSONAL',NULL,NULL,'FPTU_COMMUNITY',NULL,
          etitle, ebody, eauthors,
          to_tsvector('simple', coalesce(etitle,'')||' '||coalesce(ebody,'')||' '||coalesce(eauthors,'')))
  ON CONFLICT (entity_type,entity_id) DO UPDATE SET
    revision_id=EXCLUDED.revision_id, owner_id=EXCLUDED.owner_id,
    scope_type=EXCLUDED.scope_type, scope_group_id=EXCLUDED.scope_group_id,
    scope_project_id=EXCLUDED.scope_project_id, audience=EXCLUDED.audience,
    access_group_id=EXCLUDED.access_group_id, title=EXCLUDED.title, body=EXCLUDED.body,
    authors_text=EXCLUDED.authors_text, doc=EXCLUDED.doc, updated_at=clock_timestamp();
END $$;

CREATE OR REPLACE FUNCTION sync_project_search_index(target uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  p research_projects%ROWTYPE;
  etitle text;
  ebody text;
  eauthors text;
  eowner uuid;
BEGIN
  SELECT * INTO p FROM research_projects WHERE id=target;
  IF NOT FOUND THEN
    DELETE FROM search_index WHERE entity_type='PROJECT' AND entity_id=target;
    RETURN;
  END IF;
  -- An archived or cancelled project is over: it is not somewhere to post,
  -- so it is not something to search for either.
  IF p.archived_at IS NOT NULL OR p.status='CANCELLED' THEN
    DELETE FROM search_index WHERE entity_type='PROJECT' AND entity_id=target;
    RETURN;
  END IF;
  etitle:=p.title; ebody:=coalesce(p.description,'');
  -- The leaders of a project are its PROJECT_LEADER members. Several of them
  -- are allowed and none of them outranks another, so all of them are listed
  -- as the authors of the project.
  eauthors:=coalesce((
    SELECT string_agg(usr.full_name, ' ' ORDER BY m.joined_at ASC, m.user_id ASC)
    FROM project_members m JOIN users usr ON usr.id=m.user_id
    WHERE m.project_id=p.id AND m.membership_role='PROJECT_LEADER'),'');
  -- The owner of the index row is the primary leader: the oldest
  -- PROJECT_LEADER row, tie-broken by the user id. A project without a leader
  -- has no owner.
  SELECT m.user_id INTO eowner FROM project_members m
   WHERE m.project_id=p.id AND m.membership_role='PROJECT_LEADER'
   ORDER BY m.joined_at ASC, m.user_id ASC LIMIT 1;
  INSERT INTO search_index(entity_type,entity_id,revision_id,owner_id,scope_type,scope_group_id,scope_project_id,audience,access_group_id,title,body,authors_text,doc)
  VALUES ('PROJECT',p.id,NULL,eowner,'PERSONAL',NULL,NULL,'FPTU_COMMUNITY',NULL,
          etitle, ebody, eauthors,
          to_tsvector('simple', coalesce(etitle,'')||' '||coalesce(ebody,'')||' '||coalesce(eauthors,'')))
  ON CONFLICT (entity_type,entity_id) DO UPDATE SET
    revision_id=EXCLUDED.revision_id, owner_id=EXCLUDED.owner_id,
    scope_type=EXCLUDED.scope_type, scope_group_id=EXCLUDED.scope_group_id,
    scope_project_id=EXCLUDED.scope_project_id, audience=EXCLUDED.audience,
    access_group_id=EXCLUDED.access_group_id, title=EXCLUDED.title, body=EXCLUDED.body,
    authors_text=EXCLUDED.authors_text, doc=EXCLUDED.doc, updated_at=clock_timestamp();
END $$;

CREATE OR REPLACE FUNCTION sync_search_index() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  o research_outputs%ROWTYPE;
BEGIN
  -- The trigger dispatches to the per-entity helpers, which hold the rule
  -- for each type. The helpers work on a row id, so the rebuild below can
  -- call exactly the same code.
  IF TG_TABLE_NAME='output_revisions' THEN
    SELECT * INTO o FROM research_outputs WHERE id=NEW.output_id;
    IF NOT FOUND THEN RETURN NEW; END IF;
    -- Only the current release of a shared work is indexed. Any other
    -- revision leaves the index row alone.
    IF o.sharing_status<>'SHARED' OR o.current_release_id IS DISTINCT FROM NEW.id THEN RETURN NEW; END IF;
    PERFORM sync_search_index_output(o.id);
    RETURN NEW;
  ELSIF TG_TABLE_NAME='research_outputs' THEN
    PERFORM sync_search_index_output(NEW.id);
    RETURN NEW;
  ELSIF TG_TABLE_NAME='users' THEN
    PERFORM sync_researcher_search_index(NEW.id);
    RETURN NEW;
  ELSIF TG_TABLE_NAME='researcher_profiles' THEN
    PERFORM sync_researcher_search_index(NEW.user_id);
    RETURN NEW;
  ELSIF TG_TABLE_NAME='researcher_profile_majors' THEN
    -- The majors are part of the searchable document, so adding or
    -- removing one re-indexes the researcher.
    --
    -- A DELETE trigger has no NEW row, so the id is read from OLD.
    IF TG_OP='DELETE' THEN
      PERFORM sync_researcher_search_index(OLD.user_id);
      RETURN OLD;
    END IF;
    PERFORM sync_researcher_search_index(NEW.user_id);
    RETURN NEW;
  ELSIF TG_TABLE_NAME='research_groups' THEN
    PERFORM sync_group_search_index(NEW.id);
    RETURN NEW;
  ELSIF TG_TABLE_NAME='group_members' THEN
    -- The leaders of a group are its members, so a change to a membership
    -- row changes the group document.
    IF TG_OP='DELETE' THEN
      PERFORM sync_group_search_index(OLD.group_id);
      RETURN OLD;
    END IF;
    PERFORM sync_group_search_index(NEW.group_id);
    -- An update may move a member to another group; both documents change.
    IF TG_OP='UPDATE' AND OLD.group_id IS DISTINCT FROM NEW.group_id THEN
      PERFORM sync_group_search_index(OLD.group_id);
    END IF;
    RETURN NEW;
  ELSIF TG_TABLE_NAME='research_opportunities' THEN
    PERFORM sync_opportunity_search_index(NEW.id);
    RETURN NEW;
  ELSIF TG_TABLE_NAME='research_projects' THEN
    PERFORM sync_project_search_index(NEW.id);
    RETURN NEW;
  ELSIF TG_TABLE_NAME='project_members' THEN
    -- The leaders of a project are its members, so a change to a membership
    -- row changes the project document.
    IF TG_OP='DELETE' THEN
      PERFORM sync_project_search_index(OLD.project_id);
      RETURN OLD;
    END IF;
    PERFORM sync_project_search_index(NEW.project_id);
    -- An update may move a member to another project; both documents change.
    IF TG_OP='UPDATE' AND OLD.project_id IS DISTINCT FROM NEW.project_id THEN
      PERFORM sync_project_search_index(OLD.project_id);
    END IF;
    RETURN NEW;
  END IF;
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------
-- 8. The leader eligibility guards.
--
-- The guard follows the membership now, because the membership is what says
-- who leads. The messages and the error codes are unchanged, so the API
-- keeps answering the same way.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION guard_group_leader_eligibility() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.role='GROUP_LEADER' AND NOT is_researcher(NEW.user_id) THEN
   RAISE EXCEPTION 'Group leader must be an active researcher' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION guard_project_leader_eligibility() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.membership_role='PROJECT_LEADER' AND NOT is_researcher(NEW.user_id) THEN
   RAISE EXCEPTION 'Project leader must be an active researcher' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------
-- 9. The triggers.
--
-- The old triggers watched the dropped columns, so they are dropped and the
-- new ones are registered on the membership tables.
-- ---------------------------------------------------------------------------

DROP TRIGGER IF EXISTS guard_group_leader_eligibility ON research_groups;
DROP TRIGGER IF EXISTS guard_group_leader_eligibility ON group_members;
CREATE TRIGGER guard_group_leader_eligibility BEFORE INSERT OR UPDATE ON group_members
 FOR EACH ROW EXECUTE FUNCTION guard_group_leader_eligibility();

DROP TRIGGER IF EXISTS guard_project_leader_eligibility ON research_projects;
DROP TRIGGER IF EXISTS guard_project_leader_eligibility ON project_members;
CREATE TRIGGER guard_project_leader_eligibility BEFORE INSERT OR UPDATE ON project_members
 FOR EACH ROW EXECUTE FUNCTION guard_project_leader_eligibility();

DROP TRIGGER IF EXISTS emit_project_update ON research_projects;
DROP TRIGGER IF EXISTS emit_project_update ON project_members;
CREATE TRIGGER emit_project_update AFTER INSERT OR UPDATE ON project_members FOR EACH ROW EXECUTE FUNCTION emit_project_update();

DROP TRIGGER IF EXISTS sync_search_index ON group_members;
CREATE TRIGGER sync_search_index AFTER INSERT OR UPDATE OR DELETE ON group_members FOR EACH ROW EXECUTE FUNCTION sync_search_index();

DROP TRIGGER IF EXISTS sync_search_index ON project_members;
CREATE TRIGGER sync_search_index AFTER INSERT OR UPDATE OR DELETE ON project_members FOR EACH ROW EXECUTE FUNCTION sync_search_index();

-- ---------------------------------------------------------------------------
-- 10. The indexes.
--
-- The old index served the dropped lead column. The new ones serve the
-- membership: the leaders of a container are found by a partial index that
-- keeps the read off the plain member rows.
-- ---------------------------------------------------------------------------

DROP INDEX IF EXISTS "idx_research_projects_lead";

CREATE INDEX IF NOT EXISTS "idx_group_members_leader"
  ON "group_members" ("group_id") WHERE role = 'GROUP_LEADER';

CREATE INDEX IF NOT EXISTS "idx_project_members_leader"
  ON "project_members" ("project_id") WHERE membership_role = 'PROJECT_LEADER';

-- ---------------------------------------------------------------------------
-- 11. The columns.
--
-- The functions no longer read the columns, so they may go.
-- ---------------------------------------------------------------------------

ALTER TABLE "research_groups" DROP CONSTRAINT IF EXISTS "research_groups_lead_id_fkey";
ALTER TABLE "research_projects" DROP CONSTRAINT IF EXISTS "research_projects_lead_id_fkey";

ALTER TABLE "research_groups" DROP COLUMN IF EXISTS "lead_id";
ALTER TABLE "research_projects" DROP COLUMN IF EXISTS "lead_id";

-- ---------------------------------------------------------------------------
-- 12. The comments.
--
-- The comments described the old model, where a column named the leader.
-- They now describe the new one, where a membership row does.
-- ---------------------------------------------------------------------------

COMMENT ON TABLE "research_groups" IS 'Every active researcher, including a granted student/staff researcher, may create a group and become its Leader. No minimum members. Backend authenticates creator; SQL requires eligible leader. Leadership lives in group_members: a leader is a membership row with role = GROUP_LEADER, and several leaders per group are allowed. Membership queries include the group_members rows. Handover through resource_handovers preserves history; inactive leader does not delete/archive the group.';

COMMENT ON TABLE "project_members" IS 'Project leadership lives in this table: a project leader is a membership row with membership_role = PROJECT_LEADER, and several leaders per project are allowed. The contribution role (role) is a different axis and says what the member contributes. Project membership is independent of group membership.';

COMMENT ON COLUMN "project_members"."role" IS 'The role the member holds in the project. It is the expected role type, not the group membership role, and it carries no authority: the authority of a member is the separate membership_role column.';

COMMENT ON COLUMN "project_members"."membership_role" IS 'The authority tier of the membership: PROJECT_LEADER or MEMBER. It is deliberately separate from the contribution role, because what a member contributes and whether they may manage the project are two independent facts. Several PROJECT_LEADER rows per project are allowed, and no leader is more authoritative than another.';

COMMENT ON TABLE "resource_handovers" IS 'Append-only owner/Leader handover ledger, not generic audit. BEFORE INSERT prepares evidence/time; AFTER INSERT locks resource, compares expected previous holder, checks declared actor is active ADMIN and recipient active researcher, and updates holder. For a group the holder is the set of GROUP_LEADER members, so a handover promotes the new user to GROUP_LEADER and demotes the previous leaders to MEMBER. Skipped ON CONFLICT inserts have no holder side effects; errors roll back history and holder together. SQL has partial history indexes for non-null output_id/group_id. Backend verifies authenticated actor/evidence; inactive previous holder requires institutional authorization. No automatic transfer or private-content bypass. Runtime must route all existing-holder changes through this table, never direct owner_id or membership-role updates.';
