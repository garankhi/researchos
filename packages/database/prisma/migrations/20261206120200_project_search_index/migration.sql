-- PROJECT as a searchable entity type (RES-211).
--
-- The search index covered four entity types: OUTPUT, RESEARCHER, GROUP and
-- OPPORTUNITY. A research project was missing from it, even though a
-- project is a thing a researcher looks for: it has a title, a
-- description, a lead and a group.
--
-- The enum value itself was added by the previous migration. It could not
-- be added here, because PostgreSQL refuses to read a value that the
-- running transaction added ("unsafe use of new value"), and Prisma runs
-- each migration file in its own transaction. The value is committed by
-- now, so this migration may compare against it freely — and the CHECK
-- constraint below therefore compares the enum values directly, which is
-- how `docs/database/ResearchOS.sql` states it.
--
-- The rest of the migration mirrors the shape of the four types that are
-- already indexed:
--
--   1. `sync_project_search_index(target uuid)` holds the indexing rule of
--      a project. It reads the project row, deletes the index row when the
--      project is gone, archived or cancelled, and otherwise upserts the
--      row with the project title, the project description, the full name
--      of the project lead and the search document built from the three.
--
--   2. The maintenance trigger `sync_search_index` learns about the
--      `research_projects` table, and a trigger is created on it. The
--      trigger function is replaced with CREATE OR REPLACE, so the
--      migration is safe on a database that already has the old version.
--
--   3. The delete trigger removes the index row when the project itself is
--      deleted, because `entity_id` is polymorphic and carries no foreign
--      key.
--
--   4. `guard_search_index_entity` learns to check a PROJECT row against
--      `research_projects`.
--
--   5. `rebuild_search_index` removes the stale PROJECT rows and recomputes
--      every project row, so the rebuilt index is the index the triggers
--      would have produced.
--
--   6. `visible_search_index` learns the reach rule of a project. A
--      project is a container of its own, so its row is visible to the
--      project lead, to the project members and to the members of the
--      group that owns it - the same triple the output scope uses for a
--      PROJECT-scoped work.
--
-- The blanket rule that made every non-OUTPUT row visible to everyone used
-- to be `entity_type <> 'OUTPUT'`. A project must not be covered by it:
-- the row would then be readable by every signed-in researcher, which is
-- not what a project is. The rule is therefore split: the blanket branch
-- now excludes PROJECT, and PROJECT gets its own explicit reach check.

-- ---------------------------------------------------------------------------
-- The constraint that mirrors the enum
-- ---------------------------------------------------------------------------

ALTER TABLE "search_index"
  DROP CONSTRAINT IF EXISTS "ck_search_index_entity_type";

ALTER TABLE "search_index"
  ADD CONSTRAINT "ck_search_index_entity_type"
  CHECK (entity_type IN ('OUTPUT','RESEARCHER','GROUP','OPPORTUNITY','PROJECT'));

