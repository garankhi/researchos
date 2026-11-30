-- The academic rank, the academic degree and the research majors.
--
-- The rank (hoc ham) and the degree (hoc vi) were free text. A researcher
-- could type "PGS", "GS", "PhD" or "Associate Professor" into the same
-- column, so the value meant whatever the person who typed it meant, and
-- every consumer — the profile header, the CV export, the search index —
-- had to guess at it.
--
-- They are closed sets, so they become enums. The stored value is the
-- code; the labels are resolved per locale at display time, which is what
-- lets the English interface say "Assoc. Prof." and the Vietnamese one
-- say "PGS." without either being a fact about the researcher.
--
-- The majors (linh vuc chuyen mon) are the research **subfields** — the
-- second level of the taxonomy — that a researcher specializes in. They
-- are a table rather than an array on the profile because the subfield
-- has to be a real row: the foreign key is what keeps a major from
-- pointing at a taxonomy entry that does not exist.
--
-- The majors are deliberately not the same thing as `research_interests`.
-- An interest is a **topic** (the third level), carries a status and a
-- provenance, and changes as the researcher's work does. A major is what
-- the researcher is qualified in, and it is stable for as long as they
-- hold the post.
BEGIN;

-- ---------------------------------------------------------------------------
-- The two enums
-- ---------------------------------------------------------------------------

CREATE TYPE academic_rank AS ENUM (
  'NONE',
  'ASSOC_PROF',
  'PROF'
);

-- NONE is the "holds no degree" state, the counterpart of the rank's NONE.
-- It is a value rather than NULL so that both columns can be NOT NULL with
-- a default, and so the API never has to carry two shapes for the same fact.
--
-- The medical degrees (MD, PHARMD) are not here yet: they are degrees in
-- their own right and join when the medicine and pharmacy tracks are
-- onboarded.
CREATE TYPE academic_degree AS ENUM (
  'NONE',
  'BACHELOR',
  'MASTER',
  'PHD',
  'DSC'
);

-- ---------------------------------------------------------------------------
-- The columns
-- ---------------------------------------------------------------------------

-- The new columns are added as text first and converted at the end. Going
-- straight to the enum type would mean the backfill could not write a code
-- that the type did not yet accept, and the mapping below is not a simple
-- cast.
ALTER TABLE "users"
  ADD COLUMN "academic_rank_new" text,
  ADD COLUMN "academic_degree_new" text;

-- ---------------------------------------------------------------------------
-- The backfill
-- ---------------------------------------------------------------------------
--
-- The legacy columns were read by people, and they were read inconsistently.
-- The values in the wild:
--
--   academic_title    academic_degree    meaning
--   ---------------   ---------------    -------------------------------------
--   'PGS'             'TS'               correct: associate professor, PhD
--   'TS'              'PGS'              the two were swapped
--   'ThS'             'TS'               the title held a degree, not a rank
--   NULL              NULL               nothing recorded
--
-- So neither legacy column can be mapped on its own: a value has to be
-- classified before it can be assigned, and the classification depends on
-- both columns together.
--
-- The rule is: classify each legacy value as either a rank or a degree, then
-- take the rank from whichever column holds one and the degree from whichever
-- column holds one. A value that cannot be classified at all is dropped
-- rather than guessed at — a wrong honorific is worse than a missing one.
--
-- The legacy spellings are matched loosely, because the column was free text
-- and both the abbreviations and the full forms were typed into it.
UPDATE "users" u SET
  "academic_rank_new" = CASE
    -- A rank in the title column.
    WHEN btrim(u."academic_title") ~* '^(PGS|Ph[oó] Gi[aá]o s[uư]|Associate Professor|Asst\.? Prof\.?)$' THEN 'ASSOC_PROF'
    -- A rank in the title column, the professor spellings.
    WHEN btrim(u."academic_title") ~* '^(GS|Gi[aá]o s[uư]|Professor|Prof\.?)$' THEN 'PROF'
    -- A rank in the degree column: the two columns were swapped.
    WHEN btrim(u."academic_degree") ~* '^(PGS|Ph[oó] Gi[aá]o s[uư]|Associate Professor|Asst\.? Prof\.?)$' THEN 'ASSOC_PROF'
    WHEN btrim(u."academic_degree") ~* '^(GS|Gi[aá]o s[uư]|Professor|Prof\.?)$' THEN 'PROF'
    ELSE 'NONE'
  END,
  "academic_degree_new" = CASE
    -- A degree in the degree column: the authoritative one.
    WHEN btrim(u."academic_degree") ~* '^(C[uử] nh[aâ]n|K[ỷy] s[uư]|Bachelor|B\.?Sc\.?)$' THEN 'BACHELOR'
    WHEN btrim(u."academic_degree") ~* '^(ThS|Th[aạ]c s[iĩ]|Master|M\.?Sc\.?)$' THEN 'MASTER'
    WHEN btrim(u."academic_degree") ~* '^(TSKH|Ti[eế]n s[iĩ] Khoa học|Doctor of Science|D\.?Sc\.?)$' THEN 'DSC'
    WHEN btrim(u."academic_degree") ~* '^(TS|Ti[eế]n s[iĩ]|Ph\.?D\.?|Doctor of Philosophy|PhD)$' THEN 'PHD'
    -- A degree in the title column: the title held a degree.
    WHEN btrim(u."academic_title") ~* '^(C[uử] nh[aâ]n|K[ỷy] s[uư]|Bachelor|B\.?Sc\.?)$' THEN 'BACHELOR'
    WHEN btrim(u."academic_title") ~* '^(ThS|Th[aạ]c s[iĩ]|Master|M\.?Sc\.?)$' THEN 'MASTER'
    WHEN btrim(u."academic_title") ~* '^(TSKH|Ti[eế]n s[iĩ] Khoa học|Doctor of Science|D\.?Sc\.?)$' THEN 'DSC'
    WHEN btrim(u."academic_title") ~* '^(TS|Ti[eế]n s[iĩ]|Ph\.?D\.?|Doctor of Philosophy|PhD)$' THEN 'PHD'
    ELSE 'NONE'
  END;

