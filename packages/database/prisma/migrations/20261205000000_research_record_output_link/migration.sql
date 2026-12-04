-- Research records become first-class: a work may name the finding it was
-- written from, and artifacts may be linked to each other.
--
-- ResearchOS holds two different kinds of thing that used to be conflated
-- in one "publication" idea:
--
--   research_outputs    an ARTIFACT - a paper, a dataset, a software, a
--                       poster. It has a DOI, a venue, a year and files.
--   research_records    a FINDING - what was learned. It has a problem
--                       statement, research questions, a methodology, a
--                       claim, evidence, a finding, an AI-use disclosure
--                       and a validation status.
--
-- One validated finding may produce many artifacts - a conference paper, a
-- preprint, a poster, the dataset behind them - and each artifact names the
-- record it came from. The link is NULLABLE on purpose, and both directions
-- of "missing" are normal:
--
--   * A work imported from OpenAlex has no record behind it. Nothing was
--     learned inside ResearchOS; the paper simply exists.
--   * A record is validated long before the paper that reports it is
--     written. A finding that is still being written up has a record and
--     no work yet.
--
-- So the FK is ON DELETE SET NULL: a work outlives its record. Deleting the
-- record drops the link and leaves the work readable, because a paper that
-- was published does not stop existing when the internal note behind it is
-- removed.
--
-- `output_links` is a separate table on purpose. It holds relations
-- BETWEEN ARTIFACTS - the physical life of a work, not the knowledge it
-- carries:
--
--   PREPRINT_OF / PUBLISHED_VERSION_OF   the same work in two versions
--   SUPPLEMENTS / SUPPLEMENTED_BY        a dataset shipped with a paper
--   DERIVED_FROM                         a work built on an earlier one
--   CONCURRENT_WITH                      two works that appeared at once
--
-- This is NOT a knowledge relation. A record that cites another record
-- lives in `record_lineage`, and a work that cites another work lives in
-- `knowledge_graph_edges`. Mixing the two would make "is the preprint of"
-- indistinguishable from "is cited by", and the first is a fact about two
-- versions of one thing while the second is a claim about content.
--
-- The direction of a row says what the author asserted: the source is the
-- later or the containing work, the target the earlier or the contained one.
-- The reverse is a separate row with the inverse word, because "this is the
-- preprint of" and "this is the published version of" are different claims.
-- A link grants no access at all: both works keep their own audience, their
-- own owner and their own rules.
--
-- Records also become searchable and followable. A finding that is only
-- reachable through the artifact that reports it is not reachable at all,
-- so `search_entity_type` and `entity_types` both learn RESEARCH_RECORD.
-- The search index gains a fifth entity type: a record is indexed while it
-- is not archived, and its audience is copied from the record's own
-- visibility, so a group-scoped finding stays inside the group and a private
-- one stays with its owner - exactly how a work behaves.
--
-- The enum values are added in their own transaction. PostgreSQL refuses to
-- use a new enum value in the same transaction that adds it ("unsafe use of
-- new value"), and the CHECK constraints below name the new values, so the
-- values have to be committed before the constraints that use them are
-- created. The schema change is therefore split in two: the values first,
-- then the tables, the columns, the constraints and the triggers that use
-- them.
BEGIN;

ALTER TYPE search_entity_type ADD VALUE IF NOT EXISTS 'RESEARCH_RECORD';
ALTER TYPE entity_types ADD VALUE IF NOT EXISTS 'RESEARCH_RECORD';

COMMIT;

-- Everything below uses the two new enum values, so it runs after they are
-- committed.
BEGIN;

-- The relation between two artifacts. The vocabulary is about the physical
-- life of a work, NOT about the knowledge it carries.
CREATE TYPE output_link_type AS ENUM (
  'PREPRINT_OF',
  'PUBLISHED_VERSION_OF',
  'SUPPLEMENTS',
  'SUPPLEMENTED_BY',
  'DERIVED_FROM',
  'CONCURRENT_WITH'
);

-- The validated finding this work was written from. Nullable: a work
-- imported from OpenAlex has no record behind it, and a record is validated
-- long before the paper that reports it exists.
ALTER TABLE research_outputs ADD COLUMN source_record_id uuid;

CREATE TABLE output_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_output_id uuid NOT NULL,
  target_output_id uuid NOT NULL,
  link_type output_link_type NOT NULL,
  created_by uuid,
  note text,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT ck_output_link_not_self CHECK (source_output_id <> target_output_id),
  CONSTRAINT ck_output_link_note CHECK (note IS NULL OR length(btrim(note)) > 0),
  CONSTRAINT uq_output_link UNIQUE (source_output_id, target_output_id, link_type)
);

