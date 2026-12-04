#!/usr/bin/env python3
"""Resolve the ResearchOS.sql merge conflicts onto one schema with six entity types.

`dev` indexed five entity types and the branch indexed five as well, but
they are not the same five: dev has PROJECT, the branch has RESEARCH_RECORD.
The merged schema keeps both, so every list of entity types becomes six and
every access rule learns the other's shape.

Each conflict is resolved by hand below — the union is not always the
right merge for SQL, because the two sides wrote mutually exclusive
visibility rules for the same function body.
"""
import re
import sys

PATH = "docs/database/ResearchOS.sql"

# Each entry is the replacement text for one conflict, in file order.
RESOLUTIONS = [
    # 1. The enum gains both values.
    """  'PROJECT',
  'RESEARCH_RECORD'
""",
    # 2. The check constraints list both, and the scope check exempts both
    #    scoped-work kinds.
    """  CONSTRAINT "ck_search_index_entity_type" CHECK (entity_type IN ('OUTPUT','RESEARCHER','GROUP','OPPORTUNITY','PROJECT','RESEARCH_RECORD')),
  CONSTRAINT "ck_search_index_scope" CHECK (entity_type NOT IN ('OUTPUT','RESEARCH_RECORD') OR (scope_type <> 'GROUP' OR access_group_id IS NULL OR access_group_id = scope_group_id)),
""",
    # 3. The table comment names six types; the column comment keeps both
    #    visibility rules.
    """COMMENT ON TABLE "search_index" IS 'Search index for the Search screen, covering six entity types: OUTPUT, RESEARCHER, GROUP, OPPORTUNITY, PROJECT, RESEARCH_RECORD. A plain table, not a materialized view, so a publish is visible immediately instead of waiting for a refresh schedule. Triggers maintain it: sync_search_index upserts on the source rows, sync_search_index_delete removes the row when the source is deleted, guard_search_index_entity checks the polymorphic entity reference (entity_id has no foreign key because it points at six different tables). Only the current released revision of a SHARED output is indexed; an accepted but unpublished work stays out of Search and remains visible only in the owner profile. A project row is indexed while the project is running: an archived or cancelled project leaves the index. scope_type/scope_group_id/scope_project_id/audience are copied here so access filtering needs no join back to the source table. The document contains the author names, so a change to output_authors has to rebuild it (trigger sync_search_index_authors); deleting a researcher profile removes its index row even when the account is retained (trigger sync_search_index_profile_del). visible_search_index applies the same active-account requirement as can_view_output, so an unknown, NULL or inactive actor sees nothing.';

COMMENT ON COLUMN "search_index"."entity_type" IS 'Which tab the row belongs to: OUTPUT, RESEARCHER, GROUP, OPPORTUNITY, PROJECT, RESEARCH_RECORD. Constrained by the search_entity_type enum. Researcher, group and opportunity have no visibility column of their own - their access is derived from state (confirmed profile, active group, OPEN opportunity). A project row is visible to the people who reach the project: its lead, its members and the members of the group that owns it. A record carries its own visibility column, so a RESEARCH_RECORD row is indexed with the audience of the record itself.';
""",
    # 4. Both access rules are explained.
    """-- A project row is different again: a project is a container of its own, so
-- it is visible exactly to the people who reach it - a project leader, a
-- project member, and a member of the group that owns it. That is the same
-- triple the output scope uses for a PROJECT-scoped work, so the project
-- row reuses that branch rather than inventing a rule of its own.
--
-- A RESEARCH_RECORD row is scoped work like an OUTPUT row: a record has a
-- group or a project, and a group-scoped finding is not readable by the
-- whole community. Its audience is copied from the record's visibility.
""",
    # 5. The visibility filter keeps dev's project branch and the branch's
    #    rule that a record is scoped work rather than a public row.
    """    OR (s.entity_type NOT IN ('OUTPUT','RESEARCH_RECORD','PROJECT'))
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
""",
    # 6. Both kinds are described in the sync trigger's header comment.
    """--   PROJECT       indexed while the project runs: it is neither archived nor
--                 cancelled. Visibility is not public - a project is a
--                 container of its own, so its row is visible to the people
--                 who reach it. The owner is the project lead.
--
--   RESEARCH_RECORD indexed when the record is not archived. Its audience is
--                 copied from the record's own visibility, so a group-scoped
--                 finding stays inside the group and a private one stays with
--                 its owner. The owner is the researcher the record belongs to.
--
-- Drafts (accepted but not published), unconfirmed profiles, archived groups,
-- non-open opportunities, finished projects and archived records stay out of
-- the index by
""",
    # 7. Two separate functions: dev's project sync and the branch's record
    #    sync. Each keeps its own tail, which follows outside the conflict.
    """CREATE FUNCTION sync_project_search_index(target uuid) RETURNS void LANGUAGE plpgsql AS $$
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

-- Recomputes the RESEARCH_RECORD row of the index for one finding.
--
-- A record is not a work: it carries its own visibility column, so the
-- rule for indexing it is derived from the record itself rather than
-- from a release pointer. An archived record leaves the index; a private
-- one stays in it with the PRIVATE audience, so its owner can find their
-- own working copy the way an owner finds their own private work.
--
-- The audience is copied from the record's visibility, so the search
-- filter needs no join back to research_records. FPTU_COMMUNITY is the
-- top tier of the visibility axis: the product is FPTU-internal, so
-- there is no audience beyond it.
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
  -- The scope says where the finding lives, the same way it does for a
  -- work: the group it belongs to, or the project it was produced in.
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
""",
    # 8. The sync trigger handles both source tables.
    """  ELSIF TG_TABLE_NAME='research_projects' THEN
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
  ELSIF TG_TABLE_NAME='research_records' THEN
    PERFORM sync_research_record_search_index(NEW.id);
    RETURN NEW;
""",
    # 9. Both triggers are created.
    """CREATE TRIGGER sync_search_index AFTER INSERT OR UPDATE ON research_projects FOR EACH ROW EXECUTE FUNCTION sync_search_index();
CREATE TRIGGER sync_search_index AFTER INSERT OR UPDATE OR DELETE ON project_members FOR EACH ROW EXECUTE FUNCTION sync_search_index();
CREATE TRIGGER sync_search_index AFTER INSERT OR UPDATE ON research_records FOR EACH ROW EXECUTE FUNCTION sync_search_index();
""",
    # 10. Both delete triggers are created.
    """CREATE TRIGGER sync_search_index_del AFTER DELETE ON research_projects FOR EACH ROW EXECUTE FUNCTION sync_search_index_delete('PROJECT');
CREATE TRIGGER sync_search_index_del AFTER DELETE ON research_records FOR EACH ROW EXECUTE FUNCTION sync_search_index_delete('RESEARCH_RECORD');
""",
    # 11. The guard checks both kinds.
    """  IF NEW.entity_type='PROJECT' AND NOT EXISTS (SELECT 1 FROM research_projects WHERE id=NEW.entity_id) THEN
    RAISE EXCEPTION 'Search index PROJECT points at a missing project' USING ERRCODE='23503'; END IF;
  IF NEW.entity_type='RESEARCH_RECORD' AND NOT EXISTS (SELECT 1 FROM research_records WHERE id=NEW.entity_id) THEN
    RAISE EXCEPTION 'Search index RESEARCH_RECORD points at a missing record' USING ERRCODE='23503'; END IF;
""",
    # 12. The stale-row cleanup keeps both kinds.
    """     SELECT 1 FROM research_projects p
      WHERE s.entity_type='PROJECT' AND p.id=s.entity_id
        AND p.archived_at IS NULL AND p.status<>'CANCELLED')
     AND NOT EXISTS (
     SELECT 1 FROM research_records rec
      WHERE s.entity_type='RESEARCH_RECORD' AND rec.id=s.entity_id
        AND rec.record_status<>'ARCHIVED');
""",
    # 13. The rebuild recomputes both kinds, then restores the timestamps.
    """  FOR r IN SELECT id FROM research_projects WHERE archived_at IS NULL AND status<>'CANCELLED' LOOP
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
""",
]

PATTERN = re.compile(
    r"^<<<<<<< [^\n]*\n(.*?)^=======\n(.*?)^>>>>>>> [^\n]*\n", re.S | re.M
)


def main() -> int:
    text = open(PATH).read()
    matches = list(PATTERN.finditer(text))
    if len(matches) != len(RESOLUTIONS):
        print(
            f"expected {len(RESOLUTIONS)} conflicts, found {len(matches)}",
            file=sys.stderr,
        )
        return 1
    out, pos = [], 0
    for match, replacement in zip(matches, RESOLUTIONS):
        out.append(text[pos : match.start()])
        out.append(replacement)
        pos = match.end()
    out.append(text[pos:])
    open(PATH, "w").write("".join(out))
    print(f"resolved {len(matches)} conflicts in {PATH}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