-- ---------------------------------------------------------------------------
-- The indexing rule of a project
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION sync_project_search_index(target uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  p research_projects%ROWTYPE;
  etitle text;
  ebody text;
  eauthors text;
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
  eauthors:=coalesce((SELECT usr.full_name FROM users usr WHERE usr.id=p.lead_id),'');
  INSERT INTO search_index(entity_type,entity_id,revision_id,owner_id,scope_type,scope_group_id,scope_project_id,audience,access_group_id,title,body,authors_text,doc)
  VALUES ('PROJECT',p.id,NULL,p.lead_id,'PERSONAL',NULL,NULL,'FPTU_COMMUNITY',NULL,
          etitle, ebody, eauthors,
          to_tsvector('simple', coalesce(etitle,'')||' '||coalesce(ebody,'')||' '||coalesce(eauthors,'')))
  ON CONFLICT (entity_type,entity_id) DO UPDATE SET
    revision_id=EXCLUDED.revision_id, owner_id=EXCLUDED.owner_id,
    scope_type=EXCLUDED.scope_type, scope_group_id=EXCLUDED.scope_group_id,
    scope_project_id=EXCLUDED.scope_project_id, audience=EXCLUDED.audience,
    access_group_id=EXCLUDED.access_group_id, title=EXCLUDED.title, body=EXCLUDED.body,
    authors_text=EXCLUDED.authors_text, doc=EXCLUDED.doc, updated_at=clock_timestamp();
END $$;

-- ---------------------------------------------------------------------------
-- The maintenance trigger learns about projects
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION sync_search_index() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  o research_outputs%ROWTYPE;
BEGIN
  IF TG_TABLE_NAME='output_revisions' THEN
    SELECT * INTO o FROM research_outputs WHERE id=NEW.output_id;
    IF NOT FOUND THEN RETURN NEW; END IF;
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
    IF TG_OP='DELETE' THEN
      PERFORM sync_researcher_search_index(OLD.user_id);
      RETURN OLD;
    END IF;
    PERFORM sync_researcher_search_index(NEW.user_id);
    RETURN NEW;
  ELSIF TG_TABLE_NAME='research_groups' THEN
    PERFORM sync_group_search_index(NEW.id);
    RETURN NEW;
  ELSIF TG_TABLE_NAME='research_opportunities' THEN
    PERFORM sync_opportunity_search_index(NEW.id);
    RETURN NEW;
  ELSIF TG_TABLE_NAME='research_projects' THEN
    PERFORM sync_project_search_index(NEW.id);
    RETURN NEW;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS sync_search_index ON research_projects;
CREATE TRIGGER sync_search_index AFTER INSERT OR UPDATE ON research_projects FOR EACH ROW EXECUTE FUNCTION sync_search_index();

DROP TRIGGER IF EXISTS sync_search_index_del ON research_projects;
CREATE TRIGGER sync_search_index_del AFTER DELETE ON research_projects FOR EACH ROW EXECUTE FUNCTION sync_search_index_delete('PROJECT');

-- ---------------------------------------------------------------------------
-- The integrity check of the polymorphic entity reference
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION guard_search_index_entity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.entity_type='OUTPUT' AND NOT EXISTS (SELECT 1 FROM research_outputs WHERE id=NEW.entity_id) THEN
    RAISE EXCEPTION 'Search index OUTPUT points at a missing work' USING ERRCODE='23503'; END IF;
  IF NEW.entity_type='RESEARCHER' AND NOT EXISTS (SELECT 1 FROM users WHERE id=NEW.entity_id) THEN
    RAISE EXCEPTION 'Search index RESEARCHER points at a missing user' USING ERRCODE='23503'; END IF;
  IF NEW.entity_type='GROUP' AND NOT EXISTS (SELECT 1 FROM research_groups WHERE id=NEW.entity_id) THEN
    RAISE EXCEPTION 'Search index GROUP points at a missing group' USING ERRCODE='23503'; END IF;
  IF NEW.entity_type='OPPORTUNITY' AND NOT EXISTS (SELECT 1 FROM research_opportunities WHERE id=NEW.entity_id) THEN
    RAISE EXCEPTION 'Search index OPPORTUNITY points at a missing opportunity' USING ERRCODE='23503'; END IF;
  IF NEW.entity_type='PROJECT' AND NOT EXISTS (SELECT 1 FROM research_projects WHERE id=NEW.entity_id) THEN
    RAISE EXCEPTION 'Search index PROJECT points at a missing project' USING ERRCODE='23503'; END IF;
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------
-- The rebuild path
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION rebuild_search_index() RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  r record;
BEGIN
  DELETE FROM search_index s
   WHERE NOT EXISTS (
     SELECT 1 FROM research_outputs o
      WHERE s.entity_type='OUTPUT' AND o.id=s.entity_id
        AND o.sharing_status='SHARED' AND o.current_release_id IS NOT NULL)
     AND NOT EXISTS (
     SELECT 1 FROM users u JOIN researcher_profiles p ON p.user_id=u.id
      WHERE s.entity_type='RESEARCHER' AND u.id=s.entity_id
        AND u.is_active AND p.profile_confirmed_at IS NOT NULL)
     AND NOT EXISTS (
     SELECT 1 FROM research_groups g
      WHERE s.entity_type='GROUP' AND g.id=s.entity_id
        AND g.is_active AND g.archived_at IS NULL)
     AND NOT EXISTS (
     SELECT 1 FROM research_opportunities op
      WHERE s.entity_type='OPPORTUNITY' AND op.id=s.entity_id
        AND op.status='OPEN' AND op.archived_at IS NULL)
     AND NOT EXISTS (
     SELECT 1 FROM research_projects p
      WHERE s.entity_type='PROJECT' AND p.id=s.entity_id
        AND p.archived_at IS NULL AND p.status<>'CANCELLED');

  FOR r IN SELECT id FROM research_outputs LOOP
    PERFORM sync_search_index_output(r.id);
  END LOOP;
  FOR r IN SELECT id FROM users WHERE is_active LOOP
    PERFORM sync_researcher_search_index(r.id);
  END LOOP;
  FOR r IN SELECT id FROM research_groups WHERE is_active AND archived_at IS NULL LOOP
    PERFORM sync_group_search_index(r.id);
  END LOOP;
  FOR r IN SELECT id FROM research_opportunities WHERE status='OPEN' AND archived_at IS NULL LOOP
    PERFORM sync_opportunity_search_index(r.id);
  END LOOP;
  FOR r IN SELECT id FROM research_projects WHERE archived_at IS NULL AND status<>'CANCELLED' LOOP
    PERFORM sync_project_search_index(r.id);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- The permission filter
--
-- The blanket rule that made every non-OUTPUT row visible to everyone used
-- to be `entity_type <> 'OUTPUT'`. A project row must not be covered by
-- it: a project is a container of its own, and its row is visible to the
-- people who reach it - the project lead, the project members and the
-- members of the group that owns it. That is the same triple the output
-- scope uses for a PROJECT-scoped work.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION visible_search_index(actor uuid) RETURNS SETOF search_index LANGUAGE sql STABLE AS $$
 SELECT s.* FROM search_index s
 JOIN users u ON u.id=actor AND u.is_active
 WHERE s.owner_id = actor
    OR (s.entity_type <> 'OUTPUT' AND s.entity_type <> 'PROJECT')
    OR (s.entity_type <> 'PROJECT' AND s.audience = 'FPTU_COMMUNITY')
    OR (s.entity_type = 'PROJECT' AND EXISTS (
         SELECT 1 FROM research_projects p
          WHERE p.id = s.entity_id
            AND ( p.lead_id = actor
               OR (p.group_id IS NOT NULL AND is_group_member(actor, p.group_id))
               OR EXISTS (SELECT 1 FROM project_members pm
                           WHERE pm.project_id = p.id AND pm.user_id = actor)
            )
       ))
    OR (s.audience = 'CONTAINER' AND (
         (s.scope_type='GROUP' AND is_group_member(actor, s.scope_group_id))
         OR (s.scope_type='PROJECT' AND (
           EXISTS (SELECT 1 FROM research_projects p
             WHERE p.id=s.scope_project_id AND p.lead_id=actor)
           OR (s.scope_group_id IS NOT NULL AND is_group_member(actor, s.scope_group_id))
           OR (s.scope_group_id IS NULL AND EXISTS (
             SELECT 1 FROM project_members pm
               WHERE pm.project_id=s.scope_project_id AND pm.user_id=actor)
           )
         ))
       ));
$$;

-- ---------------------------------------------------------------------------
-- The comments of the index
-- ---------------------------------------------------------------------------

COMMENT ON TABLE "search_index" IS 'Search index for the Search screen, covering five entity types: OUTPUT, RESEARCHER, GROUP, OPPORTUNITY, PROJECT. A plain table, not a materialized view, so a publish is visible immediately instead of waiting for a refresh schedule. Triggers maintain it: sync_search_index upserts on the source rows, sync_search_index_delete removes the row when the source is deleted, guard_search_index_entity checks the polymorphic entity reference (entity_id has no foreign key because it points at five different tables). Only the current released revision of a SHARED output is indexed; an accepted but unpublished work stays out of Search and remains visible only in the owner profile. A project row is indexed while the project is running: an archived or cancelled project leaves the index. scope_type/scope_group_id/scope_project_id/audience are copied here so access filtering needs no join back to the source table. The document contains the author names, so a change to output_authors has to rebuild it (trigger sync_search_index_authors); deleting a researcher profile removes its index row even when the account is retained (trigger sync_search_index_profile_del). visible_search_index applies the same active-account requirement as can_view_output, so an unknown, NULL or inactive actor sees nothing.';

COMMENT ON COLUMN "search_index"."entity_type" IS 'Which tab the row belongs to: OUTPUT, RESEARCHER, GROUP, OPPORTUNITY, PROJECT. Constrained by the search_entity_type enum. Researcher, group and opportunity have no visibility column of their own - their access is derived from state (confirmed profile, active group, OPEN opportunity). A project row is visible to the people who reach the project: its lead, its members and the members of the group that owns it.';
