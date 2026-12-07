-- The reference tables a work history and an education history are written
-- against: the institutions, the departments and the positions.
--
-- These are reference data, not user data. The rows are shared by every
-- researcher on the platform, and they are seeded rather than typed:
-- the institutions from the Research Organization Registry, the departments
-- and the positions by hand.
--
-- The reason they are tables and not enums is that the sets are open. A
-- job title ("Account Manager") and a department ("Khoa Toan Tin") are
-- long lists that keep changing, and a new value should cost a data row
-- rather than a code change and a migration.
--
-- The institutions are keyed by their ROR id, because it survives the
-- renames and the merges that break a display name: an institution that
-- is renamed keeps its ROR id, so the history of a researcher who worked
-- there stays attached to the same row. A seed upserts on `ror`, never on
-- the name.
--
-- The aliases are a table rather than an array column because they are
-- searched, and a trigram index cannot be built over an array. The flat
-- `institution_search` row is the lowercased, diacritic-free form of the
-- name and of every alias, so one trigram index covers all of them. The
-- folding happens on write rather than through the `unaccent` extension,
-- so the search needs nothing beyond the trigram index the schema already
-- relies on.
--
-- The positions are deliberately not the academic rank and not the degree
-- level of an education history: the rank is a conferred distinction held
-- on the account, the degree level is what was studied, and the position
-- is the appointment — the job title, which is open-ended and changes
-- with the job. The three are separate facts about a researcher, and
-- keeping them in separate tables is what stops them bleeding into each
-- other.
BEGIN;

CREATE TABLE "institutions" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "ror" varchar(20) UNIQUE NOT NULL,
  "name" varchar(255) NOT NULL,
  "name_vi" varchar(255),
  "country_code" varchar(2),
  "types" text[] NOT NULL DEFAULT ('{}'),
  "is_active" boolean NOT NULL DEFAULT true,
  "source_updated_at" timestamptz,
  "last_synced_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_institution_name" CHECK (length(btrim(name)) > 0),
  CONSTRAINT "ck_institution_country" CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$')
);

CREATE TABLE "institution_aliases" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "institution_id" uuid NOT NULL,
  "alias" varchar(255) NOT NULL,
  "search_text" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_institution_alias_nonempty" CHECK (length(btrim(alias)) > 0)
);

CREATE TABLE "institution_search" (
  "institution_id" uuid PRIMARY KEY,
  "search_text" text NOT NULL,
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP)
);

CREATE TABLE "departments" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "internal_code" varchar(50) UNIQUE,
  "name" varchar(255) NOT NULL,
  "name_vi" varchar(255),
  "institution_id" uuid,
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_department_name" CHECK (length(btrim(name)) > 0)
);

CREATE TABLE "positions" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "internal_code" varchar(50) UNIQUE,
  "name" varchar(255) NOT NULL,
  "name_vi" varchar(255),
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_position_name" CHECK (length(btrim(name)) > 0)
);

ALTER TABLE "institution_aliases" ADD FOREIGN KEY ("institution_id") REFERENCES "institutions" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "institution_search" ADD FOREIGN KEY ("institution_id") REFERENCES "institutions" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "departments" ADD FOREIGN KEY ("institution_id") REFERENCES "institutions" ("id") ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;

CREATE INDEX idx_institution_search ON institution_search USING gin(search_text gin_trgm_ops);

CREATE INDEX idx_institution_aliases_institution ON institution_aliases(institution_id);

CREATE INDEX idx_institutions_country ON institutions(country_code) WHERE is_active;

CREATE INDEX idx_institutions_name_trgm ON institutions USING gin(name gin_trgm_ops);

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['institutions','departments','positions','institution_search'] LOOP
 EXECUTE format('CREATE TRIGGER touch_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION touch_updated_at()',t);
 END LOOP;
END $$;

COMMENT ON TABLE "institutions" IS 'The institutions of the platform, mirrored from the Research Organization Registry. ror is the identity: it survives the renames and the merges that break a display name, so the history of a researcher who worked there stays attached to the same row. name is the registry display name; name_vi is the Vietnamese label when the registry has one. types are the ROR organization types (education, company, funder, ...). Upsert on ror, never on the name.';

COMMENT ON TABLE "institution_aliases" IS 'The alternative names of an institution. The registry records them, and a researcher types the spelling they know rather than the one the registry happens to use, so the aliases have to be searchable next to the official name. search_text is the accent-folded form of the alias.';

COMMENT ON TABLE "institution_search" IS 'The flat, accent-folded search text of an institution: its name and every alias, lowercased and with the diacritics removed. The folding happens on write rather than through the unaccent extension, so the search needs nothing beyond the trigram index the schema already relies on.';

COMMENT ON TABLE "departments" IS 'The departments of the institutions. Listed for the whole platform first: institution_id is nullable and is the place for the refinement that needs per-institution data. A department is not the academic rank and not the degree level.';

COMMENT ON TABLE "positions" IS 'The posts a researcher holds: the job title. Deliberately not the academic rank (a conferred distinction with three values, held on the account) and not the degree level of an education history (what was studied). The position is the appointment, it is open-ended, and it changes with the job.';

COMMIT;