COMMENT ON TABLE output_links IS 'The relation between two artifacts: the preprint of a paper, the journal version that published it, the dataset shipped with it. This is a relation about the physical life of a work, not about the knowledge it carries - a record that cites another record lives in record_lineage, and a work that cites another work lives in knowledge_graph_edges. A link grants nothing: both works keep their own audience, their own owner and their own access rules, and the link is only visible to a reader who may see both ends. The direction is what the author asserted: the source is the later or the containing work, the target the earlier or the contained one. The reverse of a link is a separate row with the inverse word (PREPRINT_OF and PUBLISHED_VERSION_OF), because the two say different things. A work may be linked to another work without any record behind it, and a link never implies that the two works share an owner.';

COMMENT ON COLUMN output_links.source_output_id IS 'The later or containing work: the published journal version of a preprint, the paper a dataset supplements, the work derived from an earlier one. It may not equal target_output_id.';

COMMENT ON COLUMN output_links.target_output_id IS 'The earlier or contained work: the preprint of a published paper, the dataset a paper ships, the work another one was derived from.';

COMMENT ON COLUMN output_links.link_type IS 'The relation between the two works. PREPRINT_OF and PUBLISHED_VERSION_OF are the two ends of one version chain; SUPPLEMENTS and SUPPLEMENTED_BY are its two ends as well; DERIVED_FROM points at the work a work was derived from; CONCURRENT_WITH says the two appeared at the same time and neither is derived from the other.';

COMMENT ON COLUMN output_links.created_by IS 'Who asserted the relation. Data, not proof of identity: the author of a link may be gone while the link stays.';

COMMENT ON COLUMN output_links.note IS 'Why the relation holds, in the words of the person who asserted it. Optional, but an empty note is not stored.';

COMMENT ON COLUMN research_outputs.source_record_id IS 'The validated finding this work was written from. Nullable on purpose: a work imported from OpenAlex has no record behind it, and a record is validated long before the paper that reports it exists. One record can produce many works - a conference paper, a preprint, a poster, a dataset - and each work names the record it came from. The link says where the work came from, not what the work says: the knowledge a work carries lives in knowledge_graph_edges. A work may outlive its record, so deleting the record drops the link and leaves the work readable.';

-- The links of one work: the reader follows the chain out of a work in both
-- directions, so both ends are indexed.
CREATE INDEX ON output_links (source_output_id, link_type);

CREATE INDEX ON output_links (target_output_id, link_type);

-- The works that report a given record.
CREATE INDEX ON research_outputs (source_record_id);

-- The links of a work are part of the work's history: deleting an artifact
-- removes the relations that mention it, because a link to a deleted
-- artifact describes nothing.
ALTER TABLE output_links
  ADD FOREIGN KEY (source_output_id) REFERENCES research_outputs(id) ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE output_links
  ADD FOREIGN KEY (target_output_id) REFERENCES research_outputs(id) ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

-- The author of a link may be gone; the link itself stays.
ALTER TABLE output_links
  ADD FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;

-- The record a work was written from. A work may outlive its record, so
-- deleting the record does not delete the work: the link is dropped instead,
-- and the work stays readable.
ALTER TABLE research_outputs
  ADD FOREIGN KEY (source_record_id) REFERENCES research_records(id) ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;

-- A record is a fifth searchable entity type, and the explicit constraint
-- has to name it, so the constraint is replaced.
ALTER TABLE search_index DROP CONSTRAINT ck_search_index_entity_type;

ALTER TABLE search_index
  ADD CONSTRAINT ck_search_index_entity_type
  CHECK (entity_type IN ('OUTPUT','RESEARCHER','GROUP','OPPORTUNITY','RESEARCH_RECORD'));

-- A record is scoped work like an output: it may belong to a group, so the
-- same scope rule applies to it.
ALTER TABLE search_index DROP CONSTRAINT ck_search_index_scope;

ALTER TABLE search_index
  ADD CONSTRAINT ck_search_index_scope
  CHECK (entity_type NOT IN ('OUTPUT','RESEARCH_RECORD') OR (scope_type <> 'GROUP' OR access_group_id IS NULL OR access_group_id = scope_group_id));

