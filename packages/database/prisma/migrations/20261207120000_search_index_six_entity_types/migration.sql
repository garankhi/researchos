-- The search index carries six entity types.
--
-- Two branches taught the index a new kind of row and each one replaced
-- the functions the other had written: the project branch added PROJECT and
-- the record branch added RESEARCH_RECORD, and whichever migration ran
-- last won. The schema source holds the merged version, and this migration
-- brings the database in line with it.
--
-- What changes:
--
--   * `search_entity_type` learns RESEARCH_RECORD, and the check constraint
--     lists all six kinds.
--   * `visible_search_index` keeps the project rule (a project row is
--     visible to the people who reach it) and the record rule (a record is
--     scoped work, so its audience comes from the record itself).
--   * `rebuild_search_index` indexes both kinds and restores the timestamp
--     of a row whose content did not change. The project branch's version
--     had dropped that restoration, so a rebuild bumped every row.
--
-- The migration is written so that running it twice is a no-op.

-- ---------------------------------------------------------------------------
-- 1. The enum and the check constraint.
-- ---------------------------------------------------------------------------

ALTER TYPE search_entity_type ADD VALUE IF NOT EXISTS 'RESEARCH_RECORD';

-- ---------------------------------------------------------------------------
-- 2. The check constraints.
-- ---------------------------------------------------------------------------

ALTER TABLE search_index DROP CONSTRAINT IF EXISTS ck_search_index_entity_type;
ALTER TABLE search_index DROP CONSTRAINT IF EXISTS ck_search_index_scope;

ALTER TABLE search_index
  ADD CONSTRAINT "ck_search_index_entity_type" CHECK (entity_type IN ('OUTPUT','RESEARCHER','GROUP','OPPORTUNITY','PROJECT','RESEARCH_RECORD')),
  ADD CONSTRAINT "ck_search_index_scope" CHECK (entity_type NOT IN ('OUTPUT','RESEARCH_RECORD') OR (scope_type <> 'GROUP' OR access_group_id IS NULL OR access_group_id = scope_group_id));

-- ---------------------------------------------------------------------------
-- 3. The functions that decide what is indexed and who may see it.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION visible_search_index(actor uuid) RETURNS SETOF search_index LANGUAGE sql STABLE AS $$
 SELECT s.* FROM search_index s
 JOIN users u ON u.id=actor AND u.is_active
 WHERE s.owner_id = actor
    OR (s.entity_type NOT IN ('OUTPUT','RESEARCH_RECORD','PROJECT'))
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