-- The old columns are dropped only after the values are safely on the new
-- ones. `academic_title` has no counterpart in the new shape: the rank
-- replaces it.
ALTER TABLE "users" DROP COLUMN "academic_title";

-- The degree column keeps its name but changes its type, so the API and the
-- worker keep reading the field they already read.
ALTER TABLE "users" DROP COLUMN "academic_degree";

ALTER TABLE "users" RENAME COLUMN "academic_rank_new" TO "academic_rank";

ALTER TABLE "users" RENAME COLUMN "academic_degree_new" TO "academic_degree";

-- The columns are converted to the enum types after the backfill, so the
-- backfill can write a code the type does not yet accept.
ALTER TABLE "users"
  ALTER COLUMN "academic_rank" TYPE academic_rank USING "academic_rank"::academic_rank,
  ALTER COLUMN "academic_degree" TYPE academic_degree USING "academic_degree"::academic_degree;

-- The defaults and the NOT NULL are set after the conversion, so the
-- literal is cast to the enum rather than left as text.
ALTER TABLE "users"
  ALTER COLUMN "academic_rank" SET DEFAULT 'NONE'::academic_rank,
  ALTER COLUMN "academic_rank" SET NOT NULL,
  ALTER COLUMN "academic_degree" SET DEFAULT 'NONE'::academic_degree,
  ALTER COLUMN "academic_degree" SET NOT NULL;

COMMENT ON COLUMN "users"."academic_rank" IS 'The academic rank (hoc ham): NONE, ASSOC_PROF or PROF. A closed set — the labels are resolved per locale at display time, and the code is the stored contract.';

COMMENT ON COLUMN "users"."academic_degree" IS 'The academic degree (hoc vi): NONE, BACHELOR, MASTER, PHD or DSC. A closed set, independent of the rank — a degree is earned, a rank is appointed.';

-- ---------------------------------------------------------------------------
-- The majors
-- ---------------------------------------------------------------------------

CREATE TABLE "researcher_profile_majors" (
  "user_id" uuid NOT NULL,
  "subfield_id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  PRIMARY KEY ("user_id", "subfield_id")
);

ALTER TABLE "researcher_profile_majors" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "researcher_profile_majors" ADD FOREIGN KEY ("subfield_id") REFERENCES "research_subfields" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

-- The index on the subfield is for the reverse lookup: the readers of a
-- subfield, when the taxonomy is browsed from the field side.
CREATE INDEX ON "researcher_profile_majors" ("subfield_id");

-- ---------------------------------------------------------------------------
-- The Vietnamese name on the topics
-- ---------------------------------------------------------------------------

