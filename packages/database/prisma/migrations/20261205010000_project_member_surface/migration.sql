-- The project members surface and the project hub read model (RES-212).
--
-- A research project already had everything the CRUD needs: a code, a
-- title, a type, a group, a direction, a lead, a funding source, a
-- budget, a start and an end date, a status and an archive stamp. Most of
-- that was never indexed, though, and the read model of the project hub
-- is a list of projects filtered three ways: by the lead who runs them, by
-- the group that owns them, and by the membership of the person reading.
--
-- The indexes below are those three filters. Each one carries an index
-- whose leading column is the column that carries the filter, which is the
-- rule the schema follows everywhere else: a column that is used to filter
-- by permission needs an index.
--
--   * `lead_id` - the projects the caller runs.
--   * `group_id` - the projects of the group the caller leads.
--   * `project_members (user_id, project_id)` - the projects the caller is
--     a member of. That index already exists; it is the index that carries
--     the membership filter, so no second index is added for it.
--
-- The `archived_at` column is the second column of the lead and group
-- indexes on purpose. An archived project is not somewhere to post: it is
-- retained, but it is not a candidate for the list of containers a poster
-- may choose from. The list that offers those containers reads the active
-- rows and orders them by the archive column, so the index carries that
-- ordering instead of the database sorting the rows afterwards.
--
-- The partial index `idx_research_projects_active` is the archive rule
-- itself: it holds only the projects that are not archived, so the "post
-- somewhere" list never touches an archived project at all.
--
-- The `PROJECT_UPDATED` member of the `research_update_type` enum already
-- existed, and the ledger already constrained its shape: a project event
-- carries a project and nothing else. What was missing was the writer.
-- Nothing produced the event, so the follow and the digest stream could
-- not carry project activity even though the vocabulary was ready for it.
--
-- The event is written straight into the ledger rather than through the
-- outbox. The outbox path publishes a *pending* row that the worker later
-- moves into the ledger, and the pending table has no project column to
-- carry the subject; the ledger row does, and `guard_digest_item` reads it
-- to label the digest subject as a PROJECT. The worker is a separate
-- application and this is the database layer, so the event is written
-- where the subject can be carried.
--
-- The key is the project and a per-project counter, so a replay cannot
-- duplicate the event. The counter is read under an advisory lock, so two
-- concurrent changes of the same project cannot pick the same number.
--
-- A change only counts when it changes the meaning of the project: its
-- title, its scope, its people, its money, its dates or its state. A write
-- that touches none of them is not an event, and it does not deserve a
-- place in anyone's stream.
BEGIN;

-- ---------------------------------------------------------------------------
-- The indexes of the project hub read model
-- ---------------------------------------------------------------------------

CREATE INDEX "idx_research_projects_lead"
  ON "research_projects" ("lead_id", "archived_at");

CREATE INDEX "idx_research_projects_group"
  ON "research_projects" ("group_id", "archived_at");

CREATE INDEX "idx_research_projects_direction"
  ON "research_projects" ("direction_id");

-- The archive rule: the active projects only, in the order the "post
-- somewhere" list offers them.
CREATE INDEX "idx_research_projects_active"
  ON "research_projects" ("created_at") WHERE "archived_at" IS NULL;

-- ---------------------------------------------------------------------------
-- The project activity event
-- ---------------------------------------------------------------------------

CREATE FUNCTION emit_project_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE existing integer; meaningful boolean;
BEGIN
 IF TG_OP='INSERT' THEN
   meaningful := true;
 ELSE
   meaningful := (NEW.title, NEW.code, NEW.project_type, NEW.group_id, NEW.direction_id, NEW.lead_id,
                  NEW.funding_source, NEW.budget_amount, NEW.start_date, NEW.end_date, NEW.status, NEW.archived_at)
                 IS DISTINCT FROM
                 (OLD.title, OLD.code, OLD.project_type, OLD.group_id, OLD.direction_id, OLD.lead_id,
                  OLD.funding_source, OLD.budget_amount, OLD.start_date, OLD.end_date, OLD.status, OLD.archived_at);
 END IF;
 IF NOT meaningful THEN RETURN NEW; END IF;

 PERFORM pg_advisory_xact_lock(hashtext('researchos:project-event:' || NEW.id::text)::bigint);

 SELECT count(*) INTO existing FROM research_updates
  WHERE event_type='PROJECT_UPDATED' AND project_id=NEW.id;

 INSERT INTO research_updates (event_key, event_type, actor_id, project_id, occurred_at)
 VALUES ('project:' || NEW.id::text || ':' || existing::text, 'PROJECT_UPDATED', NEW.lead_id, NEW.id, clock_timestamp())
 ON CONFLICT (event_key) DO NOTHING;

 RETURN NEW;
END $$;

CREATE TRIGGER emit_project_update AFTER INSERT OR UPDATE ON research_projects
  FOR EACH ROW EXECUTE FUNCTION emit_project_update();

-- ---------------------------------------------------------------------------
-- The comments that say what the surface means
-- ---------------------------------------------------------------------------

COMMENT ON COLUMN "research_projects"."archived_at" IS 'An archived project is retained but is not somewhere to post: it is kept out of the container list.';

COMMENT ON COLUMN "project_members"."role" IS 'The role the member holds in the project. It is the expected role type, not the group membership role.';

COMMENT ON TABLE "project_members" IS 'Project leadership remains research_projects.lead_id; membership is independent of group membership.';

COMMIT;