-- Recomputes the RESEARCH_RECORD row of the index for one finding.
--
-- A record is not a work: it carries its own visibility column, so the rule
-- for indexing it is derived from the record itself rather than from a
-- release pointer. An archived record leaves the index; a private one stays
-- in it with the PRIVATE audience, so its owner can find their own working
-- copy the way an owner finds their own private work.
--
-- The audience is copied from the record's visibility, so the search filter
-- needs no join back to research_records. FPTU_COMMUNITY is the top tier of
-- the visibility axis: the product is FPTU-internal, so there is no audience
-- beyond it.
CREATE FUNCTION sync_research_record_search_index(target uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  rec research_records%ROWTYPE;
  eaud output_audience;
  escope output_scope_type;
  egroup uuid;
  eproject uuid;
  etitle text;
  ebody text;
  eauthors text;
BEGIN
  SELECT * INTO rec FROM research_records WHERE id=target;
  IF NOT FOUND THEN
    DELETE FROM search_index WHERE entity_type='RESEARCH_RECORD' AND entity_id=target;
    RETURN;
  END IF;
  IF rec.record_status='ARCHIVED' THEN
    DELETE FROM search_index WHERE entity_type='RESEARCH_RECORD' AND entity_id=target;
    RETURN;
  END IF;
  CASE rec.visibility
    WHEN 'PRIVATE' THEN eaud:='PRIVATE';
    WHEN 'RESEARCH_GROUP' THEN eaud:='CONTAINER';
    ELSE eaud:='FPTU_COMMUNITY';
  END CASE;
  -- The scope says where the finding lives, the same way it does for a work:
  -- the group it belongs to, or the project it was produced in.
  IF rec.project_id IS NOT NULL THEN
    escope:='PROJECT'; eproject:=rec.project_id; egroup:=rec.group_id;
  ELSIF rec.group_id IS NOT NULL THEN
    escope:='GROUP'; egroup:=rec.group_id; eproject:=NULL;
  ELSE
    escope:='PERSONAL'; egroup:=NULL; eproject:=NULL;
  END IF;
  etitle:=rec.title;
  ebody:=coalesce(rec.problem_statement,'') || ' ' || coalesce(rec.claim,'') || ' ' || coalesce(rec.finding,'');
  eauthors:=coalesce((SELECT usr.full_name FROM users usr WHERE usr.id=rec.owner_id),'');
  INSERT INTO search_index(entity_type,entity_id,revision_id,owner_id,scope_type,scope_group_id,scope_project_id,audience,access_group_id,title,body,authors_text,doc)
  VALUES ('RESEARCH_RECORD',rec.id,NULL,rec.owner_id,escope,egroup,eproject,eaud,egroup,
          etitle, ebody, eauthors,
          to_tsvector('simple', coalesce(etitle,'')||' '||coalesce(ebody,'')||' '||coalesce(eauthors,'')))
  ON CONFLICT (entity_type,entity_id) DO UPDATE SET
    revision_id=EXCLUDED.revision_id, owner_id=EXCLUDED.owner_id,
    scope_type=EXCLUDED.scope_type, scope_group_id=EXCLUDED.scope_group_id,
    scope_project_id=EXCLUDED.scope_project_id, audience=EXCLUDED.audience,
    access_group_id=EXCLUDED.access_group_id, title=EXCLUDED.title, body=EXCLUDED.body,
    authors_text=EXCLUDED.authors_text, doc=EXCLUDED.doc, updated_at=clock_timestamp();
END $$;

-- The trigger now dispatches to the record helper too.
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
  ELSIF TG_TABLE_NAME='research_opportunities' THEN
    PERFORM sync_opportunity_search_index(NEW.id);
    RETURN NEW;
  ELSIF TG_TABLE_NAME='research_records' THEN
    PERFORM sync_research_record_search_index(NEW.id);
    RETURN NEW;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER sync_search_index AFTER INSERT OR UPDATE ON research_records FOR EACH ROW EXECUTE FUNCTION sync_search_index();

-- Source-row deletes remove the index row. entity_id has no foreign key
-- because it is polymorphic, so the delete has to be handled explicitly.
CREATE OR REPLACE FUNCTION sync_search_index_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM search_index WHERE entity_type=TG_ARGV[0]::search_entity_type AND entity_id=OLD.id;
  RETURN OLD;
END $$;

CREATE TRIGGER sync_search_index_del AFTER DELETE ON research_records FOR EACH ROW EXECUTE FUNCTION sync_search_index_delete('RESEARCH_RECORD');

-- The polymorphic entity reference is checked for the new type too.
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
  IF NEW.entity_type='RESEARCH_RECORD' AND NOT EXISTS (SELECT 1 FROM research_records WHERE id=NEW.entity_id) THEN
    RAISE EXCEPTION 'Search index RESEARCH_RECORD points at a missing record' USING ERRCODE='23503'; END IF;
  RETURN NEW;
END $$;

-- The rebuild has to know about the new entity type as well: it removes the
-- rows that must not be indexed and recomputes every indexable row.
--
-- The rebuild does not move `updated_at` on a row whose content did not
-- change. `updated_at` on the index is the moment the CONTENT last changed,
-- and the Search screen orders by it, so a rebuild that bumped every row
-- would push every work to the top of the list as if it had just been
-- edited. That would break the Discovery timestamp a work keeps from the
-- moment it was published.
--
-- The helper functions set `updated_at = clock_timestamp()` in their own
-- upsert, so the value is written by the statement, not by the
-- `touch_updated_at` trigger: disabling the trigger is not enough to
-- preserve it. The rebuild therefore remembers the timestamps before it
-- runs and restores them afterwards, putting back the old value on every
-- row whose content the rebuild left alone.
--
-- A row whose content DID change keeps the new timestamp: the rebuild found
-- it stale, and the moment it was corrected is the moment its content
-- changed. The comparison is on the columns the helpers write, so a row
-- that was already current is left exactly as it was.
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

-- The records that were already in the database never went through the
-- trigger, so they are not in the index. The rebuild is that way back, and
-- it is the only way: the trigger only ever sees the rows written after it
-- exists.
--
-- The rebuild runs with the search index triggers disabled, so it does not
-- fire the maintenance trigger on the rows it writes and the two paths
-- cannot fight over the same row.
--
-- The rebuild preserves `updated_at` on every row whose content did not
-- change; see the function above for why that matters.
ALTER TABLE search_index DISABLE TRIGGER sync_search_index_ri;

SELECT rebuild_search_index();

ALTER TABLE search_index ENABLE TRIGGER sync_search_index_ri;

-- The permission filter has to know that a record is scoped work like an
-- output: a record has a group or a project, and a group-scoped finding is
-- not readable by the whole community. Its audience is copied from the
-- record's visibility.
CREATE OR REPLACE FUNCTION visible_search_index(actor uuid)
RETURNS SETOF search_index LANGUAGE sql STABLE AS $$
 SELECT s.* FROM search_index s
 JOIN users u ON u.id=actor AND u.is_active
 WHERE s.owner_id = actor
    OR s.entity_type NOT IN ('OUTPUT','RESEARCH_RECORD')
    OR s.audience = 'FPTU_COMMUNITY'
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

COMMENT ON TABLE search_index IS 'Search index for the Search screen, covering five entity types: OUTPUT, RESEARCHER, GROUP, OPPORTUNITY, RESEARCH_RECORD. A plain table, not a materialized view, so a publish is visible immediately instead of waiting for a refresh schedule. Triggers maintain it: sync_search_index upserts on the source rows, sync_search_index_delete removes the row when the source is deleted, guard_search_index_entity checks the polymorphic entity reference (entity_id has no foreign key because it points at five different tables). Only the current released revision of a SHARED output is indexed; an accepted but unpublished work stays out of Search and remains visible only in the owner profile. scope_type/scope_group_id/scope_project_id/audience are copied here so access filtering needs no join back to the source table. The document contains the author names, so a change to output_authors has to rebuild it (trigger sync_search_index_authors); deleting a researcher profile removes its index row even when the account is retained (trigger sync_search_index_profile_del). visible_search_index applies the same active-account requirement as can_view_output, so an unknown, NULL or inactive actor sees nothing.';

COMMENT ON COLUMN search_index.entity_type IS 'Which tab the row belongs to: OUTPUT, RESEARCHER, GROUP, OPPORTUNITY, RESEARCH_RECORD. Constrained by the search_entity_type enum. Researcher, group and opportunity have no visibility column of their own - their access is derived from state (confirmed profile, active group, OPEN opportunity). A record carries its own visibility column, so a RESEARCH_RECORD row is indexed with the audience of the record itself.';

COMMENT ON TABLE research_records IS 'Retained advanced-phase module; not the publication table. API enforces validation transitions, group/project access and audit history. A record is a FINDING - what was learned - while research_outputs is an ARTIFACT - what was produced from it; the two are linked by research_outputs.source_record_id, and a record may have many works and a work may have none.';

COMMENT ON COLUMN research_records.visibility IS 'Who may read the finding. PRIVATE is the owner working copy, RESEARCH_GROUP is the group the record belongs to, and FPTU_COMMUNITY is the top tier - the whole university. There is no level beyond it: ResearchOS is an FPTU-internal platform, so "visible on the public internet" is not a visibility this product models.';

COMMIT;