-- The fields and the subfields already carry `name_vi`; the topics did not.
-- It is added here for the same reason: the taxonomy is read in both
-- languages, and the fallback to the English name lives in the application.
ALTER TABLE "research_topics" ADD COLUMN "name_vi" varchar(255);

-- ---------------------------------------------------------------------------
-- The search index
-- ---------------------------------------------------------------------------
--
-- The honorific is now derived from the code rather than read from the
-- column, and the majors are searchable: a reader looking for a researcher
-- in "Artificial Intelligence" finds the ones who work in it.
--
-- The function is replaced rather than patched because it is replaced
-- wholesale by the migration that introduced the current one, and keeping
-- two definitions of the same rule is how they drift apart.
CREATE OR REPLACE FUNCTION sync_researcher_search_index(target uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  u users%ROWTYPE;
  p researcher_profiles%ROWTYPE;
  etitle text;
  honorific text;
  majors text;
BEGIN
  SELECT * INTO u FROM users WHERE id=target;
  IF NOT FOUND THEN
    DELETE FROM search_index WHERE entity_type='RESEARCHER' AND entity_id=target;
    RETURN;
  END IF;
  SELECT * INTO p FROM researcher_profiles WHERE user_id=target;
  IF NOT FOUND OR p.profile_confirmed_at IS NULL OR u.is_active=false THEN
    DELETE FROM search_index WHERE entity_type='RESEARCHER' AND entity_id=target;
    RETURN;
  END IF;

  -- The honorific is written the Vietnamese way: the rank and the degree
  -- in front of the name, glued together with a dot ("PGS.TS."). The stored
  -- value is a code, so the abbreviation is resolved here rather than read
  -- from the column.
  honorific := btrim(
    CASE WHEN u.academic_rank='ASSOC_PROF' THEN 'PGS'
         WHEN u.academic_rank='PROF' THEN 'GS'
         ELSE '' END ||
    CASE WHEN u.academic_rank<>'NONE' AND u.academic_degree<>'NONE' THEN '.' ELSE '' END ||
    CASE WHEN u.academic_degree='BACHELOR' THEN 'Cử nhân'
         WHEN u.academic_degree='MASTER' THEN 'ThS'
         WHEN u.academic_degree='PHD' THEN 'TS'
         WHEN u.academic_degree='DSC' THEN 'TSKH'
         ELSE '' END);

  -- The name is stored bare, so the honorific is prepended here. A name that
  -- already carries one is not corrected here: the display name is composed
  -- by the application, and the index only has to hold something searchable.
  etitle:=btrim(regexp_replace(
    coalesce(nullif(honorific,'')||'. ','')||coalesce(u.full_name,''),
    '[[:space:]]+',' ','g'));

  SELECT string_agg(s.name,' ') INTO majors
    FROM researcher_profile_majors m
    JOIN research_subfields s ON s.id=m.subfield_id
   WHERE m.user_id=target;

  INSERT INTO search_index(entity_type,entity_id,revision_id,owner_id,scope_type,scope_group_id,scope_project_id,audience,access_group_id,title,body,authors_text,doc)
  VALUES ('RESEARCHER',u.id,NULL,u.id,'PERSONAL',NULL,NULL,'FPTU_COMMUNITY',NULL,
          etitle, coalesce(p.bio,''), u.full_name,
          to_tsvector('simple', coalesce(etitle,'')||' '||coalesce(p.bio,'')||' '||coalesce(u.full_name,'')||' '||coalesce(majors,'')))
  ON CONFLICT (entity_type,entity_id) DO UPDATE SET
    revision_id=EXCLUDED.revision_id, owner_id=EXCLUDED.owner_id,
    scope_type=EXCLUDED.scope_type, scope_group_id=EXCLUDED.scope_group_id,
    scope_project_id=EXCLUDED.scope_project_id, audience=EXCLUDED.audience,
    access_group_id=EXCLUDED.access_group_id, title=EXCLUDED.title, body=EXCLUDED.body,
    authors_text=EXCLUDED.authors_text, doc=EXCLUDED.doc, updated_at=clock_timestamp();
END $$;

-- The majors are part of the searchable document, so adding or removing one
-- re-indexes the researcher. The trigger needs a DELETE case too, and a
-- DELETE trigger has no NEW row, so the id is read from OLD.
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
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS sync_search_index ON "researcher_profile_majors";

CREATE TRIGGER sync_search_index AFTER INSERT OR UPDATE OR DELETE ON researcher_profile_majors FOR EACH ROW EXECUTE FUNCTION sync_search_index();

COMMIT;