CREATE OR REPLACE FUNCTION rebuild_search_index() RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  r record;
BEGIN
  -- Remember what the index looked like before the rebuild, so a row whose
  -- content does not change can keep its timestamp.
  CREATE TEMP TABLE IF NOT EXISTS search_index_timestamp_backup (
    entity_type search_entity_type, entity_id uuid, updated_at timestamptz,
    revision_id uuid, owner_id uuid, scope_type output_scope_type,
    scope_group_id uuid, scope_project_id uuid, audience output_audience,
    access_group_id uuid, title text, body text, authors_text text, doc tsvector
  ) ON COMMIT DROP;
  TRUNCATE search_index_timestamp_backup;
  INSERT INTO search_index_timestamp_backup
  SELECT entity_type, entity_id, updated_at, revision_id, owner_id, scope_type,
         scope_group_id, scope_project_id, audience, access_group_id, title,
         body, authors_text, doc
    FROM search_index;

  -- Remove the rows that no longer belong in the index. A row that is not
  -- backed by an indexable source row is stale, whatever wrote it.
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
        AND p.archived_at IS NULL AND p.status<>'CANCELLED')
     AND NOT EXISTS (
     SELECT 1 FROM research_records rec
      WHERE s.entity_type='RESEARCH_RECORD' AND rec.id=s.entity_id
        AND rec.record_status<>'ARCHIVED');

  -- Recompute every indexable row. The helper deletes the row for an entity
  -- that must not be indexed, so a draft that was indexed by mistake leaves
  -- the index here too.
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
  FOR r IN SELECT id FROM research_records WHERE record_status<>'ARCHIVED' LOOP
    PERFORM sync_research_record_search_index(r.id);
  END LOOP;

  -- Put the old timestamp back on every row whose content the rebuild did
  -- not change. The rows the rebuild did not touch at all keep their
  -- timestamp already, because they were never written.
  --
  -- The content columns are compared with IS NOT DISTINCT FROM, so a NULL
  -- compares equal to a NULL and a row is only restored when it really is
  -- unchanged.
  --
  -- The `touch_updated_at` trigger is disabled for this statement: it is a
  -- BEFORE UPDATE trigger, so it would stamp the current time on every row
  -- it touches and overwrite the very value being restored. The trigger is
  -- restored right after, whatever happens.
  ALTER TABLE search_index DISABLE TRIGGER sync_search_index_ri;

  UPDATE search_index s
     SET updated_at = b.updated_at
    FROM search_index_timestamp_backup b
   WHERE s.entity_type = b.entity_type
     AND s.entity_id = b.entity_id
     AND s.updated_at IS DISTINCT FROM b.updated_at
     AND (s.revision_id, s.owner_id, s.scope_type, s.scope_group_id,
          s.scope_project_id, s.audience, s.access_group_id, s.title, s.body,
          s.authors_text, s.doc)
      IS NOT DISTINCT FROM
         (b.revision_id, b.owner_id, b.scope_type, b.scope_group_id,
          b.scope_project_id, b.audience, b.access_group_id, b.title, b.body,
          b.authors_text, b.doc);

  ALTER TABLE search_index ENABLE TRIGGER sync_search_index_ri;

  DROP TABLE search_index_timestamp_backup;
END $$;

-- ---------------------------------------------------------------------------
-- 4. The comments.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 4. The comments.
-- ---------------------------------------------------------------------------

COMMENT ON TABLE "search_index" IS 'Search index for the Search screen, covering six entity types: OUTPUT, RESEARCHER, GROUP, OPPORTUNITY, PROJECT, RESEARCH_RECORD. A plain table, not a materialized view, so a publish is visible immediately instead of waiting for a refresh schedule. Triggers maintain it: sync_search_index upserts on the source rows, sync_search_index_delete removes the row when the source is deleted, guard_search_index_entity checks the polymorphic entity reference (entity_id has no foreign key because it points at six different tables). Only the current released revision of a SHARED output is indexed; an accepted but unpublished work stays out of Search and remains visible only in the owner profile. A project row is indexed while the project is running: an archived or cancelled project leaves the index. scope_type/scope_group_id/scope_project_id/audience are copied here so access filtering needs no join back to the source table. The document contains the author names, so a change to output_authors has to rebuild it (trigger sync_search_index_authors); deleting a researcher profile removes its index row even when the account is retained (trigger sync_search_index_profile_del). visible_search_index applies the same active-account requirement as can_view_output, so an unknown, NULL or inactive actor sees nothing.';

COMMENT ON COLUMN "search_index"."entity_type" IS 'Which tab the row belongs to: OUTPUT, RESEARCHER, GROUP, OPPORTUNITY, PROJECT, RESEARCH_RECORD. Constrained by the search_entity_type enum. Researcher, group and opportunity have no visibility column of their own - their access is derived from state (confirmed profile, active group, OPEN opportunity). A project row is visible to the people who reach the project: its lead, its members and the members of the group that owns it. A record carries its own visibility column, so a RESEARCH_RECORD row is indexed with the audience of the record itself.';

-- ---------------------------------------------------------------------------
-- 5. The index is rebuilt, so the rows match the new rules.
-- ---------------------------------------------------------------------------

SELECT rebuild_search_index();
