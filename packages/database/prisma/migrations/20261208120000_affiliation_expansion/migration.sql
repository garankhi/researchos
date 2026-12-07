-- The affiliation history, expanded for RES-228.
--
-- An affiliation stops being "an institution and two years". It becomes a
-- stint: the institution, the department, the position, the period, and
-- whether it is still running. The department and the position are
-- lookup tables rather than text, so the history stays joinable, and the
-- months are nullable because OpenAlex reports years and nothing else.
--
-- The institution gains a second key. `institution_id` stays the key the
-- row is stored under, `openalex_institution_id` keeps the id OpenAlex
-- reported so a prefilled row stays traceable, and `institution_ref_id`
-- points at the `institutions` table. The last one is nullable on
-- purpose: the reference table holds Vietnam only for now, so a
-- researcher who worked elsewhere has no internal id until they pick the
-- institution from the dropdown.
--
-- The unique constraint covers the whole stint rather than the
-- institution, because a researcher may hold several stints at the same
-- institution: the same place in two different years, or two different
-- positions in the same year.
--
-- The index is NULLS NOT DISTINCT because a prefilled row has no
-- position and a row with unknown years has no start year. Without it,
-- two such rows would both be allowed and the constraint would not
-- constrain anything. Prisma cannot express the clause, so the index
-- exists only in the SQL.
BEGIN;

ALTER TABLE "institutions"
  ADD COLUMN "country_subdivision_code" varchar(10),
  ADD COLUMN "city" varchar(255);

ALTER TABLE "researcher_affiliations"
  ADD COLUMN "openalex_institution_id" varchar(255),
  ADD COLUMN "institution_ref_id" uuid,
  ADD COLUMN "department_id" uuid,
  ADD COLUMN "position_id" uuid,
  ADD COLUMN "start_month" smallint,
  ADD COLUMN "end_month" smallint,
  ADD COLUMN "is_current" boolean NOT NULL DEFAULT false,
  ADD COLUMN "description" varchar(500);

ALTER TABLE "researcher_affiliations"
  ADD CONSTRAINT "ck_affiliation_months" CHECK (
    (start_month IS NULL OR start_month BETWEEN 1 AND 12)
    AND (end_month IS NULL OR end_month BETWEEN 1 AND 12)
  );

ALTER TABLE "researcher_affiliations"
  ADD CONSTRAINT "ck_affiliation_current_dates" CHECK (
    (is_current AND year_end IS NULL AND end_month IS NULL)
    OR (NOT is_current)
  );

ALTER TABLE "researcher_affiliations"
  ADD FOREIGN KEY ("institution_ref_id") REFERENCES "institutions" ("id") ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "researcher_affiliations"
  ADD FOREIGN KEY ("department_id") REFERENCES "departments" ("id") ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "researcher_affiliations"
  ADD FOREIGN KEY ("position_id") REFERENCES "positions" ("id") ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;

DROP INDEX "uq_researcher_affiliations_user_institution";

CREATE UNIQUE INDEX "uq_researcher_affiliations_stint"
  ON "researcher_affiliations" ("user_id", "institution_id", "position_id", "year_start") NULLS NOT DISTINCT;

CREATE INDEX "idx_researcher_affiliations_institution_ref" ON "researcher_affiliations" ("institution_ref_id");

CREATE INDEX "idx_researcher_affiliations_department" ON "researcher_affiliations" ("department_id");

CREATE INDEX "idx_researcher_affiliations_position" ON "researcher_affiliations" ("position_id");

COMMENT ON TABLE "institutions" IS 'The institutions of the platform, mirrored from the Research Organization Registry. ror is the identity: it survives the renames and the merges that break a display name, so the history of a researcher who worked there stays attached to the same row. name is the registry display name; name_vi is the Vietnamese label when the registry has one. types are the ROR organization types (education, company, funder, ...). country_code, country_subdivision_code and city come from the registry location, so the affiliation form can show where the institution is without asking the researcher. Upsert on ror, never on the name.';

COMMENT ON TABLE "researcher_affiliations" IS 'The institutions a researcher was affiliated with, and the years they were there. The year range is what makes an affiliation decidable: a year at FPT University is the platform''s business, a year at another institution is not. is_primary marks the affiliation the researcher is at now. institution_id is the ROR id of the institution when it is known and the OpenAlex id otherwise; openalex_institution_id keeps the id OpenAlex reported. institution_ref_id points at the institutions table and is null until the researcher picks the institution from the dropdown. The department and the position are lookup tables, and the months are null on the rows OpenAlex prefilled because it reports years only.';

COMMIT;
