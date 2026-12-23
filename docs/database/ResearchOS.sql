-- ResearchOS v4.3. Source of truth for the schema; fresh database only.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE TYPE "SourceKind" AS ENUM ('SELF_DECLARED', 'IMPORTED', 'AI_INFERRED', 'SYSTEM');
CREATE TYPE "VerificationStatus" AS ENUM ('UNVERIFIED', 'PENDING_REVIEW', 'VERIFIED', 'REJECTED');
CREATE TYPE "Visibility" AS ENUM ('PRIVATE', 'GROUP', 'INSTITUTION', 'PUBLIC');
CREATE TYPE "PublicationStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'PUBLISHED', 'ARCHIVED');

CREATE TYPE "user_type" AS ENUM (
  'FACULTY',
  'STUDENT',
  'STAFF'
);

CREATE TYPE "access_role" AS ENUM (
  'RESEARCHER',
  'ADMIN'
);

CREATE TYPE "handover_basis" AS ENUM (
  'HOLDER_CONSENT',
  'INSTITUTIONAL_AUTHORIZATION'
);

CREATE TYPE "role_grant_source" AS ENUM (
  'MANUAL',
  'SYSTEM'
);

CREATE TYPE "authentication_method" AS ENUM (
  'LOCAL',
  'OIDC'
);

CREATE TYPE "taxonomy_source" AS ENUM (
  'LOCAL',
  'OPENALEX'
);

CREATE TYPE "visibility_level" AS ENUM (
  'PRIVATE',
  'RESEARCH_GROUP',
  'FPTU_COMMUNITY'
);

-- The posting context of a work: PERSONAL (its author owns it), GROUP (the
-- group owns it), PROJECT (the project owns it). It decides who may change
-- the audience and it never changes after creation.
CREATE TYPE "output_scope_type" AS ENUM (
  'PERSONAL',
  'GROUP',
  'PROJECT'
);

-- Who may read a work. CONTAINER resolves to the group, or to the parent
-- group of a project. PRIVATE is the owner-only draft state.
CREATE TYPE "output_audience" AS ENUM (
  'PRIVATE',
  'CONTAINER',
  'FPTU_COMMUNITY'
);

CREATE TYPE "data_provenance_type" AS ENUM (
  'PAPER',
  'AI_TRACE',
  'AI_INF',
  'HUMAN',
  'EXT',
  'UNK'
);

CREATE TYPE "interest_source" AS ENUM (
  'DECLARED',
  'INFERRED'
);

CREATE TYPE "interest_status" AS ENUM (
  'SUGGESTED',
  'ACTIVE',
  'REJECTED'
);

CREATE TYPE "claim_status" AS ENUM (
  'SUGGESTED',
  'CONFIRMED',
  'REJECTED'
);

CREATE TYPE "availability_status_type" AS ENUM (
  'OPEN_FOR_COLLABORATION',
  'SEEKING_GROUP',
  'MENTORING_ONLY',
  'LIMITED_AVAILABILITY',
  'NOT_AVAILABLE'
);

-- The academic rank (hoc ham) a researcher holds.
--
-- A closed set, because the rank is conferred by the state and there
-- are only three of them: nothing, associate professor and professor.
-- Storing a code rather than free text keeps the value a fact about
-- the researcher; the labels are resolved per locale at display time.
--
-- NONE is a value rather than NULL so that "holds no rank" is an
-- explicit fact rather than the absence of a record.
CREATE TYPE "academic_rank" AS ENUM (
  'NONE',
  'ASSOC_PROF',
  'PROF'
);

-- The academic degree (hoc vi) a researcher holds.
--
-- A degree is what the researcher earned; a rank is what they were
-- appointed to. The two are independent, so they are two columns and
-- two enums.
--
-- NONE is the "holds no degree" state, the counterpart of the rank's
-- NONE. It is a value rather than NULL so that both columns can be
-- NOT NULL with a default, and so the API never has to carry two
-- shapes for the same fact.
--
-- The medical degrees (MD, PHARMD) are not here yet: they are
-- degrees in their own right and join when the medicine and pharmacy
-- tracks are onboarded.
CREATE TYPE "academic_degree" AS ENUM (
  'NONE',
  'BACHELOR',
  'MASTER',
  'PHD',
  'DSC'
);

CREATE TYPE "group_member_role" AS ENUM (
  'MEMBER',
  'GROUP_LEADER'
);

-- The authority tier of a project membership. It is deliberately separate
-- from the contribution role (expected_role_type): a project leader is a
-- member who carries a contribution role AND holds this authority.
CREATE TYPE "project_member_role" AS ENUM (
  'PROJECT_LEADER',
  'MEMBER'
);

CREATE TYPE "post_type" AS ENUM (
  'GENERAL_NEWS',
  'PUBLICATION',
  'AWARD',
  'PROJECT_UPDATE'
);

CREATE TYPE "opportunity_kind" AS ENUM (
  'RESEARCH_COLLABORATION',
  'PROJECT_FORMATION',
  'DATA_METHOD_EXCHANGE',
  'FUNDING_CALL'
);

CREATE TYPE "target_audience" AS ENUM (
  'FACULTY',
  'STUDENT',
  'ANY_RESEARCHER'
);

CREATE TYPE "opportunity_status" AS ENUM (
  'DRAFT',
  'OPEN',
  'FILLED',
  'CLOSED',
  'EXPIRED'
);

CREATE TYPE "opportunity_application_status" AS ENUM (
  'PENDING',
  'INVITED_TO_DISCUSS',
  'DECLINED',
  'WITHDRAWN',
  'ACCEPTED'
);

CREATE TYPE "expected_role_type" AS ENUM (
  'CO_PI',
  'METHODOLOGY_LEAD',
  'DOMAIN_EXPERT',
  'DATA_ENGINEER',
  'STUDENT_RESEARCHER',
  'CO_AUTHOR',
  'ADVISOR_CONSULTANT'
);

CREATE TYPE "project_type" AS ENUM (
  'UNIVERSITY_GRANT',
  'MINISTRY_GRANT',
  'STATE_GRANT',
  'INDUSTRY_LAB',
  'INTERNATIONAL_JOINT',
  'COLLABORATIVE_RESEARCH'
);

CREATE TYPE "milestone_status" AS ENUM (
  'ON_TRACK',
  'DELAYED',
  'BLOCKED',
  'COMPLETED'
);

-- The stage of a milestone in the research lifecycle (F6).
--
-- This is a *different axis* from `milestone_status`. The status is the
-- health of the milestone, reported by the researcher: a milestone that
-- goes ON_TRACK -> DELAYED has not advanced, it has started to slip. The
-- stage is where the milestone sits in the pipeline of meaning: a
-- milestone cannot be PUBLISHED without having gone through FINDING.
--
-- The order of the values is the order of the pipeline. The enum ordinal is
-- what the stage guard trigger compares, so the order is part of the
-- contract and the values may not be reordered or renumbered.
CREATE TYPE "milestone_stage" AS ENUM (
  'IDEA',
  'PROPOSAL',
  'APPROVED',
  'IN_PROGRESS',
  'FINDING',
  'OUTPUT',
  'PUBLICATION',
  'FOLLOW_UP'
);

CREATE TYPE "project_status" AS ENUM (
  'PROPOSAL_DRAFT',
  'APPROVED',
  'IN_PROGRESS',
  'ON_HOLD',
  'COMPLETED',
  'PUBLISHED_DELIVERED',
  'CANCELLED'
);

CREATE TYPE "record_status" AS ENUM (
  'DRAFT',
  'RESEARCHER_CONFIRMED',
  'VALIDATED',
  'ARCHIVED'
);

--- The kind of check a validation is.
---
--- A validation is an act somebody performs on a record, and the kind
--- says WHAT was checked. The vocabulary is deliberately about the human
--- action, not about the record: it names who looked at what.
---
---   SUPERVISOR       the supervisor checked it - an authority claim
---   PEER_REVIEW      a peer researcher checked it
---   REPLICATION      somebody re-ran the method and got the same result
---   DATA_CHECK       the data behind the claim was checked
---   METHOD_REVIEW    the method was checked for soundness
---
--- There is no AI-scored value. A machine-proposed relation is not a
--- validation: it lives in knowledge_graph_edges, where it carries a
--- confidence score and waits for a human to confirm it. Two competing
--- ways to trust a machine would be worse than one.
CREATE TYPE "validation_type" AS ENUM (
  'SUPERVISOR',
  'PEER_REVIEW',
  'REPLICATION',
  'DATA_CHECK',
  'METHOD_REVIEW'
);

CREATE TYPE "publication_status" AS ENUM (
  'UNPUBLISHED',
  'PUBLISHED'
);

CREATE TYPE "output_sharing_status" AS ENUM (
  'DRAFT',
  'SHARED',
  'ARCHIVED'
);

CREATE TYPE "output_import_state" AS ENUM (
  'NONE',
  'CANDIDATE',
  'ACCEPTED'
);

--- The relation between two artifacts. This vocabulary is about the
--- physical life of a work - the same work in two versions, a dataset
--- shipped with a paper - and NOT about the knowledge a work carries.
--- The knowledge relations (a record cites another record, a work uses a
--- dataset) live in knowledge_graph_edges and record_lineage; mixing the
--- two would make "cited by" indistinguishable from "is the preprint of".
---
--- The vocabulary is deliberately small and directional: the source is the
--- later or the containing work, the target is the earlier or the
--- contained one, so a reader can walk the chain in one direction.
---
--- LINKED_ARTICLE is the one relation the creation flow needs: the source
--- work (a dataset, a software, a report) is the artifact behind, or
--- accompanies, the target article. The direction is the one the author
--- asserts, and it has NO inverse - the article does not claim the
--- dataset, it simply names it. A work names exactly one linked article,
--- which uq_output_link_one_linked_article enforces.
CREATE TYPE "output_link_type" AS ENUM (
  'PREPRINT_OF',
  'PUBLISHED_VERSION_OF',
  'SUPPLEMENTS',
  'SUPPLEMENTED_BY',
  'DERIVED_FROM',
  'CONCURRENT_WITH',
  'LINKED_ARTICLE'
);

CREATE TYPE "article_pdf_metadata_status" AS ENUM (
  'NOT_STARTED',
  'QUEUED',
  'PROCESSING',
  'READY',
  'FAILED'
);

CREATE TYPE "article_full_text_status" AS ENUM (
  'PENDING',
  'PROCESSING',
  'INDEXED',
  'PARTIAL',
  'FAILED',
  'INVALIDATED',
  'SUPERSEDED'
);

CREATE TYPE "article_full_text_failure_code" AS ENUM (
  'unsupported',
  'encrypted',
  'corrupt',
  'over_limit',
  'no_usable_text',
  'unavailable'
);

CREATE TYPE "article_full_text_source" AS ENUM (
  'embedded',
  'ocr'
);

CREATE TYPE "search_entity_type" AS ENUM (
  'OUTPUT',
  'RESEARCHER',
  'GROUP',
  'OPPORTUNITY',
  'PROJECT',
  'RESEARCH_RECORD'
);

CREATE TYPE "group_output_status" AS ENUM (
  'PENDING',
  'ACCEPTED',
  'REJECTED',
  'REMOVED'
);

CREATE TYPE "edge_type" AS ENUM (
  'CITES',
  'RELATED_TO',
  'ADDRESSES',
  'ANSWERS',
  'USES_METHOD',
  'USES_DATASET',
  'INHERITS_METHOD',
  'INHERITS_DATA',
  'EXTENDS'
);

CREATE TYPE "edge_validation_status" AS ENUM (
  'PENDING',
  'CONFIRMED',
  'REJECTED'
);

CREATE TYPE "seminar_type" AS ENUM (
  'RESEARCH_SEMINAR',
  'PAPER_SHARING',
  'METHOD_SHARING',
  'WORKSHOP',
  'PROGRESS_SEMINAR',
  'GROUP_MEETING'
);

CREATE TYPE "entity_types" AS ENUM (
  'RESEARCHER',
  'GROUP',
  'PROJECT',
  'TOPIC',
  'OUTPUT',
  'RESEARCH_RECORD'
);

CREATE TYPE "research_update_type" AS ENUM (
  'OUTPUT_SHARED',
  'OUTPUT_REVISION_RELEASED',
  'OUTPUT_LINKED_TO_GROUP',
  'OPPORTUNITY_OPENED',
  'SEMINAR_PUBLISHED',
  'PROJECT_UPDATED'
);

CREATE TYPE "digest_subject_type" AS ENUM (
  'OUTPUT',
  'OPPORTUNITY',
  'SEMINAR',
  'PROJECT'
);

-- The kind of institution an author was affiliated with. OpenAlex reports
-- it on every affiliation: education, company, healthcare, nonprofit,
-- government, facility, archive, other.
CREATE TYPE "institution_type" AS ENUM (
  'EDUCATION',
  'COMPANY',
  'HEALTHCARE',
  'NONPROFIT',
  'GOVERNMENT',
  'FACILITY',
  'ARCHIVE',
  'OTHER'
);

CREATE TYPE "delivery_status" AS ENUM (
  'PENDING',
  'PROCESSING',
  'SENT',
  'FAILED',
  'CANCELLED'
);

CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "actor_id" TEXT,
    "action" VARCHAR(64) NOT NULL,
    "entity" VARCHAR(64) NOT NULL,
    "entity_id" TEXT NOT NULL,
    "payload" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "background_jobs" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "queue_prefix" varchar(128) NOT NULL DEFAULT 'researchos',
  "owner_id" uuid,
  "kind" varchar(64) NOT NULL,
  "idempotency_key" varchar(128) NOT NULL,
  "payload" jsonb NOT NULL,
  "status" varchar(16) NOT NULL DEFAULT 'PENDING',
  "generation" int NOT NULL DEFAULT 0,
  "attempts" int NOT NULL DEFAULT 0,
  "result" jsonb,
  "error_code" varchar(64),
  "created_at" timestamptz NOT NULL DEFAULT (now()),
  "updated_at" timestamptz NOT NULL DEFAULT (now()),
  CONSTRAINT "ck_background_job_status" CHECK (status IN ('PENDING','COMPLETED','FAILED')),
  CONSTRAINT "ck_background_job_attempts" CHECK (generation >= 0 AND attempts BETWEEN 0 AND 3),
  CONSTRAINT "ck_background_job_key" CHECK (length(btrim(idempotency_key)) > 0)
);

CREATE TABLE "outbox" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "job_id" uuid NOT NULL,
  "generation" int NOT NULL,
  "destination" varchar(16) NOT NULL DEFAULT 'WORK',
  "available_at" timestamptz NOT NULL DEFAULT (now()),
  "dispatched_at" timestamptz,
  CONSTRAINT "ck_outbox_destination" CHECK (destination IN ('WORK','DLQ') AND generation >= 0)
);

CREATE TABLE "users" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "fptu_guid" varchar(100) UNIQUE,
  "user_type" user_type NOT NULL,
  "email" varchar(255) NOT NULL,
  "full_name" varchar(255) NOT NULL,
  "academic_rank" academic_rank NOT NULL DEFAULT 'NONE',
  "academic_degree" academic_degree NOT NULL DEFAULT 'NONE',  "department_unit" varchar(255) NOT NULL,
  "is_active" boolean NOT NULL DEFAULT true,
  "last_login_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP)
);

CREATE TABLE "user_role_assignments" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "user_id" uuid NOT NULL,
  "role" access_role NOT NULL,
  "grant_source" role_grant_source NOT NULL DEFAULT 'MANUAL',
  "granted_by" uuid,
  "granted_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "revoked_by" uuid,
  "revoked_at" timestamptz,
  "reason" text,
  CONSTRAINT "ck_grant_source_actor" CHECK ((grant_source = 'MANUAL' AND granted_by IS NOT NULL) OR (grant_source = 'SYSTEM' AND granted_by IS NULL)),
  CONSTRAINT "ck_no_self_grant" CHECK (grant_source <> 'MANUAL' OR user_id <> granted_by),
  CONSTRAINT "ck_grant_revocation" CHECK ((revoked_at IS NULL AND revoked_by IS NULL) OR (revoked_at IS NOT NULL AND revoked_by IS NOT NULL AND revoked_at >= granted_at))
);

CREATE TABLE "local_credentials" (
  "user_id" uuid PRIMARY KEY,
  "password_hash" text NOT NULL,
  "password_changed_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "must_change_password" boolean NOT NULL DEFAULT true,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_password_hash_nonempty" CHECK (length(btrim(password_hash)) > 0),
  CONSTRAINT "ck_password_changed_time" CHECK (password_changed_at >= created_at)
);

CREATE TABLE "oidc_identities" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "user_id" uuid NOT NULL,
  "issuer" text NOT NULL,
  "subject" varchar(255) NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP)
);

CREATE TABLE "oidc_login_attempts" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "state_hash" char(64) UNIQUE NOT NULL,
  "nonce_hash" char(64) NOT NULL,
  "browser_binding_hash" char(64) NOT NULL,
  "issuer" text NOT NULL,
  "redirect_uri" text NOT NULL,
  "pkce_verifier_ciphertext" text NOT NULL,
  "encryption_key_id" varchar(100) NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "expires_at" timestamptz NOT NULL,
  "consumed_at" timestamptz,
  CONSTRAINT "ck_oidc_attempt_expiry" CHECK (expires_at > created_at),
  CONSTRAINT "ck_oidc_attempt_consumption" CHECK (consumed_at IS NULL OR (consumed_at >= created_at AND consumed_at < expires_at))
);

CREATE TABLE "user_sessions" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "user_id" uuid NOT NULL,
  "auth_method" authentication_method NOT NULL,
  "identity_id" uuid,
  "session_token_hash" char(64) UNIQUE NOT NULL,
  "idp_sid" text,
  "authenticated_at" timestamptz NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "last_seen_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "expires_at" timestamptz NOT NULL,
  "idle_expires_at" timestamptz NOT NULL,
  "revoked_at" timestamptz,
  "revocation_reason" text,
  CONSTRAINT "ck_session_auth_identity" CHECK ((auth_method = 'LOCAL' AND identity_id IS NULL) OR (auth_method = 'OIDC' AND identity_id IS NOT NULL)),
  CONSTRAINT "ck_session_expiry" CHECK (expires_at > created_at AND idle_expires_at > created_at AND idle_expires_at <= expires_at),
  CONSTRAINT "ck_session_times" CHECK (authenticated_at <= created_at AND last_seen_at >= created_at),
  CONSTRAINT "ck_session_revocation" CHECK (revoked_at IS NULL OR revoked_at >= created_at)
);

CREATE TABLE "researcher_profiles" (
  "user_id" uuid PRIMARY KEY,
  "orcid_id" varchar(19) UNIQUE,
  "openalex_author_id" varchar(50),
  "scopus_author_id" varchar(50),
  "google_scholar_url" text,
  "availability_status" availability_status_type NOT NULL DEFAULT 'NOT_AVAILABLE',
  "bio" text,
  "avatar_storage_key" text,
  "profile_confirmed_at" timestamptz,
  "papers_reviewed_at" timestamptz,
  "onboarding_completed_at" timestamptz,
  "last_synced_at" timestamptz,
  "llkh_last_exported_at" timestamptz,
  "openalex_display_name" varchar(255),
  "openalex_works_count" integer,
  "openalex_cited_by_count" integer,
  "openalex_h_index" integer,
  "openalex_i10_index" integer,
  "openalex_2yr_mean_citedness" double precision,
  "openalex_synced_at" timestamptz,
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_profile_openalex_counts" CHECK (
    (openalex_works_count IS NULL OR openalex_works_count >= 0)
    AND (openalex_cited_by_count IS NULL OR openalex_cited_by_count >= 0)
    AND (openalex_h_index IS NULL OR openalex_h_index >= 0)
    AND (openalex_i10_index IS NULL OR openalex_i10_index >= 0)
  )
);

-- The research areas a researcher specializes in.
--
-- A "major" (linh vuc chuyen mon) is the research subfield the
-- researcher works in: the second level of the taxonomy, e.g.
-- Artificial Intelligence or Clinical Medicine. It is what a reader
-- looks for when they want to know what a researcher actually does.
--
-- It is deliberately **not** the same thing as `research_interests`.
-- An interest is what a researcher says they are curious about, it is
-- a *topic* (the third level), it carries a status and a provenance,
-- and it changes as their work does. A major is what they are
-- qualified in, it is a *subfield* (the second level), and it is
-- stable for as long as they hold the post.
--
-- The link is a table rather than an array on the profile because the
-- subfield has to be a real row: the foreign key is what keeps a
-- major from pointing at a taxonomy entry that does not exist or has
-- been retired. An array of ids would carry no such guarantee.
CREATE TABLE "researcher_profile_majors" (
  "user_id" uuid NOT NULL,
  "subfield_id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  PRIMARY KEY ("user_id", "subfield_id")
);

-- The byline names OpenAlex has observed for an author.
--
-- A researcher publishes under several spellings: the publisher writes
-- "Nguyen Hoang Khoi Tran", another publisher writes "N. H. Tran" and a
-- third writes "Tran, Nguyen H.". OpenAlex collects all of them, and the
-- set is what makes the name-based identity resolution work at all — a
-- researcher whose byline spelling differs from their account name would
-- otherwise match nothing.
--
-- The table exists because the corpus is queried: it is the set a byline
-- match is checked against, and it cannot be a column.
CREATE TABLE "researcher_author_names" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "user_id" uuid NOT NULL,
  "name" varchar(255) NOT NULL,
  "is_canonical" boolean NOT NULL DEFAULT false,
  "source_updated_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP)
);

-- The institutions an author was affiliated with, and when.
--
-- The years matter as much as the institution. A researcher may have been
-- at FPT University for one year and at another university before that,
-- and only the FPT period is the platform's business. A single
-- "last_known_institution" column cannot answer that question — and
-- OpenAlex's own "last known" is the latest authorship, not the current
-- employment, so it regularly points at an institution the researcher has
-- left.
--
-- The institution is keyed by its ROR id, which survives the renames and
-- the merges that break a display name.
--
-- `institution_id` is the key the row is stored under: the ROR id when
-- the platform knows it, the OpenAlex id otherwise.
-- `openalex_institution_id` keeps the id OpenAlex reported, so a
-- prefilled row stays traceable after the researcher picks the
-- institution from the dropdown.
-- `institution_ref_id` points at `institutions`. It is nullable because
-- the reference table covers Vietnam only for now, and a researcher who
-- worked elsewhere has no internal id until they pick one.
--
-- The months are nullable because OpenAlex reports years and nothing
-- else: a prefilled row carries no month until the researcher fills it
-- in.
--
-- The department and the position are lookup tables rather than text
-- columns. A researcher who types a title the list does not have gets a
-- row created for it, so the column stays joinable.
CREATE TABLE "researcher_affiliations" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "user_id" uuid NOT NULL,
  "institution_id" varchar(255) NOT NULL,
  "openalex_institution_id" varchar(255),
  "institution_ref_id" uuid,
  "ror" varchar(255),
  "name" varchar(255) NOT NULL,
  "country_code" varchar(2),
  "institution_type" institution_type,
  "department_id" uuid,
  "position_id" uuid,
  "start_month" smallint,
  "year_start" smallint,
  "end_month" smallint,
  "year_end" smallint,
  "is_current" boolean NOT NULL DEFAULT false,
  "description" varchar(500),
  "is_primary" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_affiliation_years" CHECK (
    (year_start IS NULL OR year_start > 0)
    AND (year_end IS NULL OR year_end > 0)
    AND (year_start IS NULL OR year_end IS NULL OR year_start <= year_end)
  ),
  CONSTRAINT "ck_affiliation_months" CHECK (
    (start_month IS NULL OR start_month BETWEEN 1 AND 12)
    AND (end_month IS NULL OR end_month BETWEEN 1 AND 12)
  ),
  -- A running affiliation has no end date. The converse is not forced:
  -- an affiliation with unknown years has no end date and is not current.
  CONSTRAINT "ck_affiliation_current_dates" CHECK (
    (is_current AND year_end IS NULL AND end_month IS NULL)
    OR (NOT is_current)
  )
);

-- The raw OpenAlex author payload, kept whole.
--
-- The structured columns cover what the platform queries on: the counts
-- on the profile, the names and the affiliations in their own tables. This
-- snapshot keeps everything else — the topics, the yearly counts, the
-- award links — without a migration every time OpenAlex adds a field.
--
-- One snapshot per researcher: the last one wins. The payload is a
-- document, not a set of rows, so a jsonb column is the honest shape.
CREATE TABLE "researcher_openalex_snapshots" (
  "user_id" uuid PRIMARY KEY,
  "payload" jsonb NOT NULL,
  "synced_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_openalex_snapshot_object" CHECK (jsonb_typeof(payload) = 'object')
);

-- The reference data a work history and an education history are written
-- against.
--
-- These three tables are the vocabulary of the CV sections: where the
-- researcher studied, which department they belong to, and what post they
-- hold. They are reference data, not user data — the rows are shared by
-- every researcher on the platform, and they are seeded from ROR rather
-- than typed by a person.
--
-- The reason they are tables and not enums is that the sets are open.
-- A job title ("Account Manager") and a department ("Khoa Toan Tin") are
-- long lists that keep changing, and a new value should cost a data row
-- rather than a code change and a migration.
--
-- The institutions are mirrored from the Research Organization Registry.
-- ROR is the right source because its identifier survives the renames and
-- the merges that break a display name: an institution that is renamed
-- keeps its ROR id, so the history of a researcher who worked there stays
-- attached to the same row.
--
-- The ROR id is therefore the identity of an institution, not an
-- afterthought. `ror` is unique, and it is what a seed upserts on.
CREATE TABLE "institutions" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "ror" varchar(20) UNIQUE NOT NULL,
  "name" varchar(255) NOT NULL,
  "name_vi" varchar(255),
  "country_code" varchar(2),
  "country_subdivision_code" varchar(10),
  "city" varchar(255),
  "types" text[] NOT NULL DEFAULT ('{}'),
  "logo_storage_key" varchar(255),
  "logo_mime_type" varchar(100),
  "is_active" boolean NOT NULL DEFAULT true,
  "source_updated_at" timestamptz,
  "last_synced_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_institution_name" CHECK (length(btrim(name)) > 0),
  CONSTRAINT "ck_institution_country" CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$')
);

-- The alternative names of an institution.
--
-- ROR records carry aliases: "ĐH FPT", "FPT University", "Trường Đại học
-- FPT" and "FPT Edu" all name the same institution. A CV form that offers
-- a dropdown cannot ask the researcher to type the exact spelling the
-- registry happens to use, so the names a person is likely to type have to
-- be searchable alongside the official one.
--
-- The aliases are a table rather than an array column because they are
-- searched, and a trigram index cannot be built over an array. The search
-- table below is the flattened, accent-folded form of the name and of
-- every alias, so that one index covers all of them.
CREATE TABLE "institution_aliases" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "institution_id" uuid NOT NULL,
  "alias" varchar(255) NOT NULL,
  "search_text" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_institution_alias_nonempty" CHECK (length(btrim(alias)) > 0)
);

-- The flat search column of an institution.
--
-- The name and the aliases of an institution are searched together, and
-- the search is accent-insensitive: a researcher types "Truong Dai hoc FPT"
-- as readily as "Trường Đại học FPT", and both have to find the same row.
--
-- PostgreSQL's `unaccent` extension would do the folding, but it has to
-- be installed on the server and it is not part of the schema, so the
-- folding happens when the row is written instead. The column holds the
-- lowercased, diacritic-free form of the name and of every alias, and the
-- trigram index over it is what makes the dropdown fast.
CREATE TABLE "institution_search" (
  "institution_id" uuid PRIMARY KEY,
  "search_text" text NOT NULL,
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP)
);

-- The departments of the institutions.
--
-- A department is listed for the whole platform first: the list is shared,
-- and attaching each department to its institution is a refinement that
-- needs data the platform does not have yet. The nullable institution
-- column is the place for that refinement, so it does not need a migration
-- when the data arrives.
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

-- The posts a researcher holds.
--
-- The position is the job title — "Giảng viên", "Trưởng khoa", "Account
-- Manager" — and it is deliberately not the same thing as the academic
-- rank. The rank (hoc ham) is a conferred distinction with three values,
-- and it lives on the account; the position is the appointment, it is
-- open-ended, and it changes with the job.
--
-- The rank is also not the same thing as the degree level of an education
-- history: a degree level is what was studied, and a position is what is
-- done. The three are separate facts about a researcher, and keeping them
-- in separate tables is what stops them from bleeding into each other.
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

CREATE TABLE "field_provenance" (
  "entity_type" varchar(64) NOT NULL,
  "entity_id" uuid NOT NULL,
  "field_name" varchar(64) NOT NULL,
  "source" data_provenance_type NOT NULL,
  "source_ref" text NOT NULL,
  "synced_at" timestamptz,
  "verified_at" timestamptz,
  "is_locked" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_field_provenance_ref" CHECK (length(btrim(source_ref)) > 0),
  CONSTRAINT "ck_field_provenance_unk_unverified" CHECK ((source <> 'UNK' OR verified_at IS NULL)),
  CONSTRAINT "ck_field_provenance_no_auto_verify" CHECK ((source <> 'AI_INF' OR verified_at IS NULL OR is_locked)),
  PRIMARY KEY ("entity_type", "entity_id", "field_name", "source_ref")
);

CREATE TABLE "research_fields" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "internal_code" varchar(50) UNIQUE,
  "name" varchar(255) NOT NULL,
  "name_vi" varchar(255),
  "description" text,
  "source" taxonomy_source NOT NULL DEFAULT 'OPENALEX',
  "external_id" varchar(255),
  "source_updated_at" timestamptz,
  "last_synced_at" timestamptz,
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_field_source" CHECK ((source = 'LOCAL' AND external_id IS NULL) OR (source <> 'LOCAL' AND external_id IS NOT NULL AND length(btrim(external_id)) > 0))
);

CREATE TABLE "research_subfields" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "field_id" uuid NOT NULL,
  "internal_code" varchar(50) UNIQUE,
  "name" varchar(255) NOT NULL,
  "name_vi" varchar(255),
  "description" text,
  "source" taxonomy_source NOT NULL DEFAULT 'OPENALEX',
  "external_id" varchar(255),
  "source_updated_at" timestamptz,
  "last_synced_at" timestamptz,
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_subfield_source" CHECK ((source = 'LOCAL' AND external_id IS NULL) OR (source <> 'LOCAL' AND external_id IS NOT NULL AND length(btrim(external_id)) > 0))
);

CREATE TABLE "topic_embedding_indexes" (
  "version" text PRIMARY KEY,
  "ready" boolean NOT NULL DEFAULT false,
  "revision" bigint NOT NULL DEFAULT 0
);

CREATE TABLE "topic_embeddings" (
  "index_version" text NOT NULL,
  "topic_id" uuid NOT NULL,
  "pending_token" uuid DEFAULT (gen_random_uuid()),
  "vector" bytea,
  "failed_attempts" int NOT NULL DEFAULT 0,
  "next_attempt_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  PRIMARY KEY ("index_version", "topic_id")
);

CREATE TABLE "topic_suggestion_requests" (
  "job_id" uuid PRIMARY KEY,
  "title" varchar(500),
  "abstract" text,
  "status" varchar(16) NOT NULL DEFAULT 'pending',
  "topic_ids" uuid[] NOT NULL DEFAULT ('{}'),
  "deadline_at" timestamptz NOT NULL,
  "expires_at" timestamptz NOT NULL
);

CREATE TABLE "research_topics" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "subfield_id" uuid NOT NULL,
  "name" varchar(255) NOT NULL,
  "name_vi" varchar(255),
  "description" text,
  "source" taxonomy_source NOT NULL DEFAULT 'LOCAL',
  "external_id" varchar(255),
  "source_updated_at" timestamptz,
  "created_by" uuid,
  "is_active" boolean NOT NULL DEFAULT true,
  "last_synced_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_topic_nonempty" CHECK (length(btrim(name)) > 0),
  CONSTRAINT "ck_topic_source" CHECK ((source = 'LOCAL' AND external_id IS NULL AND created_by IS NOT NULL) OR (source <> 'LOCAL' AND external_id IS NOT NULL AND length(btrim(external_id)) > 0))
);

CREATE TABLE "research_interests" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "user_id" uuid NOT NULL,
  "topic_id" uuid NOT NULL,
  "source_type" interest_source NOT NULL,
  "status" interest_status NOT NULL DEFAULT 'SUGGESTED',
  "provenance_tag" data_provenance_type NOT NULL DEFAULT 'HUMAN',
  "evidence_note" text,
  "declared_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "reviewed_at" timestamptz
);

CREATE TABLE "research_groups" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "code" varchar(50) UNIQUE NOT NULL,
  "name" varchar(255) NOT NULL,
  "description" text,
  "is_active" boolean NOT NULL DEFAULT true,
  "archived_at" timestamptz,
  "visibility" output_audience NOT NULL DEFAULT 'CONTAINER',
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP)
);

CREATE TABLE "group_members" (
  "group_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "role" group_member_role NOT NULL DEFAULT 'MEMBER',
  "joined_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "archived_at" timestamptz,
  PRIMARY KEY ("group_id", "user_id")
);

CREATE TABLE "group_directions" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "group_id" uuid NOT NULL,
  "topic_id" uuid,
  "title" varchar(255) NOT NULL,
  "description" text,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "archived_at" timestamptz
);

CREATE TABLE "research_outputs" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "doi" varchar(255) UNIQUE,
  "owner_id" uuid,
  "created_by" uuid,
  "sharing_status" output_sharing_status NOT NULL DEFAULT 'DRAFT',
  "current_release_id" uuid,
  "scope_type" output_scope_type NOT NULL DEFAULT 'PERSONAL',
  "scope_group_id" uuid,
  "scope_project_id" uuid,
  "audience" output_audience NOT NULL DEFAULT 'PRIVATE',
  "access_group_id" uuid,
  "provenance_tag" data_provenance_type NOT NULL DEFAULT 'PAPER',
  "import_state" output_import_state NOT NULL DEFAULT 'NONE',
  -- The records this work reports live in `record_output_links`, a join
  -- table: one record may be written up in many works, and one work may
  -- report many records. A work imported from OpenAlex has no record
  -- behind it, so the join table may be empty.
  "last_synced_at" timestamptz,
  "first_shared_at" timestamptz,
  "archived_at" timestamptz,
  "create_idempotency_key" varchar(200),
  "create_request_hash" char(64),
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_shared_output" CHECK (sharing_status <> 'SHARED' OR (owner_id IS NOT NULL AND current_release_id IS NOT NULL AND first_shared_at IS NOT NULL)),
  CONSTRAINT "ck_output_archive" CHECK ((sharing_status = 'ARCHIVED') = (archived_at IS NOT NULL)),
  CONSTRAINT "ck_output_access_scope" CHECK (scope_type <> 'GROUP' OR access_group_id IS NULL OR access_group_id = scope_group_id),
  CONSTRAINT "ck_output_scope" CHECK ((scope_type = 'PERSONAL' AND scope_group_id IS NULL AND scope_project_id IS NULL) OR (scope_type = 'GROUP' AND scope_group_id IS NOT NULL AND scope_project_id IS NULL) OR (scope_type = 'PROJECT' AND scope_project_id IS NOT NULL)),
  CONSTRAINT "ck_output_audience_scope" CHECK (scope_type <> 'PERSONAL' OR audience <> 'CONTAINER'),
  CONSTRAINT "ck_output_import_owner" CHECK (import_state <> 'ACCEPTED' OR owner_id IS NOT NULL),
  CONSTRAINT "ck_output_create_request" CHECK ((create_idempotency_key IS NULL AND create_request_hash IS NULL) OR (created_by IS NOT NULL AND create_idempotency_key IS NOT NULL AND create_request_hash IS NOT NULL))
);

CREATE TABLE "resource_handovers" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "output_id" uuid,
  "group_id" uuid,
  "previous_user_id" uuid NOT NULL,
  "new_user_id" uuid NOT NULL,
  "performed_by" uuid NOT NULL,
  "basis" handover_basis NOT NULL,
  "authorization_reference" text NOT NULL,
  "reason" text NOT NULL,
  "performed_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_handover_one_resource" CHECK (num_nonnulls(output_id, group_id) = 1),
  CONSTRAINT "ck_handover_different_holder" CHECK (previous_user_id <> new_user_id),
  CONSTRAINT "ck_handover_no_self_acquisition" CHECK (performed_by <> new_user_id),
  CONSTRAINT "ck_handover_evidence" CHECK (length(btrim(reason)) > 0 AND length(btrim(authorization_reference)) > 0)
);

CREATE TABLE "output_revisions" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "output_id" uuid NOT NULL,
  "revision_no" int NOT NULL,
  "title" varchar(500) NOT NULL,
  "abstract" text,
  "venue" varchar(255),
  "publisher" varchar(255),
  "publication_year" int,
  "publication_date" varchar(10),
  "publication_status" publication_status NOT NULL DEFAULT 'UNPUBLISHED',
  "output_type" varchar(50) NOT NULL DEFAULT 'ARTICLE',
  "volume" varchar(50),
  "issue" varchar(50),
  "pages" varchar(100),
  "peer_reviewed" boolean,
  "external_url" text,
  "authors_snapshot" jsonb NOT NULL DEFAULT ('[]'::jsonb),
  "created_by" uuid NOT NULL,
  "released_by" uuid,
  "released_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_output_revision_no" CHECK (revision_no > 0),
  CONSTRAINT "ck_publication_year" CHECK (publication_year IS NULL OR publication_year BETWEEN 1000 AND 9999),
  CONSTRAINT "ck_output_publication_date" CHECK (publication_date IS NULL OR (publication_year IS NOT NULL AND left(publication_date, 4) = publication_year::text AND publication_date ~ '^[1-9][0-9]{3}(-(0[1-9]|1[0-2])(-(0[1-9]|[12][0-9]|3[01]))?)?$')),
  CONSTRAINT "ck_revision_authors" CHECK (jsonb_typeof(authors_snapshot) = 'array'),
  CONSTRAINT "ck_revision_release" CHECK ((released_at IS NULL AND released_by IS NULL) OR (released_at IS NOT NULL AND released_by IS NOT NULL AND released_at >= created_at))
);

CREATE TABLE "output_external_ids" (
  "output_id" uuid NOT NULL,
  "source" varchar(50) NOT NULL,
  "external_id" varchar(255) NOT NULL,
  "last_synced_at" timestamptz,
  PRIMARY KEY ("source", "external_id")
);

CREATE TABLE "output_authors" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "output_id" uuid NOT NULL,
  "user_id" uuid,
  "author_name_string" varchar(255) NOT NULL,
  "author_order" int NOT NULL,
  "is_corresponding_author" boolean NOT NULL DEFAULT false,
  CONSTRAINT "ck_author_order" CHECK (author_order > 0)
);

CREATE TABLE "publication_claims" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "output_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "author_id" uuid,
  "status" claim_status NOT NULL DEFAULT 'SUGGESTED',
  "match_source" varchar(50) NOT NULL,
  "reviewed_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_claim_review" CHECK ((status = 'SUGGESTED' AND reviewed_at IS NULL) OR (status IN ('CONFIRMED', 'REJECTED') AND reviewed_at IS NOT NULL)),
  CONSTRAINT "ck_confirmed_claim_author" CHECK (status <> 'CONFIRMED' OR author_id IS NOT NULL)
);

CREATE TABLE "output_topics" (
  "output_id" uuid NOT NULL,
  "revision_id" uuid NOT NULL,
  "topic_id" uuid NOT NULL,
  "added_by" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  PRIMARY KEY ("revision_id", "topic_id")
);

CREATE TABLE "output_files" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "output_id" uuid NOT NULL,
  "uploaded_by" uuid NOT NULL,
  "storage_key" text UNIQUE NOT NULL,
  "file_name" text NOT NULL,
  "mime_type" varchar(100) NOT NULL,
  "size_bytes" bigint NOT NULL,
  "sha256" varchar(64) NOT NULL,
  "visibility" visibility_level NOT NULL DEFAULT 'PRIVATE',
  "access_group_id" uuid,
  "is_available" boolean NOT NULL DEFAULT true,
  "uploaded_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_file_size" CHECK (size_bytes > 0),
  CONSTRAINT "ck_file_access_scope" CHECK ((visibility = 'RESEARCH_GROUP' AND access_group_id IS NOT NULL) OR (visibility = 'FPTU_COMMUNITY') OR (visibility = 'PRIVATE' AND access_group_id IS NULL))
);

CREATE TABLE "article_creation_uploads" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "owner_id" uuid NOT NULL,
  "storage_key" text UNIQUE NOT NULL,
  "file_name" varchar(255) NOT NULL,
  "mime_type" varchar(100) NOT NULL,
  "size_bytes" bigint NOT NULL,
  "sha256" varchar(64) NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "expires_at" timestamptz NOT NULL,
  "verified_at" timestamptz,
  "consumed_at" timestamptz,
  "consumed_file_id" uuid UNIQUE,
  "storage_deleted_at" timestamptz,
  "metadata_status" article_pdf_metadata_status NOT NULL DEFAULT 'NOT_STARTED',
  CONSTRAINT "ck_article_creation_upload_metadata" CHECK (length(btrim(file_name)) > 0 AND mime_type = 'application/pdf' AND size_bytes > 0 AND sha256 ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "ck_article_creation_upload_expiry" CHECK (expires_at > created_at),
  CONSTRAINT "ck_article_creation_upload_consumption" CHECK ((consumed_at IS NULL AND consumed_file_id IS NULL) OR (consumed_at IS NOT NULL AND consumed_file_id IS NOT NULL AND verified_at IS NOT NULL AND storage_deleted_at IS NULL))
);

CREATE TABLE "output_revision_files" (
  "output_id" uuid NOT NULL,
  "revision_id" uuid NOT NULL,
  "file_id" uuid NOT NULL,
  PRIMARY KEY ("revision_id", "file_id")
);

CREATE TABLE "article_full_text_extractions" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "file_id" uuid NOT NULL,
  "extractor_version" varchar(32) NOT NULL,
  "extractor_rank" int NOT NULL,
  "job_id" uuid UNIQUE NOT NULL,
  "status" article_full_text_status NOT NULL DEFAULT 'PENDING',
  "failure_code" article_full_text_failure_code,
  "partial_reason" varchar(64),
  "format" varchar(32),
  "page_count" int,
  "character_count" int,
  "attempts" int NOT NULL DEFAULT 0,
  "reprocess_count" smallint NOT NULL DEFAULT 0,
  "indexed_at" timestamptz,
  "search_doc" tsvector,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_full_text_extractor" CHECK (length(btrim(extractor_version)) > 0 AND extractor_rank > 0),
  CONSTRAINT "ck_full_text_attempts" CHECK (attempts BETWEEN 0 AND 3),
  CONSTRAINT "ck_full_text_reprocess_count" CHECK (reprocess_count BETWEEN 0 AND 3),
  CONSTRAINT "ck_full_text_partial_reason" CHECK (partial_reason IN ('ocr_unavailable','ocr_page_failed','ocr_page_limit')),
  CONSTRAINT "ck_full_text_counts" CHECK ((page_count IS NULL OR page_count >= 0) AND (character_count IS NULL OR character_count >= 0)),
  CONSTRAINT "ck_full_text_failure" CHECK ((status = 'FAILED') = (failure_code IS NOT NULL)),
  CONSTRAINT "ck_full_text_partial" CHECK ((status = 'PARTIAL') = (partial_reason IS NOT NULL) AND (partial_reason IS NULL OR length(btrim(partial_reason)) > 0)),
  CONSTRAINT "ck_full_text_indexed" CHECK ((status IN ('INDEXED','PARTIAL')) = (indexed_at IS NOT NULL))
);

CREATE TABLE "article_full_text_chunks" (
  "extraction_id" uuid NOT NULL,
  "page_number" int NOT NULL,
  "chunk_no" int NOT NULL,
  "text_source" article_full_text_source NOT NULL,
  "content" text NOT NULL,
  -- RES-180: stored with positions, so a phrase check reads it instead of
  -- parsing the text again.
  "content_tsv" tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
  PRIMARY KEY ("extraction_id", "page_number", "chunk_no"),
  CONSTRAINT "ck_full_text_chunk_position" CHECK (page_number >= 1 AND chunk_no >= 1),
  CONSTRAINT "ck_full_text_chunk_content" CHECK (char_length(content) BETWEEN 1 AND 20000)
);

CREATE TABLE "group_output_links" (
  "output_id" uuid NOT NULL,
  "group_id" uuid NOT NULL,
  "requested_revision_id" uuid NOT NULL,
  "requested_by" uuid NOT NULL,
  "requested_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "status" group_output_status NOT NULL DEFAULT 'PENDING',
  "decided_by" uuid,
  "decided_at" timestamptz,
  "decision_note" text,
  "accepted_revision_id" uuid,
  "accepted_by" uuid,
  "accepted_at" timestamptz,
  "removed_by" uuid,
  "removed_at" timestamptz,
  CONSTRAINT "ck_group_accepted_pin" CHECK ((accepted_revision_id IS NULL AND accepted_by IS NULL AND accepted_at IS NULL) OR (accepted_revision_id IS NOT NULL AND accepted_by IS NOT NULL AND accepted_at IS NOT NULL)),
  CONSTRAINT "ck_group_accept_requested" CHECK (status <> 'ACCEPTED' OR (accepted_revision_id IS NOT NULL AND accepted_revision_id = requested_revision_id)),
  CONSTRAINT "ck_group_decision" CHECK ((status = 'PENDING' AND decided_by IS NULL AND decided_at IS NULL) OR (status IN ('ACCEPTED','REJECTED','REMOVED') AND decided_by IS NOT NULL AND decided_at IS NOT NULL)),
  CONSTRAINT "ck_group_removal" CHECK ((status = 'REMOVED' AND removed_by IS NOT NULL AND removed_at IS NOT NULL AND accepted_revision_id IS NULL) OR (status <> 'REMOVED' AND removed_by IS NULL AND removed_at IS NULL)),
  PRIMARY KEY ("output_id", "group_id")
);

--- A relation between two artifacts: the preprint of a paper, the journal
--- version that published it, the dataset shipped with it. This is a
--- relation about the PHYSICAL life of a work, not about the knowledge it
--- carries - a record citing another record lives in record_lineage, and
--- a work citing another work lives in knowledge_graph_edges.
---
--- The two ends are named source and target rather than "parent" and
--- "child" because the vocabulary is not a hierarchy: CONCURRENT_WITH is
--- symmetric, and PREPRINT_OF is the inverse of PUBLISHED_VERSION_OF.
--- The direction of a row therefore says what the author asserted, and
--- the reverse row is a different assertion with the inverse word.
---
--- A link grants nothing. It records a fact about two works that both
--- keep their own audience, their own owner and their own access rules.
CREATE TABLE "output_links" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "source_output_id" uuid NOT NULL,
  "target_output_id" uuid NOT NULL,
  "link_type" output_link_type NOT NULL,
  "created_by" uuid,
  "note" text,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_output_link_not_self" CHECK (source_output_id <> target_output_id),
  CONSTRAINT "ck_output_link_note" CHECK (note IS NULL OR length(btrim(note)) > 0),
  CONSTRAINT "uq_output_link" UNIQUE ("source_output_id", "target_output_id", "link_type")
);

CREATE TABLE "achievement_posts" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "user_id" uuid NOT NULL,
  "group_id" uuid,
  "project_id" uuid,
  "output_id" uuid,
  "title" varchar(255) NOT NULL,
  "post_type" post_type NOT NULL DEFAULT 'GENERAL_NEWS',
  "content" text NOT NULL,
  "award_issuer" varchar(255),
  "award_year" int,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP)
);

CREATE TABLE "research_opportunities" (
  "create_idempotency_key" varchar(200),
  "create_request_hash" char(64),
  "create_response" jsonb,
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "group_id" uuid,
  "project_id" uuid,
  "creator_id" uuid NOT NULL,
  "title" varchar(255) NOT NULL,
  "opportunity_kind" opportunity_kind NOT NULL,
  "target_audience" target_audience NOT NULL DEFAULT 'ANY_RESEARCHER',
  "expected_role" varchar(255),
  "required_expertise_tags" text[],
  "description" text,
  "response_sla_days" int NOT NULL DEFAULT 5,
  "auto_fill_on_acceptance" boolean NOT NULL DEFAULT false,
  "application_deadline" timestamptz,
  "status" opportunity_status NOT NULL DEFAULT 'DRAFT',
  "published_at" timestamptz,
  "archived_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_opportunity_sla" CHECK (response_sla_days > 0),
  CONSTRAINT "ck_published_opportunity" CHECK (status = 'DRAFT' OR (application_deadline IS NOT NULL AND published_at IS NOT NULL AND length(btrim(title)) > 0 AND description IS NOT NULL AND length(btrim(description)) > 0)),
  CONSTRAINT "ck_expected_role_text" CHECK (expected_role IS NULL OR length(btrim(expected_role)) > 0)
);

CREATE TABLE "opportunity_applications" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "opportunity_id" uuid NOT NULL,
  "applicant_id" uuid NOT NULL,
  "applicant_note" text NOT NULL,
  "status" opportunity_application_status NOT NULL DEFAULT 'PENDING',
  "response_note" text,
  "response_due_at" timestamptz NOT NULL,
  "responded_by" uuid,
  "applied_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "responded_at" timestamptz,
  "withdrawn_at" timestamptz,
  CONSTRAINT "ck_response_deadline" CHECK (response_due_at >= applied_at),
  CONSTRAINT "ck_application_response" CHECK ((status IN ('PENDING', 'WITHDRAWN') AND responded_by IS NULL AND responded_at IS NULL) OR (status::text IN ('INVITED_TO_DISCUSS', 'DECLINED', 'ACCEPTED') AND responded_by IS NOT NULL AND responded_at IS NOT NULL AND responded_at >= applied_at)),
  CONSTRAINT "ck_application_withdrawal" CHECK ((status = 'WITHDRAWN' AND withdrawn_at IS NOT NULL AND withdrawn_at >= applied_at) OR (status <> 'WITHDRAWN' AND withdrawn_at IS NULL))
);

CREATE TABLE "research_projects" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "code" varchar(100) UNIQUE,
  "title" varchar(500) NOT NULL,
  "description" text,
  "project_type" project_type NOT NULL,
  "group_id" uuid,
  "direction_id" uuid,
  "funding_source" varchar(255),
  "budget_amount" decimal(15,2),
  "start_date" date,
  "end_date" date,
  "status" project_status NOT NULL DEFAULT 'PROPOSAL_DRAFT',
  "archived_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_project_budget" CHECK (budget_amount IS NULL OR budget_amount >= 0),
  CONSTRAINT "ck_project_dates" CHECK (start_date IS NULL OR end_date IS NULL OR end_date >= start_date),
  CONSTRAINT "ck_direction_needs_group" CHECK (direction_id IS NULL OR group_id IS NOT NULL)
);

CREATE TABLE "project_members" (
  "project_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "role" expected_role_type NOT NULL,
  "membership_role" project_member_role NOT NULL DEFAULT 'MEMBER',
  "joined_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  PRIMARY KEY ("project_id", "user_id")
);

CREATE TABLE "project_milestones" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "project_id" uuid NOT NULL,
  "title" varchar(255) NOT NULL,
  "due_date" date NOT NULL,
  "status" milestone_status NOT NULL DEFAULT 'ON_TRACK',
  -- The stage the milestone sits in, and the person responsible for it.
  -- A milestone may be unowned: nobody has to be on the hook for it yet.
  "stage" milestone_stage NOT NULL DEFAULT 'IDEA',
  "owner_id" uuid,
  -- The order of the milestone inside its stage column. The ordering is
  -- best effort: a reorder is a normal operation, so `position` is not
  -- unique and the readers tie-break on `id`.
  "position" integer NOT NULL DEFAULT 0,
  "notes" text,
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP)
);

CREATE TABLE "mentoring_records" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "mentor_id" uuid NOT NULL,
  "student_user_id" uuid,
  "project_id" uuid,
  "student_name" varchar(255) NOT NULL,
  "student_id_code" varchar(50),
  "level" varchar(50) NOT NULL,
  "thesis_title" text NOT NULL,
  "academic_year" int NOT NULL,
  "rbl_origin_id" varchar(100),
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP)
);

CREATE TABLE "interest_circles" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "name" varchar(255) NOT NULL,
  "primary_topic_id" uuid NOT NULL,
  "initiator_id" uuid NOT NULL,
  "upgraded_to_group_id" uuid,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP)
);

CREATE TABLE "interest_circle_members" (
  "circle_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "joined_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  PRIMARY KEY ("circle_id", "user_id")
);

CREATE TABLE "research_records" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "title" varchar(500) NOT NULL,
  "project_id" uuid,
  "milestone_id" uuid,
  "owner_id" uuid NOT NULL,
  "group_id" uuid,
  "topic_id" uuid,
  "problem_statement" text,
  "research_questions" text[],
  "claim" text,
  "evidence" text,
  "methodology" text,
  "finding" text,
  "evidence_of_ai_use" boolean NOT NULL DEFAULT false,
  "ai_task_description" text,
  "ai_contribution_summary" text,
  "human_decision_points" text,
  "record_status" record_status NOT NULL DEFAULT 'DRAFT',
  "visibility" visibility_level NOT NULL DEFAULT 'PRIVATE',
  "pub_status" publication_status NOT NULL DEFAULT 'UNPUBLISHED',
  "trace_id" varchar(100),
  "provenance_tag" data_provenance_type NOT NULL DEFAULT 'HUMAN',
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_milestone_needs_project" CHECK (milestone_id IS NULL OR project_id IS NOT NULL),
  CONSTRAINT "ck_record_group_scope" CHECK (visibility <> 'RESEARCH_GROUP' OR group_id IS NOT NULL)
);

CREATE TABLE "record_files" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "record_id" uuid NOT NULL,
  "uploaded_by" uuid NOT NULL,
  "storage_key" text UNIQUE NOT NULL,
  "file_name" text NOT NULL,
  "mime_type" varchar(100) NOT NULL,
  "size_bytes" bigint NOT NULL,
  "sha256" varchar(64) NOT NULL,
  "visibility" visibility_level NOT NULL DEFAULT 'PRIVATE',
  "access_group_id" uuid,
  "is_available" boolean NOT NULL DEFAULT true,
  "uploaded_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_record_file_size" CHECK (size_bytes > 0),
  CONSTRAINT "ck_record_file_sha256" CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "ck_record_file_access_scope" CHECK ((visibility = 'RESEARCH_GROUP' AND access_group_id IS NOT NULL) OR (visibility = 'FPTU_COMMUNITY') OR (visibility = 'PRIVATE' AND access_group_id IS NULL))
);

CREATE TABLE "record_creation_uploads" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "owner_id" uuid NOT NULL,
  "storage_key" text UNIQUE NOT NULL,
  "file_name" varchar(255) NOT NULL,
  "mime_type" varchar(100) NOT NULL,
  "size_bytes" bigint NOT NULL,
  "sha256" varchar(64) NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "expires_at" timestamptz NOT NULL,
  "verified_at" timestamptz,
  "consumed_at" timestamptz,
  "consumed_file_id" uuid UNIQUE,
  "storage_deleted_at" timestamptz,
  CONSTRAINT "ck_record_creation_upload" CHECK (length(btrim(file_name)) > 0 AND size_bytes > 0 AND sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "ck_record_creation_upload_expiry" CHECK (expires_at > created_at),
  CONSTRAINT "ck_record_creation_upload_consumption" CHECK ((consumed_at IS NULL AND consumed_file_id IS NULL) OR (consumed_at IS NOT NULL AND consumed_file_id IS NOT NULL AND verified_at IS NOT NULL AND storage_deleted_at IS NULL))
);

CREATE TABLE "record_lineage" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "successor_record_id" uuid NOT NULL,
  "predecessor_record_id" uuid,
  "inheritance_type" varchar(100) NOT NULL,
  "rbl_origin_flag" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_lineage_not_self" CHECK (successor_record_id <> predecessor_record_id)
);

-- The records a work reports.
--
-- A record is the LEARNED KNOWLEDGE and a work is an ARTIFACT, and the
-- two are joined many to many: one validated record may be written up in
-- many works - a conference paper, a preprint, a poster, a dataset - and
-- one work may report several records, because a paper usually rests on
-- more than one result.
--
-- The link says where the work came from, not what the work says: the
-- knowledge a work carries lives in knowledge_graph_edges. A link grants
-- NO access: both ends keep their own audience and their own owner, so a
-- link to a private work says nothing about that work.
--
-- A work may outlive its record, so deleting the record drops the link and
-- leaves the work readable.
CREATE TABLE "record_output_links" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "output_id" uuid NOT NULL,
  "record_id" uuid NOT NULL,
  "created_by" uuid,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "uq_record_output_link" UNIQUE ("output_id", "record_id")
);

-- The validations a record carries.
--
-- A validation is an ACT somebody performs: "I looked at this record and
-- it holds". The row says who did it, what kind of check it was, and
-- what the check looked at. It is a separate table rather than three
-- columns on the record because a record may be validated more than once
-- - by a supervisor, then by a peer who re-ran the method - and each of
-- those is its own assertion with its own evidence.
--
-- The evidence here is NOT the record's own `evidence` column. That
-- column is an attribute of the record: it says what backs the claim. The
-- evidence here proves the validation act itself: what the validator
-- actually looked at when they checked it.
--
-- The validator may be the owner of the record. Whether that is allowed
-- is not a question the table answers - it is a question of authority:
-- a supervisor who owns their own record may validate it, because they
-- hold the authority the kind of check asks for. The row records who
-- validated, so a reader can see it was self-attested.
--
-- A validation grants no access: the record keeps its own audience.
CREATE TABLE "record_validations" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "record_id" uuid NOT NULL,
  "validator_id" uuid NOT NULL,
  "validation_type" validation_type NOT NULL,
  "evidence" text,
  "note" text,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "uq_record_validation" UNIQUE ("record_id", "validator_id", "validation_type"),
  CONSTRAINT "ck_record_validation_evidence" CHECK ("evidence" IS NULL OR length(btrim("evidence")) > 0),
  CONSTRAINT "ck_record_validation_note" CHECK ("note" IS NULL OR length(btrim("note")) > 0)
);

CREATE TABLE "knowledge_graph_edges" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "source_entity_type" varchar(50) NOT NULL,
  "source_entity_id" uuid NOT NULL,
  "target_entity_type" varchar(50) NOT NULL,
  "target_entity_id" uuid NOT NULL,
  "relationship_type" edge_type NOT NULL,
  "ai_confidence_score" decimal(3,2),
  "validation_status" edge_validation_status NOT NULL DEFAULT 'PENDING',
  "confirmed_by_user_id" uuid,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_edge_confirmation" CHECK (validation_status <> 'CONFIRMED' OR confirmed_by_user_id IS NOT NULL),
  CONSTRAINT "ck_edge_confidence" CHECK (ai_confidence_score IS NULL OR ai_confidence_score BETWEEN 0 AND 1),
  CONSTRAINT "ck_edge_entity_types" CHECK (source_entity_type IN ('RESEARCH_RECORD', 'OUTPUT', 'PROJECT') AND target_entity_type IN ('RESEARCH_RECORD', 'OUTPUT', 'PROJECT'))
);

CREATE TABLE "user_follows" (
  "follower_id" uuid NOT NULL,
  "entity_type" entity_types NOT NULL,
  "entity_id" uuid NOT NULL,
  "followed_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_follow_not_self" CHECK (entity_type <> 'RESEARCHER' OR follower_id <> entity_id),
  PRIMARY KEY ("follower_id", "entity_type", "entity_id")
);

CREATE TABLE "research_seminars" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "group_id" uuid,
  "organizer_id" uuid NOT NULL,
  "title" varchar(255) NOT NULL,
  "seminar_type" seminar_type NOT NULL,
  "scheduled_at" timestamptz NOT NULL,
  "published_at" timestamptz,
  "location_or_link" text NOT NULL,
  "research_context" text,
  "follow_up_actions" text,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP)
);

CREATE TABLE "digest_preferences" (
  "user_id" uuid PRIMARY KEY,
  "enabled" boolean NOT NULL DEFAULT false,
  "timezone" varchar(100) NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
  "language" varchar(10) NOT NULL DEFAULT 'en',
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP)
);

CREATE TABLE "search_index" (
  "entity_type" search_entity_type NOT NULL,
  "entity_id" uuid NOT NULL,
  "revision_id" uuid,
  "owner_id" uuid,
  "scope_type" output_scope_type NOT NULL DEFAULT 'PERSONAL',
  "scope_group_id" uuid,
  "scope_project_id" uuid,
  "audience" output_audience NOT NULL DEFAULT 'FPTU_COMMUNITY',
  "access_group_id" uuid,
  "title" text NOT NULL,
  "body" text,
  "authors_text" text,
  "doc" tsvector NOT NULL,
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_search_index_entity_type" CHECK (entity_type IN ('OUTPUT','RESEARCHER','GROUP','OPPORTUNITY','PROJECT','RESEARCH_RECORD')),
  CONSTRAINT "ck_search_index_scope" CHECK (entity_type NOT IN ('OUTPUT','RESEARCH_RECORD') OR (scope_type <> 'GROUP' OR access_group_id IS NULL OR access_group_id = scope_group_id)),
  PRIMARY KEY ("entity_type", "entity_id")
);

CREATE TABLE "research_updates" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "event_key" varchar(255) UNIQUE NOT NULL,
  "event_type" research_update_type NOT NULL,
  "actor_id" uuid NOT NULL,
  "output_id" uuid,
  "revision_id" uuid,
  "group_id" uuid,
  "opportunity_id" uuid,
  "seminar_id" uuid,
  "project_id" uuid,
  "occurred_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP)
);

CREATE TABLE "pending_research_updates" (
  "event_key" varchar(255) PRIMARY KEY,
  "job_id" uuid UNIQUE NOT NULL,
  "event_type" research_update_type NOT NULL,
  "actor_id" uuid NOT NULL,
  "output_id" uuid,
  "revision_id" uuid,
  "group_id" uuid,
  "opportunity_id" uuid,
  "seminar_id" uuid,
  "occurred_at" timestamptz NOT NULL
);

CREATE TABLE "digest_deliveries" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "user_id" uuid NOT NULL,
  "period_start" timestamptz NOT NULL,
  "period_end" timestamptz NOT NULL,
  "status" delivery_status NOT NULL DEFAULT 'PENDING',
  "attempts" int NOT NULL DEFAULT 0,
  "next_attempt_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "locked_until" timestamptz,
  "provider_message_id" text,
  "last_error" text,
  "sent_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_digest_period" CHECK (period_end > period_start),
  CONSTRAINT "ck_digest_attempts" CHECK (attempts BETWEEN 0 AND 5),
  CONSTRAINT "ck_digest_sent" CHECK ((status = 'SENT' AND sent_at IS NOT NULL) OR (status <> 'SENT' AND sent_at IS NULL))
);

CREATE TABLE "digest_items" (
  "delivery_id" uuid NOT NULL,
  "subject_type" digest_subject_type NOT NULL,
  "subject_id" uuid NOT NULL,
  "event_id" uuid NOT NULL,
  "matched_reasons" jsonb NOT NULL DEFAULT ('[]'::jsonb),
  "content_snapshot" jsonb NOT NULL,
  CONSTRAINT "ck_digest_item_json" CHECK (jsonb_typeof(matched_reasons) = 'array' AND jsonb_typeof(content_snapshot) = 'object'),
  PRIMARY KEY ("delivery_id", "subject_type", "subject_id")
);

CREATE UNIQUE INDEX "uq_full_text_file_version" ON "article_full_text_extractions" ("file_id", "extractor_version");

CREATE INDEX "output_revision_files_file_id_idx" ON "output_revision_files" ("file_id");

CREATE UNIQUE INDEX "uq_background_job_request" ON "background_jobs" ("owner_id", "kind", "idempotency_key");
CREATE INDEX "audit_logs_entity_entity_id_idx" ON "audit_logs" ("entity", "entity_id");
CREATE INDEX "audit_logs_actor_id_idx" ON "audit_logs" ("actor_id");
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs" ("created_at");

CREATE UNIQUE INDEX "uq_outbox_delivery" ON "outbox" ("job_id", "generation", "destination");

CREATE UNIQUE INDEX "uq_users_email_normalized" ON "users" ((lower(btrim(email))));

CREATE INDEX "idx_researcher_profiles_openalex_author" ON "researcher_profiles" ("openalex_author_id") WHERE "openalex_author_id" IS NOT NULL;

CREATE UNIQUE INDEX "uq_researcher_author_names_user_name" ON "researcher_author_names" ("user_id", "name");

CREATE INDEX "idx_researcher_author_names_user" ON "researcher_author_names" ("user_id");

-- A researcher may hold several stints at the same institution: the same
-- institution in two different years, or two different positions in the
-- same year. The unique constraint therefore covers the whole shape of a
-- stint and not the institution alone.
--
-- NULLS NOT DISTINCT because a prefilled row has no position and a row
-- with unknown years has no start year: without it, two such rows would
-- both be allowed and the constraint would not constrain anything.
CREATE UNIQUE INDEX "uq_researcher_affiliations_stint" ON "researcher_affiliations" ("user_id", "institution_id", "position_id", "year_start") NULLS NOT DISTINCT;

CREATE INDEX "idx_researcher_affiliations_user" ON "researcher_affiliations" ("user_id");

CREATE INDEX "idx_researcher_affiliations_institution" ON "researcher_affiliations" ("institution_id");

CREATE INDEX "idx_researcher_affiliations_institution_ref" ON "researcher_affiliations" ("institution_ref_id");

CREATE INDEX "idx_researcher_affiliations_department" ON "researcher_affiliations" ("department_id");

CREATE INDEX "idx_researcher_affiliations_position" ON "researcher_affiliations" ("position_id");

CREATE INDEX ON "user_role_assignments" ("user_id", "role");

CREATE UNIQUE INDEX ON "oidc_identities" ("issuer", "subject");

CREATE UNIQUE INDEX ON "oidc_identities" ("id", "user_id");

CREATE INDEX ON "user_sessions" ("user_id", "expires_at");

CREATE INDEX ON "user_sessions" ("identity_id", "idp_sid");

CREATE INDEX "idx_field_provenance_entity" ON "field_provenance" ("entity_type", "entity_id");

CREATE INDEX "idx_field_provenance_source" ON "field_provenance" ("source");

CREATE UNIQUE INDEX ON "research_fields" ("source", "external_id");

CREATE UNIQUE INDEX ON "research_subfields" ("source", "external_id");

CREATE INDEX ON "research_subfields" ("field_id");

CREATE INDEX "idx_topic_embeddings_topic" ON "topic_embeddings" ("topic_id");

CREATE INDEX "idx_topic_suggestions_expiry" ON "topic_suggestion_requests" ("expires_at");

CREATE UNIQUE INDEX ON "research_topics" ("source", "external_id");

CREATE INDEX "idx_topic_subfield_name" ON "research_topics" ("subfield_id", (lower(btrim(name))));

CREATE UNIQUE INDEX ON "research_interests" ("user_id", "topic_id");

CREATE INDEX ON "research_interests" ("topic_id", "user_id");

CREATE INDEX ON "researcher_profile_majors" ("subfield_id");

CREATE INDEX ON "group_members" ("user_id", "group_id");

-- The leaders of a group. The partial index keeps the read off the plain
-- member rows: a group leader is a membership row whose role says so.
CREATE INDEX "idx_group_members_leader" ON "group_members" ("group_id") WHERE role = 'GROUP_LEADER';

CREATE UNIQUE INDEX ON "group_directions" ("id", "group_id");

CREATE INDEX ON "research_outputs" ("owner_id");

CREATE UNIQUE INDEX "uq_output_creator_create_key" ON "research_outputs" ("created_by", "create_idempotency_key");

CREATE INDEX ON "resource_handovers" ("performed_by", "performed_at");

CREATE UNIQUE INDEX ON "output_revisions" ("output_id", "revision_no");

CREATE UNIQUE INDEX ON "output_revisions" ("output_id", "id");

CREATE INDEX ON "output_external_ids" ("output_id", "source");

CREATE UNIQUE INDEX ON "output_authors" ("output_id", "author_order");

CREATE UNIQUE INDEX ON "output_authors" ("output_id", "user_id");

CREATE INDEX ON "output_authors" ("user_id", "output_id");

CREATE UNIQUE INDEX ON "output_authors" ("id", "output_id");

CREATE UNIQUE INDEX ON "publication_claims" ("output_id", "user_id");

CREATE INDEX ON "publication_claims" ("user_id", "status");

CREATE INDEX ON "output_topics" ("topic_id", "revision_id");

CREATE UNIQUE INDEX ON "output_files" ("output_id", "id");

CREATE INDEX ON "group_output_links" ("group_id", "status", "requested_at");

-- The links of one work: the reader follows the chain out of a work in
-- both directions, so both ends are indexed.
CREATE INDEX ON "output_links" ("source_output_id", "link_type");

CREATE INDEX ON "output_links" ("target_output_id", "link_type");

-- The works that report a given record, and the records a given work
-- reports. The reader follows the relation out of either end, so both
-- ends are indexed.
CREATE INDEX ON "record_output_links" ("output_id");

CREATE INDEX ON "record_output_links" ("record_id");

CREATE UNIQUE INDEX "uq_opportunity_creator_create_key" ON "research_opportunities" ("creator_id", "create_idempotency_key");

CREATE INDEX ON "research_opportunities" ("group_id");

CREATE INDEX ON "research_opportunities" ("project_id");

CREATE INDEX ON "research_opportunities" ("status", "application_deadline");

CREATE INDEX ON "opportunity_applications" ("opportunity_id", "applicant_id", "applied_at");

CREATE INDEX ON "opportunity_applications" ("applicant_id", "applied_at");

CREATE INDEX ON "opportunity_applications" ("opportunity_id", "status", "applied_at");

CREATE INDEX ON "project_members" ("user_id", "project_id");

-- The leaders of a project. The partial index keeps the read off the plain
-- member rows: a project leader is a membership row whose membership_role
-- says so. The contribution role is a different axis and is not indexed here.
CREATE INDEX "idx_project_members_leader" ON "project_members" ("project_id") WHERE membership_role = 'PROJECT_LEADER';

CREATE UNIQUE INDEX ON "project_milestones" ("id", "project_id");

CREATE INDEX ON "project_milestones" ("project_id");

-- The whole board of a project in board order, in one query.
CREATE INDEX "idx_project_milestones_board" ON "project_milestones" ("project_id", "stage", "position");

-- The owner of a milestone, for the "my milestones" read.
CREATE INDEX "idx_project_milestones_owner" ON "project_milestones" ("owner_id");

-- The project hub read model: a project list filtered by the group, by the
-- membership of the caller, or by the leadership of the caller. Each filter
-- carries its own index, whose leading column is the column that carries the
-- filter.
--
-- `archived_at` is the second column on purpose. An archived project is not
-- somewhere to post, so the list that offers the containers to post into
-- reads the active rows first and orders them by the archive column; the
-- index carries that ordering instead of the database sorting the rows.
CREATE INDEX "idx_research_projects_group" ON "research_projects" ("group_id", "archived_at");

CREATE INDEX "idx_research_projects_direction" ON "research_projects" ("direction_id");

-- The archive rule: an archived project is not somewhere to post into, so
-- the list that offers the containers to post into reads the active rows.
-- The partial index keeps that read off the archived rows entirely: an
-- archived project is retained, but it is not a candidate.
CREATE INDEX "idx_research_projects_active" ON "research_projects" ("created_at") WHERE "archived_at" IS NULL;

-- A project list filtered by member: the caller is a member of the project.
-- The index on `project_members (user_id, project_id)` already carries it.

CREATE INDEX ON "research_records" ("owner_id");

-- The attachments of one record: the reader opens a record and lists the
-- documents that stand behind it.
CREATE INDEX ON "record_files" ("record_id");

-- The files a researcher uploaded themselves, for the owner's own view.
CREATE INDEX ON "record_files" ("uploaded_by");

-- The reader follows the validations out of the record, and the
-- validator's own list of the records they checked is read the other way.
CREATE INDEX ON "record_validations" ("record_id");

CREATE INDEX ON "record_validations" ("validator_id");

CREATE INDEX ON "knowledge_graph_edges" ("source_entity_type", "source_entity_id");

CREATE INDEX ON "knowledge_graph_edges" ("target_entity_type", "target_entity_id");

CREATE UNIQUE INDEX ON "knowledge_graph_edges" ("source_entity_type", "source_entity_id", "target_entity_type", "target_entity_id", "relationship_type");

CREATE INDEX ON "user_follows" ("entity_type", "entity_id", "follower_id");

CREATE INDEX ON "research_updates" ("occurred_at");

CREATE UNIQUE INDEX ON "digest_deliveries" ("user_id", "period_start", "period_end");

COMMENT ON TABLE "users" IS 'Active FACULTY baseline = RESEARCHER without an automatic grant. STUDENT/STAFF baseline = authenticated GUEST. ADMIN and RESEARCHER grants are independent; STAFF is not automatically ADMIN. Inactive users have no effective roles or sessions. Provisioned/invited accounts only; backend controls user_type and roles.';

COMMENT ON COLUMN "users"."fptu_guid" IS 'Nullable until institutional ID is verified; never invent a placeholder. Do not infer authorization from email domain alone.';

COMMENT ON COLUMN "users"."email" IS 'SQL normalizes lowercase/trim; this is the sole local login identifier.';

COMMENT ON COLUMN "users"."academic_rank" IS 'The academic rank (hoc ham): NONE, ASSOC_PROF or PROF. A closed set — the labels are resolved per locale at display time, and the code is the stored contract.';

COMMENT ON COLUMN "users"."academic_degree" IS 'The academic degree (hoc vi): NONE, BACHELOR, MASTER, PHD or DSC. A closed set, independent of the rank — a degree is earned, a rank is appointed.';

COMMENT ON TABLE "user_role_assignments" IS 'One unrevoked assignment per user/role. Explicit role required. MANUAL requires a different granting user; backend enforces ADMIN policy. SYSTEM is only for trusted server commands such as first-admin bootstrap, never a client-selectable source. Grants activate at granted_at. Revoke retains history and does not remove faculty baseline RESEARCHER. No bootstrap endpoint/seed is implemented.';

COMMENT ON TABLE "local_credentials" IS 'One credential row per user; email stays in users. Initial/reset credentials require password change. SQL stamps hash changes and revokes all existing app sessions (LOCAL/OIDC) atomically. Backend verifies password, gates must_change_password, authorizes resets and locks credentials during login/password changes. Hashing, login APIs and invitation/reset delivery are not implemented.';

COMMENT ON COLUMN "local_credentials"."password_hash" IS 'One-way password hash generated by a vetted backend password library. Never plaintext or reversible encryption.';

COMMENT ON TABLE "oidc_identities" IS 'OIDC identity is the verified (iss, sub) pair, not email. Issuer/client configuration and secrets are server-side. Link to institutional user only after trusted identity verification.';

COMMENT ON TABLE "oidc_login_attempts" IS 'Short-lived Authorization Code + PKCE S256 state. Hash state/nonce/browser-binding secrets; encrypt verifier using a key outside DB. Atomic consume prevents replay. Validate issuer, signature, audience, azp/exp/nonce and browser binding before creating session. No authorization code or raw ID/access/refresh token stored.';

COMMENT ON TABLE "user_sessions" IS 'Shared app session for LOCAL and future OIDC. LOCAL has no identity; OIDC identity must belong to user (composite FK). Direct user FK also protects LOCAL sessions. SQL INSERT guard locks the user FOR SHARE and rejects inactive accounts; auth/account transactions use READ COMMITTED. Backend locks users before local_credentials, verifies authentication, then inserts and commits. Partial index on unrevoked user sessions is in SQL. Opaque cookie hash only; no role snapshot. Each request validates expiry, active account, current roles and mandatory password change for LOCAL. Logout/password change/deactivation revoke sessions. Backend authentication is not implemented by this table.';

COMMENT ON TABLE "researcher_profiles" IS 'Shared by faculty, students and staff. Profile existence does not grant researcher/admin access. API completes researcher onboarding only after profile/paper review and at least one ACTIVE interest.';

COMMENT ON COLUMN "researcher_profiles"."papers_reviewed_at" IS 'May be set after explicitly confirming no matching publications.';

COMMENT ON COLUMN "researcher_profiles"."openalex_author_id" IS 'The OpenAlex author id of the researcher, e.g. A5023888391. Set when the researcher confirms the author during onboarding. Null when the researcher has no OpenAlex profile, in which case the name plus the hard-coded FPT University affiliation is the fallback. Not unique: OpenAlex merges duplicate author profiles, so several researchers may share one id.';

COMMENT ON COLUMN "researcher_profiles"."openalex_display_name" IS 'The canonical display name OpenAlex holds for the author. Kept apart from users.full_name: the account name is what the researcher types, this one is what the source says, and they differ often enough that overwriting one with the other loses information.';

COMMENT ON COLUMN "researcher_profiles"."openalex_h_index" IS 'The h-index OpenAlex reports for the author. Career-lifetime, so it favours a long career over a hot recent topic; openalex_2yr_mean_citedness is the recency-weighted counterpart.';

COMMENT ON COLUMN "researcher_profiles"."openalex_i10_index" IS 'The number of works with at least ten citations, as OpenAlex reports it.';

COMMENT ON COLUMN "researcher_profiles"."openalex_2yr_mean_citedness" IS 'The mean citations per work over the last two years. Recency-weighted, so it says how much the author is cited now rather than how much they ever were.';

COMMENT ON COLUMN "researcher_profiles"."openalex_synced_at" IS 'When the OpenAlex author payload was last fetched for this researcher. Null when it never was.';

COMMENT ON TABLE "researcher_author_names" IS 'The byline spellings OpenAlex has observed for a researcher. One row per spelling; is_canonical marks the one OpenAlex calls the display name. The set is what the name-based identity resolution matches against, and it has to be a table because it is queried rather than displayed. The names are the source spelling, not normalised — normalisation happens when they are compared.';

COMMENT ON TABLE "researcher_affiliations" IS 'The institutions a researcher was affiliated with, and the years they were there. The year range is what makes an affiliation decidable: a year at FPT University is the platform''s business, a year at another institution is not. is_primary marks the affiliation the researcher is at now. institution_id is the ROR id of the institution when it is known and the OpenAlex id otherwise; openalex_institution_id keeps the id OpenAlex reported. institution_ref_id points at the institutions table and is null until the researcher picks the institution from the dropdown. The department and the position are lookup tables, and the months are null on the rows OpenAlex prefilled because it reports years only.';

COMMENT ON TABLE "researcher_openalex_snapshots" IS 'The raw OpenAlex author payload for a researcher, kept whole. The structured columns cover what the platform queries on — the counts on the profile, the names and the affiliations in their own tables — and this snapshot keeps the rest (the topics, the yearly counts, the award links) without a migration every time OpenAlex adds a field. One row per researcher: the last fetch wins.';

COMMENT ON TABLE "field_provenance" IS 'Field-level provenance for auto-generated data. source classifies WHO STANDS BEHIND the value (PAPER/AI_TRACE/AI_INF/HUMAN/EXT/UNK), not the channel the data travelled through; sourceKind/sourceRef carry the channel. PK includes source_ref so an overwritten field keeps its history. Only auto-generated fields get a row - a field typed by a user is HUMAN by definition. is_locked is set when a human confirms a value: a sync job must never overwrite a locked field. AI without a replayable trace is AI_INF, never UNK; UNK means the value exists but its origin cannot be traced.';

COMMENT ON TABLE "research_fields" IS 'OpenAlex Field, not Domain. internal_code is optional FPTU code, never the provider ID. Upsert imported nodes using (source,external_id), not name.';

COMMENT ON TABLE "institutions" IS 'The institutions of the platform, mirrored from the Research Organization Registry. ror is the identity: it survives the renames and the merges that break a display name, so the history of a researcher who worked there stays attached to the same row. name is the registry display name; name_vi is the Vietnamese label when the registry has one. types are the ROR organization types (education, company, funder, ...). Upsert on ror, never on the name.';

COMMENT ON TABLE "institution_aliases" IS 'The alternative names of an institution. The registry records them, and a researcher types the spelling they know rather than the one the registry happens to use, so the aliases have to be searchable next to the official name. search_text is the accent-folded form of the alias.';

COMMENT ON TABLE "institution_search" IS 'The flat, accent-folded search text of an institution: its name and every alias, lowercased and with the diacritics removed. The folding happens on write rather than through the unaccent extension, so the search needs nothing beyond the trigram index the schema already relies on.';

COMMENT ON TABLE "departments" IS 'The departments of the institutions. Listed for the whole platform first: institution_id is nullable and is the place for the refinement that needs per-institution data. A department is not the academic rank and not the degree level.';

COMMENT ON TABLE "positions" IS 'The posts a researcher holds: the job title. Deliberately not the academic rank (a conferred distinction with three values, held on the account) and not the degree level of an education history (what was studied). The position is the appointment, it is open-ended, and it changes with the job.';

COMMENT ON TABLE "research_subfields" IS 'OpenAlex Subfield belongs to exactly one Field. Import parent by its external ID before child. No Area Owner.';

COMMENT ON TABLE "research_topics" IS 'Other creates an active LOCAL topic immediately. SQL partial UNIQUE(subfield_id,lower(name)) WHERE source=LOCAL prevents duplicate local names. Imported IDs may share labels with LOCAL or other imported IDs without merging; UI displays source/ID. Import never updates by name or overwrites LOCAL. No taxonomy approval queue.';

COMMENT ON TABLE "research_interests" IS 'One effective interest per user/topic. User selection, even of OPENALEX topics, is DECLARED/ACTIVE. Personal inference is INFERRED/SUGGESTED; acceptance preserves INFERRED and sets ACTIVE. Rejection keeps negative feedback. Guest cannot write interests.';

COMMENT ON TABLE "research_groups" IS 'Every active researcher, including a granted student/staff researcher, may create a group and become its Leader. No minimum members. Backend authenticates creator; SQL requires eligible leader. Leadership lives in group_members: a leader is a membership row with role = GROUP_LEADER, and several leaders per group are allowed. Membership queries include the group_members rows. Handover through resource_handovers preserves history; inactive leader does not delete/archive the group.';

COMMENT ON COLUMN "research_groups"."visibility" IS 'The default audience of the new posts of a group. CONTAINER keeps them for the members, FPTU_COMMUNITY opens them to the whole community. A post keeps the audience it was created with, so changing this affects new posts only.';

COMMENT ON COLUMN "research_outputs"."scope_type" IS 'The posting context of the work: PERSONAL (its author owns it), GROUP (the group owns it), PROJECT (the project owns it). It decides who may change the audience and it never changes after creation, because moving a work to another container would silently change who may edit it.';

COMMENT ON COLUMN "research_outputs"."scope_group_id" IS 'The group the work was posted in. For a GROUP scope it is the group itself; for a PROJECT scope it is the parent group, when the project has one. A project post is readable by the whole group, so the group leads manage it too.';

COMMENT ON COLUMN "research_outputs"."scope_project_id" IS 'The project the work was posted in. Set only for a PROJECT scope.';

COMMENT ON COLUMN "research_outputs"."audience" IS 'Who may read the work. CONTAINER resolves to the group, or to the parent group of a project. The group default is snapshotted here when the work is created, and a post keeps the audience it was created with.';

COMMENT ON COLUMN "research_outputs"."access_group_id" IS 'The group whose banner the work carries. Display information only: it grants no authority over the work.';

COMMENT ON COLUMN "group_members"."archived_at" IS 'Removed memberships are retained; only unarchived rows grant access.';

COMMENT ON COLUMN "group_directions"."archived_at" IS 'UI deletion archives the direction and preserves project references.';

COMMENT ON TABLE "research_outputs" IS 'One work regardless of authors/groups. DRAFT/SHARED/ARCHIVED describe internal sharing, not journal publication. Owner plus effective researcher access is required to edit/release. The scope (scope_type, scope_group_id, scope_project_id) says where the work was posted and who owns it; the audience says who may read it. Current audience applies to ALL versions and linked groups; a group link never widens access. Discovery uses released_output_versions, not drafts.';

COMMENT ON COLUMN "research_outputs"."doi" IS 'SQL normalizes DOI names and decodes doi.org resolver paths. Article creation reports a conflicting DOI. OpenAlex ingest can reuse the existing work for an authorship claim.';

COMMENT ON COLUMN "research_outputs"."owner_id" IS 'MVP researcher explicitly adds a work they manage; backend sets authenticated creator as owner. Ownerless import is reserved for a future verified assignment flow and cannot be shared. Claim never grants ownership. Handover uses resource_handovers.';

COMMENT ON COLUMN "research_outputs"."import_state" IS 'State of the external ingest for this work. NONE: not from an external pull. CANDIDATE: pulled from OpenAlex, still waiting for a researcher to review it. ACCEPTED: a researcher confirmed the work is theirs; owner_id is set. This is a property of the work, not of a reviewer: rejecting a candidate is recorded per researcher in publication_claims.status = REJECTED and never changes this column, because one researcher rejecting a work says nothing about whether a co-author may still claim it. There is no global REJECTED or DISMISSED state - a rejected candidate is still stored, it is just never suggested again to the researcher who rejected it.';

COMMENT ON TABLE "record_output_links" IS 'The records a work reports, and the works that report a record. A record is the LEARNED KNOWLEDGE and a work is an ARTIFACT; the relation is many to many, because one record may be written up in many works and one work may report several records. The link says where the work came from, not what the work says: the knowledge a work carries lives in knowledge_graph_edges. A link grants no access - both ends keep their own audience and their own owner. A work may outlive its record, so deleting the record drops the link and leaves the work readable.';

COMMENT ON COLUMN "record_output_links"."created_by" IS 'Who asserted the link. Data, not proof of identity: the author of a link may be gone while the link stays.';

COMMENT ON TABLE "record_validations" IS 'The validations a record carries. A validation is an ACT somebody performs: the row says who checked the record, what kind of check it was, and what the check looked at. It is a separate table rather than columns on the record because a record may be validated more than once - by a supervisor, then by a peer who re-ran the method - and each of those is its own assertion with its own evidence. The evidence here is NOT the record evidence column: that column is an attribute of the record and says what backs the claim, while this evidence proves the validation act itself. The validator may be the owner of the record - whether that is allowed is a question of authority, decided by can_validate_record, not by this table - and the row records who validated, so a reader can see the check was self-attested. A validation grants no access: the record keeps its own audience.';

COMMENT ON COLUMN "record_validations"."validator_id" IS 'Who performed the validation. The validator is the session holder, never a value from the request body. The same person may not validate the same record twice in the same way: uq_record_validation makes the assertion unique.';

COMMENT ON COLUMN "record_validations"."validation_type" IS 'What kind of check it was. SUPERVISOR is an authority claim and needs the group lead, the project lead or an admin; PEER_REVIEW, REPLICATION, DATA_CHECK and METHOD_REVIEW are expertise claims and any researcher who may read the record may perform them. There is no AI-scored value: a machine-proposed relation is not a validation and lives in knowledge_graph_edges instead.';

COMMENT ON COLUMN "record_validations"."evidence" IS 'What the validation looked at - the proof that the check was actually performed. This is NOT the record evidence attribute, which says what backs the claim. An empty evidence is not stored.';

COMMENT ON COLUMN "record_validations"."note" IS 'The validator comment, in their own words. Optional, but an empty note is not stored.';

COMMENT ON TABLE "resource_handovers" IS 'Append-only owner/Leader handover ledger, not generic audit. BEFORE INSERT prepares evidence/time; AFTER INSERT locks resource, compares expected previous holder, checks declared actor is active ADMIN and recipient active researcher, and updates holder. For a group the holder is the set of GROUP_LEADER members, so a handover promotes the new user to GROUP_LEADER and demotes the previous leaders to MEMBER. Skipped ON CONFLICT inserts have no holder side effects; errors roll back history and holder together. SQL has partial history indexes for non-null output_id/group_id. Backend verifies authenticated actor/evidence; inactive previous holder requires institutional authorization. No automatic transfer or private-content bypass. Runtime must route all existing-holder changes through this table, never direct owner_id or membership-role updates.';

COMMENT ON COLUMN "resource_handovers"."authorization_reference" IS 'Reference to verified consent/official authorization, not a client assertion. Backend verifies evidence before insert.';

COMMENT ON TABLE "output_revisions" IS 'NULL released_at = editable draft. Release is an owner action, not a review. SQL freezes released metadata and revision-topic/file links. Publish revision and current_release_id atomically. New draft does not change current personal/group release.';

COMMENT ON COLUMN "output_revisions"."publication_date" IS 'Canonical YYYY, YYYY-MM or YYYY-MM-DD at the recorded precision.';

COMMENT ON COLUMN "output_external_ids"."source" IS 'E.g. OPENALEX, SCOPUS. Presence here records metadata origin, not a quality certification.';

COMMENT ON TABLE "output_authors" IS 'The names here are part of the search document of the work, so an insert, update or delete has to rebuild it (trigger sync_search_index_authors).';

COMMENT ON COLUMN "output_authors"."user_id" IS 'Optional internal account mapping; external coauthors need no login.';

COMMENT ON TABLE "publication_claims" IS 'One row per (work, researcher). The claim is where a researcher says something about a work that was suggested to them, and it is the only place a rejection lives: status = REJECTED means this researcher does not want this work, and the work itself stays import_state = CANDIDATE because one researcher rejecting a work says nothing about whether a co-author may still claim it. The (user_id, status) index serves the review queue (status = SUGGESTED) and the rejection list (status = REJECTED) without scanning every claim of the work. API confirms the claim and maps output_authors.user_id in one transaction after resolving author conflicts. A claim never approves institutional publication.';

COMMENT ON COLUMN "publication_claims"."author_id" IS 'Stable authorship identifier; must belong to output_id.';

COMMENT ON TABLE "output_topics" IS 'Topics of a specific output revision. Filter Discovery only through current released revision; draft tags never affect shared search. SQL freezes links once revision is released.';

COMMENT ON TABLE "output_files" IS 'Immutable payload metadata; visibility/availability may be restricted immediately. Download requires BOTH output access and file access, plus a released revision attachment unless requester is manager. Group approval never grants file access.';

COMMENT ON TABLE "article_full_text_extractions" IS 'One extraction of a stored Article PDF per extractor version. Use for search indexing and user-requested Assistant analysis of selected PDFs only. Check current revision and file access before sharing bounded passages with the configured model. Never return raw extracted text via the API.';

COMMENT ON COLUMN "article_full_text_extractions"."search_doc" IS 'Distinct lexemes of every chunk, without positions. NULL when not searchable, when the snapshot has no chunks, or when it exceeds the tsvector size limit; search then falls back to the chunks.';

COMMENT ON TABLE "article_creation_uploads" IS 'Owner-scoped temporary Article PDF. Consumption links the verified object to its durable file record. Cleanup deletes only expired unconsumed objects.';

COMMENT ON TABLE "output_revision_files" IS 'Reuse one immutable stored file in multiple revisions. Composite FKs ensure revision and file belong to the same output. Frozen after release.';

COMMENT ON TABLE "group_output_links" IS 'Group curation only. Leader may directly insert ACCEPTED for an owned released work; no self-application. Pending/rejected new request preserves previous accepted pin. Removal clears ONLY this group pin. New released revision needs separate acceptance to replace group content. Root visibility always applies. No minimum group size.';

COMMENT ON TABLE "output_links" IS 'The relation between two artifacts: the preprint of a paper, the journal version that published it, the dataset shipped with it. This is a relation about the physical life of a work, not about the knowledge it carries - a record that cites another record lives in record_lineage, and a work that cites another work lives in knowledge_graph_edges. A link grants nothing: both works keep their own audience, their own owner and their own access rules, and the link is only visible to a reader who may see both ends. The direction is what the author asserted: the source is the later or the containing work, the target the earlier or the contained one. The reverse of a link is a separate row with the inverse word (PREPRINT_OF and PUBLISHED_VERSION_OF), because the two say different things. A work may be linked to another work without any record behind it, and a link never implies that the two works share an owner.';

COMMENT ON COLUMN "output_links"."source_output_id" IS 'The later or containing work: the published journal version of a preprint, the paper a dataset supplements, the work derived from an earlier one. It may not equal target_output_id.';

COMMENT ON COLUMN "output_links"."target_output_id" IS 'The earlier or contained work: the preprint of a published paper, the dataset a paper ships, the work another one was derived from.';

COMMENT ON COLUMN "output_links"."link_type" IS 'The relation between the two works. PREPRINT_OF and PUBLISHED_VERSION_OF are the two ends of one version chain; SUPPLEMENTS and SUPPLEMENTED_BY are its two ends as well; DERIVED_FROM points at the work a work was derived from; CONCURRENT_WITH says the two appeared at the same time and neither is derived from the other; LINKED_ARTICLE says the source work is the artifact behind, or accompanies, the target article. LINKED_ARTICLE has no inverse - the article does not claim the work, it simply names it - and a work names exactly one linked article, which uq_output_link_one_linked_article enforces.';

COMMENT ON COLUMN "output_links"."created_by" IS 'Who asserted the relation. Data, not proof of identity: the author of a link may be gone while the link stays.';

COMMENT ON COLUMN "output_links"."note" IS 'Why the relation holds, in the words of the person who asserted it. Optional, but an empty note is not stored.';

COMMENT ON TABLE "research_opportunities" IS 'Personal opportunities allow NULL group/project. Creation in group/project scope requires management rights. Active researchers may manage existing opportunities as creator, active group leader or GROUP_LEADER; project leadership alone grants no edit access. An opportunity is a public job posting: a group publishes it to attract people from outside the group, so the scope never narrows who may read it. Kind, target audience and free-text role are independent and grant no access. SLA is calendar days including weekends/holidays. Deadline is the exact application cutoff.';

COMMENT ON TABLE "opportunity_applications" IS 'SQL partial UNIQUE(opportunity_id,applicant_id) WHERE status <> WITHDRAWN. Resubmission inserts new ID only after previous withdrawal. Terminal rows are immutable; transition only from PENDING. SQL locks parent when inserting, checks OPEN/deadline/archive and researcher eligibility. Backend authenticates withdrawal actor and response handler; conditional updates prevent response/withdraw races. Closing does not decline old applications.';

COMMENT ON COLUMN "opportunity_applications"."response_due_at" IS 'SQL insert trigger sets applied_at and snapshots SLA in calendar days (Asia/Ho_Chi_Minh). Never recalculated on opportunity edit.';

COMMENT ON TABLE "project_members" IS 'Project leadership lives in this table: a project leader is a membership row with membership_role = PROJECT_LEADER, and several leaders per project are allowed. The contribution role (role) is a different axis and says what the member contributes. Project membership is independent of group membership.';

COMMENT ON COLUMN "project_members"."role" IS 'The role the member holds in the project. It is the expected role type, not the group membership role, and it carries no authority: the authority of a member is the separate membership_role column.';

COMMENT ON COLUMN "project_members"."membership_role" IS 'The authority tier of the membership: PROJECT_LEADER or MEMBER. It is deliberately separate from the contribution role, because what a member contributes and whether they may manage the project are two independent facts. Several PROJECT_LEADER rows per project are allowed, and no leader is more authoritative than another.';

COMMENT ON COLUMN "project_milestones"."stage" IS 'Where the milestone sits in the research lifecycle. It is a different axis from the status: the status is the health of the milestone, the stage is its position in the pipeline.';

COMMENT ON COLUMN "project_milestones"."owner_id" IS 'The person responsible for the milestone. Nullable: an unassigned milestone is legitimate, and a deleted user leaves the milestone unowned.';

COMMENT ON COLUMN "project_milestones"."position" IS 'The order of the milestone inside its stage column. Best effort and not unique; the readers tie break on id.';

COMMENT ON COLUMN "research_projects"."archived_at" IS 'An archived project is retained but is not somewhere to post: it is kept out of the container list.';

COMMENT ON COLUMN "research_projects"."description" IS 'Free text that says what the project is about. Nullable: a project may be created without one, and it is the body of the project row in the search index.';

COMMENT ON TABLE "research_records" IS 'Retained advanced-phase module; not the publication table. API enforces validation transitions, group/project access and audit history. A record is the LEARNED KNOWLEDGE - what was learned - while research_outputs is an ARTIFACT - what was produced from it; the two are joined many to many by record_output_links, so a record may have many works, a work may report many records, and either may stand alone.';

COMMENT ON COLUMN "research_records"."visibility" IS 'Who may read the record. PRIVATE is the owner working copy, RESEARCH_GROUP is the group the record belongs to, and FPTU_COMMUNITY is the top tier - the whole university. There is no level beyond it: ResearchOS is an FPTU-internal platform, so "visible on the public internet" is not a visibility this product models.';

COMMENT ON COLUMN "research_records"."group_id" IS 'Explicit access scope for RESEARCH_GROUP visibility, even without a project.';

COMMENT ON COLUMN "research_records"."topic_id" IS 'Subfield and Field are derived from this Topic.';

COMMENT ON TABLE "record_files" IS 'Immutable payload metadata of the documents attached to a record. A record is the LEARNED KNOWLEDGE, so its files are the evidence behind it: the uploaded object is written once, and only its visibility and availability may change afterwards. An attachment is not an Article PDF - it is whatever document backs the claim, so nothing is extracted from it and no title, author or date is ever read out of it. The visibility of a file may never be broader than the visibility of the record that carries it, and the API enforces that rule because the database cannot compare two columns of two rows.';

COMMENT ON TABLE "record_creation_uploads" IS 'Owner-scoped temporary evidence document. The session only verifies that the object landed and matches the declared digest; nothing is extracted from it and no job is submitted. Consumption links the verified object to its durable record_files row. Cleanup deletes only expired unconsumed objects.';

COMMENT ON TABLE "knowledge_graph_edges" IS 'Polymorphic endpoints intentionally retained; backend validates existence, access and deletion handling. There are no database FKs for these endpoint UUIDs.';

COMMENT ON TABLE "user_follows" IS 'OUTPUT supports following a paper. API validates polymorphic target, visibility and cleanup. Follow does not grant access.';

COMMENT ON COLUMN "research_seminars"."organizer_id" IS 'Always a user; group affiliation is group_id. Removed ambiguous organizer_type.';

COMMENT ON TABLE "digest_preferences" IS 'Researcher opt-in only. Weekly MVP; no daily/monthly selector. Worker skips empty periods and rechecks role, account status, opt-out and visibility immediately before delivery.';

COMMENT ON TABLE "search_index" IS 'Search index for the Search screen, covering six entity types: OUTPUT, RESEARCHER, GROUP, OPPORTUNITY, PROJECT, RESEARCH_RECORD. A plain table, not a materialized view, so a publish is visible immediately instead of waiting for a refresh schedule. Triggers maintain it: sync_search_index upserts on the source rows, sync_search_index_delete removes the row when the source is deleted, guard_search_index_entity checks the polymorphic entity reference (entity_id has no foreign key because it points at six different tables). Only the current released revision of a SHARED output is indexed; an accepted but unpublished work stays out of Search and remains visible only in the owner profile. A project row is indexed while the project is running: an archived or cancelled project leaves the index. scope_type/scope_group_id/scope_project_id/audience are copied here so access filtering needs no join back to the source table. The document contains the author names, so a change to output_authors has to rebuild it (trigger sync_search_index_authors); deleting a researcher profile removes its index row even when the account is retained (trigger sync_search_index_profile_del). visible_search_index applies the same active-account requirement as can_view_output, so an unknown, NULL or inactive actor sees nothing.';

COMMENT ON COLUMN "search_index"."entity_type" IS 'Which tab the row belongs to: OUTPUT, RESEARCHER, GROUP, OPPORTUNITY, PROJECT, RESEARCH_RECORD. Constrained by the search_entity_type enum. Researcher, group and opportunity have no visibility column of their own - their access is derived from state (confirmed profile, active group, OPEN opportunity). A project row is visible to the people who reach the project: its lead, its members and the members of the group that owns it. A record carries its own visibility column, so a RESEARCH_RECORD row is indexed with the audience of the record itself.';

COMMENT ON COLUMN "search_index"."entity_id" IS 'Primary key of the source row, together with entity_type. Polymorphic, so it carries no foreign key; guard_search_index_entity verifies it and sync_search_index_delete cleans it up.';

COMMENT ON COLUMN "search_index"."access_group_id" IS 'The group whose banner the row carries. Display information only: it grants no authority over the work. An opportunity is a public posting, so its index row is always FPTU_COMMUNITY and this column stays NULL for it.';

COMMENT ON COLUMN "search_index"."authors_text" IS 'Author names joined for searching. Primary source is output_authors.author_name_string ordered by author_order; authors_snapshot is the fallback because it is free-form JSON with no guaranteed schema.';

COMMENT ON COLUMN "search_index"."doc" IS 'Stored tsvector of title + abstract + author names, built with to_tsvector(''simple'', ...). Query with websearch_to_tsquery and rank with ts_rank. Never use a user-supplied string directly in to_tsquery.';

COMMENT ON TABLE "research_updates" IS 'Small durable feed of meaningful sharing actions. The worker records committed personal releases, accepted group revisions, opportunity opens and seminar publications through the transactional outbox. Project events are future-module writes. Typed target shape constrained in SQL.';

COMMENT ON TABLE "digest_deliveries" IS 'One weekly delivery per recipient/window. Only create if eligible items exist. BullMQ coordinates jobs. The ledger records up to five attempts, leases and delivery results. SENT and CANCELLED are terminal. The Gmail SMTP demo retries unknown outcomes within the attempt cap and may send duplicates. Transactional application responses are independent.';

COMMENT ON TABLE "digest_items" IS 'SQL derives subject type/ID from event_id. A work matched by multiple follows/group events remains one item. Worker chooses latest relevant event, merges reasons, and renders authorized released content; snapshot records content selected for delivery. Recheck/prune before send. Event FK traces the selected event; no draft payloads.';

ALTER TABLE "background_jobs" ADD FOREIGN KEY ("owner_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE NO ACTION DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "outbox" ADD FOREIGN KEY ("job_id") REFERENCES "background_jobs" ("id") ON DELETE CASCADE ON UPDATE NO ACTION DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "user_role_assignments" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "user_role_assignments" ADD FOREIGN KEY ("granted_by") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "user_role_assignments" ADD FOREIGN KEY ("revoked_by") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "researcher_profiles" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "researcher_profile_majors" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "researcher_profile_majors" ADD FOREIGN KEY ("subfield_id") REFERENCES "research_subfields" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "researcher_author_names" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "researcher_affiliations" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "researcher_affiliations" ADD FOREIGN KEY ("institution_ref_id") REFERENCES "institutions" ("id") ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "researcher_affiliations" ADD FOREIGN KEY ("department_id") REFERENCES "departments" ("id") ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "researcher_affiliations" ADD FOREIGN KEY ("position_id") REFERENCES "positions" ("id") ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "institution_aliases" ADD FOREIGN KEY ("institution_id") REFERENCES "institutions" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "institution_search" ADD FOREIGN KEY ("institution_id") REFERENCES "institutions" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "departments" ADD FOREIGN KEY ("institution_id") REFERENCES "institutions" ("id") ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "researcher_openalex_snapshots" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "local_credentials" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "oidc_identities" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "user_sessions" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "user_sessions" ADD FOREIGN KEY ("identity_id", "user_id") REFERENCES "oidc_identities" ("id", "user_id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_subfields" ADD FOREIGN KEY ("field_id") REFERENCES "research_fields" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_topics" ADD FOREIGN KEY ("subfield_id") REFERENCES "research_subfields" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_topics" ADD FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "topic_embeddings" ADD FOREIGN KEY ("topic_id") REFERENCES "research_topics" ("id") ON DELETE CASCADE ON UPDATE NO ACTION DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "topic_embeddings" ADD FOREIGN KEY ("index_version") REFERENCES "topic_embedding_indexes" ("version") ON DELETE CASCADE ON UPDATE NO ACTION DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "topic_suggestion_requests" ADD FOREIGN KEY ("job_id") REFERENCES "background_jobs" ("id") ON DELETE CASCADE ON UPDATE NO ACTION DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_interests" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_interests" ADD FOREIGN KEY ("topic_id") REFERENCES "research_topics" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "group_members" ADD FOREIGN KEY ("group_id") REFERENCES "research_groups" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "group_members" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "group_directions" ADD FOREIGN KEY ("group_id") REFERENCES "research_groups" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "group_directions" ADD FOREIGN KEY ("topic_id") REFERENCES "research_topics" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_outputs" ADD FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;
ALTER TABLE "research_outputs" ADD FOREIGN KEY ("owner_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_outputs" ADD FOREIGN KEY ("access_group_id") REFERENCES "research_groups" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_outputs" ADD FOREIGN KEY ("scope_group_id") REFERENCES "research_groups" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_outputs" ADD FOREIGN KEY ("scope_project_id") REFERENCES "research_projects" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "resource_handovers" ADD FOREIGN KEY ("output_id") REFERENCES "research_outputs" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "resource_handovers" ADD FOREIGN KEY ("group_id") REFERENCES "research_groups" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "resource_handovers" ADD FOREIGN KEY ("previous_user_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "resource_handovers" ADD FOREIGN KEY ("new_user_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "resource_handovers" ADD FOREIGN KEY ("performed_by") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_outputs" ADD FOREIGN KEY ("id", "current_release_id") REFERENCES "output_revisions" ("output_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "output_revisions" ADD FOREIGN KEY ("output_id") REFERENCES "research_outputs" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "output_revisions" ADD FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "output_revisions" ADD FOREIGN KEY ("released_by") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "output_external_ids" ADD FOREIGN KEY ("output_id") REFERENCES "research_outputs" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "output_authors" ADD FOREIGN KEY ("output_id") REFERENCES "research_outputs" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "output_authors" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "publication_claims" ADD FOREIGN KEY ("output_id") REFERENCES "research_outputs" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "publication_claims" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "publication_claims" ADD FOREIGN KEY ("author_id", "output_id") REFERENCES "output_authors" ("id", "output_id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "output_topics" ADD FOREIGN KEY ("output_id", "revision_id") REFERENCES "output_revisions" ("output_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "output_topics" ADD FOREIGN KEY ("topic_id") REFERENCES "research_topics" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "output_topics" ADD FOREIGN KEY ("added_by") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "output_files" ADD FOREIGN KEY ("output_id") REFERENCES "research_outputs" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "output_files" ADD FOREIGN KEY ("uploaded_by") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "output_files" ADD FOREIGN KEY ("access_group_id") REFERENCES "research_groups" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "article_full_text_extractions" ADD FOREIGN KEY ("file_id") REFERENCES "output_files" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "article_full_text_extractions" ADD FOREIGN KEY ("job_id") REFERENCES "background_jobs" ("id") ON DELETE CASCADE ON UPDATE NO ACTION DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "article_full_text_chunks" ADD FOREIGN KEY ("extraction_id") REFERENCES "article_full_text_extractions" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "article_creation_uploads" ADD FOREIGN KEY ("owner_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "article_creation_uploads" ADD FOREIGN KEY ("consumed_file_id") REFERENCES "output_files" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "output_revision_files" ADD FOREIGN KEY ("output_id", "revision_id") REFERENCES "output_revisions" ("output_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "output_revision_files" ADD FOREIGN KEY ("output_id", "file_id") REFERENCES "output_files" ("output_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "group_output_links" ADD FOREIGN KEY ("output_id") REFERENCES "research_outputs" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "group_output_links" ADD FOREIGN KEY ("group_id") REFERENCES "research_groups" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "group_output_links" ADD FOREIGN KEY ("output_id", "requested_revision_id") REFERENCES "output_revisions" ("output_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "group_output_links" ADD FOREIGN KEY ("output_id", "accepted_revision_id") REFERENCES "output_revisions" ("output_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "group_output_links" ADD FOREIGN KEY ("requested_by") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "group_output_links" ADD FOREIGN KEY ("decided_by") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "group_output_links" ADD FOREIGN KEY ("accepted_by") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "group_output_links" ADD FOREIGN KEY ("removed_by") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

-- The links of a work are part of the work's history: deleting an
-- artifact removes the relations that mention it, because a link to a
-- deleted artifact describes nothing.
ALTER TABLE "output_links" ADD FOREIGN KEY ("source_output_id") REFERENCES "research_outputs" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "output_links" ADD FOREIGN KEY ("target_output_id") REFERENCES "research_outputs" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

-- The author of a link may be gone; the link itself stays.
ALTER TABLE "output_links" ADD FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;

-- The records a work reports. A work may outlive its record, so
-- deleting the record does not delete the work: the link is dropped
-- instead, and the work stays readable.
ALTER TABLE "record_output_links" ADD FOREIGN KEY ("output_id") REFERENCES "research_outputs" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "record_output_links" ADD FOREIGN KEY ("record_id") REFERENCES "research_records" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

-- The author of a link may be gone; the link itself stays.
ALTER TABLE "record_output_links" ADD FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;

-- The validations of a record. A record may not outlive its validations:
-- deleting the record drops them, because a validation of a record that
-- no longer exists is a claim about nothing.
ALTER TABLE "record_validations" ADD FOREIGN KEY ("record_id") REFERENCES "research_records" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

-- The validator may be gone; the validation itself stays. A record that
-- was checked by somebody who has since left FPTU is still a record that
-- was checked.
ALTER TABLE "record_validations" ADD FOREIGN KEY ("validator_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "achievement_posts" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "achievement_posts" ADD FOREIGN KEY ("group_id") REFERENCES "research_groups" ("id") ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "achievement_posts" ADD FOREIGN KEY ("project_id") REFERENCES "research_projects" ("id") ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "achievement_posts" ADD FOREIGN KEY ("output_id") REFERENCES "research_outputs" ("id") ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_opportunities" ADD FOREIGN KEY ("group_id") REFERENCES "research_groups" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_opportunities" ADD FOREIGN KEY ("project_id") REFERENCES "research_projects" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_opportunities" ADD FOREIGN KEY ("creator_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "opportunity_applications" ADD FOREIGN KEY ("opportunity_id") REFERENCES "research_opportunities" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "opportunity_applications" ADD FOREIGN KEY ("applicant_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "opportunity_applications" ADD FOREIGN KEY ("responded_by") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_projects" ADD FOREIGN KEY ("group_id") REFERENCES "research_groups" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_projects" ADD FOREIGN KEY ("direction_id", "group_id") REFERENCES "group_directions" ("id", "group_id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "project_members" ADD FOREIGN KEY ("project_id") REFERENCES "research_projects" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "project_members" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "project_milestones" ADD FOREIGN KEY ("project_id") REFERENCES "research_projects" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

-- A milestone outlives its owner. Deleting the user leaves the milestone on
-- the board, unowned, rather than deleting the milestone with it.
ALTER TABLE "project_milestones" ADD FOREIGN KEY ("owner_id") REFERENCES "users" ("id") ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "mentoring_records" ADD FOREIGN KEY ("mentor_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "mentoring_records" ADD FOREIGN KEY ("student_user_id") REFERENCES "users" ("id") ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "mentoring_records" ADD FOREIGN KEY ("project_id") REFERENCES "research_projects" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "interest_circles" ADD FOREIGN KEY ("primary_topic_id") REFERENCES "research_topics" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "interest_circles" ADD FOREIGN KEY ("initiator_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "interest_circles" ADD FOREIGN KEY ("upgraded_to_group_id") REFERENCES "research_groups" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "interest_circle_members" ADD FOREIGN KEY ("circle_id") REFERENCES "interest_circles" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "interest_circle_members" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_records" ADD FOREIGN KEY ("project_id") REFERENCES "research_projects" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_records" ADD FOREIGN KEY ("milestone_id", "project_id") REFERENCES "project_milestones" ("id", "project_id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_records" ADD FOREIGN KEY ("owner_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_records" ADD FOREIGN KEY ("group_id") REFERENCES "research_groups" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_records" ADD FOREIGN KEY ("topic_id") REFERENCES "research_topics" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "record_lineage" ADD FOREIGN KEY ("successor_record_id") REFERENCES "research_records" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "record_lineage" ADD FOREIGN KEY ("predecessor_record_id") REFERENCES "research_records" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

-- The attachments of a record. A record outlives nothing here: the file
-- belongs to the record, so deleting the record takes its evidence with it.
ALTER TABLE "record_files" ADD FOREIGN KEY ("record_id") REFERENCES "research_records" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "record_files" ADD FOREIGN KEY ("uploaded_by") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "record_files" ADD FOREIGN KEY ("access_group_id") REFERENCES "research_groups" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

-- The temporary upload session a record's file was prepared in.
ALTER TABLE "record_creation_uploads" ADD FOREIGN KEY ("owner_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

-- The durable file the verified session became.
ALTER TABLE "record_creation_uploads" ADD FOREIGN KEY ("consumed_file_id") REFERENCES "record_files" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "knowledge_graph_edges" ADD FOREIGN KEY ("confirmed_by_user_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "user_follows" ADD FOREIGN KEY ("follower_id") REFERENCES "users" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_seminars" ADD FOREIGN KEY ("group_id") REFERENCES "research_groups" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_seminars" ADD FOREIGN KEY ("organizer_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "digest_preferences" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_updates" ADD FOREIGN KEY ("actor_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_updates" ADD FOREIGN KEY ("output_id") REFERENCES "research_outputs" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_updates" ADD FOREIGN KEY ("output_id", "revision_id") REFERENCES "output_revisions" ("output_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_updates" ADD FOREIGN KEY ("group_id") REFERENCES "research_groups" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_updates" ADD FOREIGN KEY ("opportunity_id") REFERENCES "research_opportunities" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_updates" ADD FOREIGN KEY ("seminar_id") REFERENCES "research_seminars" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "research_updates" ADD FOREIGN KEY ("project_id") REFERENCES "research_projects" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "pending_research_updates" ADD FOREIGN KEY ("job_id") REFERENCES "background_jobs" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "pending_research_updates" ADD FOREIGN KEY ("actor_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "pending_research_updates" ADD FOREIGN KEY ("output_id") REFERENCES "research_outputs" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "pending_research_updates" ADD FOREIGN KEY ("output_id", "revision_id") REFERENCES "output_revisions" ("output_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "pending_research_updates" ADD FOREIGN KEY ("group_id") REFERENCES "research_groups" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "pending_research_updates" ADD FOREIGN KEY ("opportunity_id") REFERENCES "research_opportunities" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "pending_research_updates" ADD FOREIGN KEY ("seminar_id") REFERENCES "research_seminars" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "digest_deliveries" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "digest_items" ADD FOREIGN KEY ("delivery_id") REFERENCES "digest_deliveries" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "digest_items" ADD FOREIGN KEY ("event_id") REFERENCES "research_updates" ("id") ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "search_index" ADD FOREIGN KEY ("revision_id") REFERENCES "output_revisions" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "search_index" ADD FOREIGN KEY ("owner_id") REFERENCES "users" ("id") ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;

-- PostgreSQL supplement: partial index, view, function and trigger definitions.
-- Part of this file; not standalone.
-- Predicates take a TRUSTED backend actor. They are not RLS or SQL authentication.
-- Infrastructure lifetime references are immediate, matching the additive
-- durable-job migration rather than the diagram exporter's default deferral.
ALTER TABLE background_jobs ALTER CONSTRAINT background_jobs_owner_id_fkey NOT DEFERRABLE;
ALTER TABLE outbox ALTER CONSTRAINT outbox_job_id_fkey NOT DEFERRABLE;
CREATE INDEX idx_outbox_ready ON outbox(available_at) WHERE dispatched_at IS NULL;
CREATE UNIQUE INDEX uq_unrevoked_user_role ON user_role_assignments(user_id, role) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX uq_local_topic_name ON research_topics(subfield_id, lower(name)) WHERE source = 'LOCAL';
CREATE UNIQUE INDEX uq_output_editable_draft ON output_revisions(output_id) WHERE released_at IS NULL;
-- At most one linked article per source work. The index is partial, so the
-- other link types are unaffected: there the same source may point at many
-- targets. LINKED_ARTICLE is the one relation the creation flow needs - the
-- source work (a dataset, a software, a report) is the artifact behind, or
-- accompanies, the target article.
CREATE UNIQUE INDEX uq_output_link_one_linked_article ON output_links(source_output_id) WHERE link_type = 'LINKED_ARTICLE';
CREATE INDEX idx_article_creation_uploads_cleanup ON article_creation_uploads(expires_at, id)
 WHERE consumed_at IS NULL AND storage_deleted_at IS NULL;
CREATE INDEX idx_record_creation_uploads_cleanup ON record_creation_uploads(expires_at, id)
 WHERE consumed_at IS NULL AND storage_deleted_at IS NULL;
CREATE UNIQUE INDEX uq_application_not_withdrawn ON opportunity_applications(opportunity_id, applicant_id) WHERE status <> 'WITHDRAWN';
CREATE INDEX idx_topic_search ON research_topics USING gin(name gin_trgm_ops);
CREATE INDEX idx_revision_title_search ON output_revisions USING gin(title gin_trgm_ops) WHERE released_at IS NOT NULL;
CREATE INDEX idx_digest_ready ON digest_deliveries(next_attempt_at) WHERE status IN ('PENDING','FAILED');
CREATE INDEX idx_digest_lease ON digest_deliveries(locked_until) WHERE status = 'PROCESSING';
CREATE INDEX idx_application_due ON opportunity_applications(response_due_at) WHERE status = 'PENDING';
CREATE INDEX idx_group_display ON group_output_links(group_id, accepted_revision_id) WHERE accepted_revision_id IS NOT NULL;
CREATE INDEX idx_unrevoked_sessions_user ON user_sessions(user_id) WHERE revoked_at IS NULL;
CREATE INDEX idx_handover_output_history ON resource_handovers(output_id, performed_at) WHERE output_id IS NOT NULL;
CREATE INDEX idx_handover_group_history ON resource_handovers(group_id, performed_at) WHERE group_id IS NOT NULL;
CREATE INDEX idx_revision_fts ON output_revisions USING gin(to_tsvector('simple', coalesce(title,'') || ' ' || coalesce(abstract,''))) WHERE released_at IS NOT NULL;
CREATE UNIQUE INDEX uq_full_text_searchable ON article_full_text_extractions(file_id) WHERE status IN ('INDEXED','PARTIAL');
CREATE INDEX idx_full_text_chunk_tsv ON article_full_text_chunks USING gin(content_tsv);
CREATE INDEX idx_full_text_search_doc ON article_full_text_extractions USING gin(search_doc);
CREATE INDEX idx_output_audience_lookup ON research_outputs(audience, sharing_status) WHERE sharing_status = 'SHARED';
CREATE INDEX idx_output_scope_lookup ON research_outputs(scope_type, scope_group_id, scope_project_id);
CREATE INDEX idx_search_index_doc ON search_index USING gin(doc);
CREATE INDEX idx_search_index_title_trgm ON search_index USING gin(title gin_trgm_ops);
CREATE INDEX idx_search_index_scope ON search_index(audience, scope_type, scope_group_id, scope_project_id);
CREATE INDEX idx_search_index_type ON search_index(entity_type);

-- The institution search.
--
-- The dropdown of a work history searches every institution on the
-- platform, so the index is the whole feature: without it the search is a
-- sequential scan over 148 thousand rows.
--
-- The trigram index is over the flat search column rather than over the
-- name, because the name and the aliases are searched together and the
-- aliases are what make "ĐH FPT" find "FPT University". A trigram index
-- cannot be built over an array, which is why the aliases are a table and
-- the folded text is a column.
CREATE INDEX idx_institution_search ON institution_search USING gin(search_text gin_trgm_ops);

-- The alias lookup, for the reverse read: the aliases of one institution.
CREATE INDEX idx_institution_aliases_institution ON institution_aliases(institution_id);

-- The institutions of a country, for the country filter of the dropdown.
CREATE INDEX idx_institutions_country ON institutions(country_code) WHERE is_active;

-- The trigram index over the names themselves, for the reads that do not
-- go through the flat search column.
CREATE INDEX idx_institutions_name_trgm ON institutions USING gin(name gin_trgm_ops);

CREATE VIEW effective_user_access AS
SELECT u.id AS user_id, u.user_type, u.is_active,
  (u.is_active AND (u.user_type = 'FACULTY' OR EXISTS (
    SELECT 1 FROM user_role_assignments a WHERE a.user_id=u.id AND a.role='RESEARCHER' AND a.revoked_at IS NULL AND a.granted_at<=CURRENT_TIMESTAMP
  ))) AS is_researcher,
  (u.is_active AND EXISTS (
    SELECT 1 FROM user_role_assignments a WHERE a.user_id=u.id AND a.role='ADMIN' AND a.revoked_at IS NULL AND a.granted_at<=CURRENT_TIMESTAMP
  )) AS is_admin
FROM users u;
CREATE FUNCTION is_researcher(actor uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS (SELECT 1 FROM effective_user_access WHERE user_id=actor AND is_researcher);
$$;
CREATE FUNCTION is_admin(actor uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS (SELECT 1 FROM effective_user_access WHERE user_id=actor AND is_admin);
$$;
-- Management transaction contract: call BEFORE removing ADMIN, deactivating or
-- deleting an account. All admin-affecting management transactions use this
-- mutex, including activation/grants; backend still authenticates the operator.
-- Use READ COMMITTED; at stronger isolation retry conflicts and re-evaluate.
CREATE FUNCTION assert_admin_removal_allowed(target_user uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(1920233327, 1);
 IF is_admin(target_user) AND NOT EXISTS (
   SELECT 1 FROM effective_user_access WHERE is_admin AND user_id<>target_user
 ) THEN
   RAISE EXCEPTION 'Cannot remove the last active admin; appoint another active admin first' USING ERRCODE='23514';
 END IF;
END $$;
CREATE VIEW active_user_sessions AS
 SELECT s.* FROM user_sessions s JOIN users u ON u.id=s.user_id
 WHERE u.is_active AND s.revoked_at IS NULL AND s.expires_at > CURRENT_TIMESTAMP AND s.idle_expires_at > CURRENT_TIMESTAMP;
CREATE FUNCTION is_group_member(actor uuid, target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS (SELECT 1 FROM research_groups g JOIN users u ON u.id=actor AND u.is_active
 WHERE g.id=target AND g.is_active AND g.archived_at IS NULL
 AND EXISTS (SELECT 1 FROM group_members m
   WHERE m.group_id=g.id AND m.user_id=actor AND m.archived_at IS NULL));
$$;
-- Leadership lives in group_members: a leader is a membership row whose role
-- says GROUP_LEADER. Delegation requires an active membership. Keep lifecycle
-- checks separate so managers can restore groups.
CREATE FUNCTION has_group_management_authority(actor uuid, target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT is_researcher(actor) AND EXISTS (
   SELECT 1 FROM research_groups g WHERE g.id=target
     AND EXISTS (
       SELECT 1 FROM group_members m WHERE m.group_id=g.id AND m.user_id=actor
         AND m.role='GROUP_LEADER' AND m.archived_at IS NULL));
$$;
CREATE FUNCTION can_manage_group(actor uuid, target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT has_group_management_authority(actor, target) AND EXISTS (
   SELECT 1 FROM research_groups g WHERE g.id=target AND g.is_active AND g.archived_at IS NULL);
$$;
CREATE FUNCTION can_manage_output(actor uuid, target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT is_researcher(actor) AND EXISTS (SELECT 1 FROM research_outputs WHERE id=target AND owner_id=actor);
$$;
-- Who may read a record.
--
-- The audience of a record decides its reach, and the reach is the same
-- one the API applies: the owner alone for a private record, the members
-- of the record's group and project for a group record, and every active
-- researcher for a community record.
--
-- A validation is performed ON a record, so the validator has to be
-- able to read it — a validation of a record nobody can read is a claim
-- about nothing that anybody could check.
CREATE FUNCTION can_read_record(actor uuid, target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS (
   SELECT 1 FROM research_records r
   WHERE r.id = target
     AND (
       r.owner_id = actor
       OR (
         r.visibility = 'FPTU_COMMUNITY'
         AND is_researcher(actor)
       )
       OR (
         r.visibility = 'RESEARCH_GROUP'
         AND (
           (r.group_id IS NOT NULL AND is_group_member(actor, r.group_id))
           OR (r.project_id IS NOT NULL AND EXISTS (
             SELECT 1 FROM project_members pm
             WHERE pm.project_id = r.project_id AND pm.user_id = actor))
         )
       )
     ));
$$;
-- Who may perform a validation of a given kind on a given record.
--
-- Validation is an ACT somebody performs, so the question is not "is this
-- your record" but "do you hold the authority this kind of check asks
-- for". The two are separate: a supervisor who owns their own record may
-- validate it, because they hold the authority; a peer may not validate
-- a record they cannot read, because then they are not checking
-- anything.
--
-- The kind decides the authority:
--
--   SUPERVISOR       an authority claim - the group's lead, the project's
--                    lead, or an admin
--   the other four   an expertise claim - any researcher who may read the
--                    record
--
-- The owner is NOT excluded. Self-validation is allowed where the owner
-- independently holds the authority, and the row records who validated,
-- so a reader can see the check was self-attested. What is refused is a
-- validation by somebody with no standing to make it.
CREATE FUNCTION can_validate_record(actor uuid, target uuid, kind validation_type) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT is_researcher(actor) AND EXISTS (
   SELECT 1 FROM research_records r
   WHERE r.id = target
     AND can_read_record(actor, r.id)
     AND (
       kind IN ('PEER_REVIEW','REPLICATION','DATA_CHECK','METHOD_REVIEW')
       OR (
         kind = 'SUPERVISOR' AND (
           is_admin(actor)
           OR (r.group_id IS NOT NULL AND has_group_management_authority(actor, r.group_id))
           OR (r.project_id IS NOT NULL AND EXISTS (
             SELECT 1 FROM project_members pm
             WHERE pm.project_id = r.project_id AND pm.user_id = actor
               AND pm.membership_role = 'PROJECT_LEADER'))
         )
       )
     ));
$$;
-- The container of a work, resolved once and used by every policy below.
--
-- A group scope points at the group. A project scope points at the project,
-- and at its parent group when it has one: a project post is readable by
-- the whole group, so the group's leads manage it too.
CREATE FUNCTION output_scope_group(target uuid) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT CASE o.scope_type
    WHEN 'GROUP' THEN o.scope_group_id
    WHEN 'PROJECT' THEN o.scope_group_id
    ELSE NULL END
  FROM research_outputs o WHERE o.id=target;
$$;
-- The audience of a work: who may read it, besides the FPTU community.
--
-- A group post is readable by the members of that group. A project post is
-- readable by the members of the project's parent group, or by the project
-- members when the project stands alone. A project leader always reads it
-- too: they own the project, and a leader who cannot read what their own
-- project produced is not a leader.
CREATE FUNCTION output_scope_audience(actor uuid, target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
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
-- The container managers of a work: whoever may change its audience.
--
-- A personal post is managed by its owner. A group post is managed by the
-- group's leads. A project post is managed by the project's leaders and by
-- the parent group's leads.
--
-- The affiliation plays no part here. A group lead has no say over a work
-- that merely carries their banner.
CREATE FUNCTION can_manage_output_content(actor uuid, target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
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
-- The default audience of a group: the audience its new posts inherit.
--
-- A post snapshots the default when it is created, so changing the default
-- affects new posts only. A post that already exists keeps the audience it
-- was created with, and no post ever changes audience behind the back of
-- the people who can read it.
CREATE FUNCTION group_default_audience(target_group uuid) RETURNS output_audience LANGUAGE sql STABLE AS $$
  SELECT coalesce((SELECT g.visibility FROM research_groups g WHERE g.id=target_group), 'CONTAINER'::output_audience);
$$;
-- Who may change the visibility of a work. The authority follows the scope.
CREATE FUNCTION can_change_output_visibility(actor uuid, target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT can_manage_output_content(actor, target);
$$;
-- Small helpers kept separate so the rules below read as one condition.
CREATE FUNCTION output_is_personal(target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM research_outputs o WHERE o.id=target AND o.scope_type='PERSONAL');
$$;
CREATE FUNCTION output_owner_is_actor(actor uuid, target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM research_outputs o WHERE o.id=target AND o.owner_id=actor);
$$;
-- The audiences a work may take, given its scope.
--
-- A personal post has two choices: PRIVATE (the owner-only draft) and
-- FPTU_COMMUNITY (the whole community). A container post has two as well:
-- CONTAINER (the narrow audience of the group or the project) and
-- FPTU_COMMUNITY. There is never a third layer.
CREATE FUNCTION allowed_output_audiences(target uuid) RETURNS output_audience[] LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN output_is_personal(target)
    THEN ARRAY['PRIVATE'::output_audience, 'FPTU_COMMUNITY'::output_audience]
    ELSE ARRAY['CONTAINER'::output_audience, 'FPTU_COMMUNITY'::output_audience] END;
$$;
-- Whether an actor may set a work to an audience.
--
-- The container leads set the audience of a post: they decide whether it
-- reaches the community or stays with the container. The poster never does,
-- not even for their own post inside a group - the group owns that post.
--
-- A personal post is the exception: its author is the owner of the post, so
-- the author sets its audience, freely.
CREATE FUNCTION can_set_output_audience(actor uuid, target uuid, wanted output_audience) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT is_researcher(actor) AND wanted = ANY (allowed_output_audiences(target))
    AND (
      CASE WHEN output_is_personal(target)
        THEN output_owner_is_actor(actor, target)
        ELSE can_manage_output_content(actor, target)
      END
    );
$$;
CREATE FUNCTION can_view_output(actor uuid, target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS (SELECT 1 FROM research_outputs o JOIN users u ON u.id=actor AND u.is_active
 WHERE o.id=target AND (o.owner_id=actor OR (o.sharing_status='SHARED' AND
 (o.audience='FPTU_COMMUNITY' OR (o.audience='CONTAINER' AND output_scope_audience(actor, o.id))))));
$$;
-- A candidate is a work pulled from OpenAlex that nobody owns yet. It has no
-- owner, so can_view_output cannot reach it: that predicate only opens for the
-- owner or for a shared work. The review flow needs its own rule, and the
-- rule is deliberately narrow.
--
-- A candidate is visible to a researcher when that researcher has a claim row
-- for it - the row is what suggested the work to them in the first place - or
-- when they pulled it themselves. Nothing else opens a candidate: it is not
-- shared, so it never reaches Discovery or Search.
--
-- A rejected candidate stays visible here on purpose. The rejection hides the
-- work from the suggestion list, not from the rejection list, so the
-- researcher can still find it and accept it later.
CREATE FUNCTION can_view_candidate(actor uuid, target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT is_researcher(actor) AND EXISTS (SELECT 1 FROM research_outputs o
 WHERE o.id=target AND o.import_state='CANDIDATE' AND (o.created_by=actor
 OR EXISTS (SELECT 1 FROM publication_claims c WHERE c.output_id=o.id AND c.user_id=actor)));
$$;
-- The review queue: every candidate the researcher may look at.
--
-- The function reads the candidates and joins the claim of this one actor
-- in. The claim is joined on the actor, so a candidate claimed by several
-- researchers is one row here, and a candidate the actor pulled themselves
-- has no claim of their own and arrives with an empty claim.
CREATE FUNCTION visible_candidate_reviews(actor uuid)
RETURNS TABLE(output_id uuid,doi varchar(255),created_by uuid,created_at timestamptz,
  claim_id uuid,user_id uuid,claim_status claim_status,match_source varchar(50),reviewed_at timestamptz)
LANGUAGE sql STABLE AS $$
 SELECT o.id,o.doi,o.created_by,o.created_at,
        c.id,c.user_id,c.status,c.match_source,c.reviewed_at
 FROM research_outputs o
 LEFT JOIN publication_claims c ON c.output_id=o.id AND c.user_id=actor
 WHERE o.import_state='CANDIDATE' AND can_view_candidate(actor,o.id);
$$;
-- The suggestion queue: the candidates that are still waiting for a decision.
-- A rejected claim removes the work from this list for that researcher only.
CREATE FUNCTION visible_candidate_suggestions(actor uuid)
RETURNS TABLE(output_id uuid,doi varchar(255),created_by uuid,created_at timestamptz,
  claim_id uuid,user_id uuid,claim_status claim_status,match_source varchar(50),reviewed_at timestamptz)
LANGUAGE sql STABLE AS $$
 SELECT o.id,o.doi,o.created_by,o.created_at,
        c.id,c.user_id,c.status,c.match_source,c.reviewed_at
 FROM research_outputs o
 LEFT JOIN publication_claims c ON c.output_id=o.id AND c.user_id=actor
 WHERE o.import_state='CANDIDATE' AND can_view_candidate(actor,o.id)
 AND c.status IS DISTINCT FROM 'REJECTED';
$$;
-- The rejection list: the candidates this researcher rejected, kept so the
-- work can be accepted later. The row is never deleted, so the decision stays
-- reversible.
CREATE FUNCTION visible_rejected_candidates(actor uuid)
RETURNS TABLE(output_id uuid,doi varchar(255),created_by uuid,created_at timestamptz,
  claim_id uuid,user_id uuid,claim_status claim_status,match_source varchar(50),reviewed_at timestamptz)
LANGUAGE sql STABLE AS $$
 SELECT o.id,o.doi,o.created_by,o.created_at,
        c.id,c.user_id,c.status,c.match_source,c.reviewed_at
 FROM research_outputs o
 JOIN publication_claims c ON c.output_id=o.id AND c.user_id=actor
 WHERE o.import_state='CANDIDATE' AND c.status='REJECTED'
 AND can_view_candidate(actor,o.id);
$$;
CREATE FUNCTION can_manage_opportunity(actor uuid, target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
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

CREATE FUNCTION touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at=clock_timestamp(); RETURN NEW; END $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['users','local_credentials','researcher_profiles','research_fields','research_subfields','research_topics',
 'research_groups','research_outputs','output_revisions','research_opportunities','project_milestones','research_records','digest_preferences',
 'institutions','departments','positions','institution_search'] LOOP
 EXECUTE format('CREATE TRIGGER touch_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION touch_updated_at()',t);
 END LOOP;
END $$;

-- The milestone stage guard.
--
-- The stage of a milestone is a pipeline of meaning: a milestone cannot be
-- PUBLISHED without having gone through FINDING, and it cannot go back to
-- IDEA once it has been APPROVED. The enum order is the order of the
-- pipeline, so the guard is a comparison of the two ordinals: a stage may
-- only advance by one step.
--
-- The refusal answers `23514` with a message that starts with
-- `project_milestone_stage_invalid`, which is the code the API maps the
-- failure onto. The message is machine-readable on purpose: the trigger
-- cannot name a constraint, so the message is the only handle the API has.
--
-- The status of the milestone is not consulted. `milestone_status` is the
-- health of the milestone and lives on its own axis; a milestone that goes
-- ON_TRACK -> DELAYED has not advanced and is not refused here.
CREATE FUNCTION guard_milestone_stage() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE old_rank integer; new_rank integer;
BEGIN
 IF NEW.stage IS NOT DISTINCT FROM OLD.stage THEN RETURN NEW; END IF;
 -- The ordinal of the stage in the enum is the position in the pipeline.
 -- `enum_range` yields the values in that order, so the position in the
 -- array is the rank.
 old_rank := array_position(enum_range(NULL::milestone_stage), OLD.stage);
 new_rank := array_position(enum_range(NULL::milestone_stage), NEW.stage);
 IF new_rank < old_rank OR new_rank > old_rank + 1 THEN
   RAISE EXCEPTION 'project_milestone_stage_invalid: a milestone stage advances one step at a time and never moves backwards' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_milestone_stage BEFORE UPDATE OF stage ON project_milestones
  FOR EACH ROW EXECUTE FUNCTION guard_milestone_stage();

-- Auth additions: caller authorization/password verification remain backend duties.
CREATE FUNCTION normalize_user_email() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 NEW.email=lower(btrim(NEW.email));
 IF NEW.email='' THEN RAISE EXCEPTION 'Login email must not be empty' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER normalize_user_email BEFORE INSERT OR UPDATE OF email ON users FOR EACH ROW EXECUTE FUNCTION normalize_user_email();

-- Auth/account mutations use READ COMMITTED. Backend locks users before
-- credentials and verifies authentication before inserting a session.
-- This final guard also serializes LOCAL/OIDC inserts with deactivation.
CREATE FUNCTION guard_session_active_user() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE account_active boolean;
BEGIN
 SELECT is_active INTO account_active FROM users WHERE id=NEW.user_id FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Session user does not exist' USING ERRCODE='23503'; END IF;
 IF NOT account_active THEN RAISE EXCEPTION 'Cannot create a session for an inactive user' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_session_active_user BEFORE INSERT ON user_sessions
 FOR EACH ROW EXECUTE FUNCTION guard_session_active_user();

CREATE FUNCTION revoke_sessions_after_deactivation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE user_sessions SET revoked_at=clock_timestamp(),revocation_reason='ACCOUNT_DEACTIVATED'
 WHERE user_id=NEW.id AND revoked_at IS NULL;
 RETURN NEW;
END $$;
CREATE TRIGGER revoke_deactivated_sessions AFTER UPDATE OF is_active ON users
 FOR EACH ROW WHEN (OLD.is_active AND NOT NEW.is_active)
 EXECUTE FUNCTION revoke_sessions_after_deactivation();

-- Decode the path bytes only for a resolver URL. Bare DOI names can contain a
-- literal percent sign. Keep this in sync with normalizeDoi in the API.
CREATE FUNCTION doi_name_from_resolver_path(resolver_path text) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT AS $$
DECLARE
  segment text;
  decoded bytea := ''::bytea;
BEGIN
  IF resolver_path ~ '%(?![0-9a-fA-F]{2})' THEN
    RETURN NULL;
  END IF;

  FOR segment IN
    SELECT parts[1] FROM regexp_matches(resolver_path, '(%[0-9a-fA-F]{2}|[^%]+)', 'g') AS match(parts)
  LOOP
    IF left(segment, 1) = '%' THEN
      decoded := decoded || decode(substr(segment, 2), 'hex');
    ELSE
      decoded := decoded || convert_to(segment, 'UTF8');
    END IF;
  END LOOP;

  RETURN convert_from(decoded, 'UTF8');
EXCEPTION
  WHEN character_not_in_repertoire THEN RETURN NULL;
END $$;

CREATE FUNCTION canonical_output_doi(value text) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT AS $$
DECLARE
  name text := regexp_replace(value, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  resolver_path text := substring(name COLLATE "C" FROM '(?i)^https?://(?:dx\.)?doi\.org/([^?#]*)');
BEGIN
  IF resolver_path IS NOT NULL THEN
    name := doi_name_from_resolver_path(resolver_path);
    IF name IS NULL THEN
      RAISE EXCEPTION 'Invalid DOI URL path' USING ERRCODE = '22023';
    END IF;
  ELSE
    name := regexp_replace(name COLLATE "C", '^doi:[[:space:]]*', '', 'i');
  END IF;

  IF name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Invalid DOI control character' USING ERRCODE = '22023';
  END IF;

  RETURN nullif(lower(regexp_replace(name, '^[[:space:]]+|[[:space:]]+$', '', 'g') COLLATE "C"), '');
END $$;

CREATE FUNCTION normalize_output_doi() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.doi := canonical_output_doi(NEW.doi);
  RETURN NEW;
END $$;
CREATE TRIGGER normalize_output_doi BEFORE INSERT OR UPDATE OF doi ON research_outputs
 FOR EACH ROW EXECUTE FUNCTION normalize_output_doi();

-- A group leader is a membership row whose role says GROUP_LEADER. The
-- leader has to be an active researcher, so the check follows the role
-- rather than a column on the group.
CREATE FUNCTION guard_group_leader_eligibility() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.role='GROUP_LEADER' AND NOT is_researcher(NEW.user_id) THEN
   RAISE EXCEPTION 'Group leader must be an active researcher' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_group_leader_eligibility BEFORE INSERT OR UPDATE ON group_members
 FOR EACH ROW EXECUTE FUNCTION guard_group_leader_eligibility();

-- The same rule for a project leader: a membership row whose membership_role
-- says PROJECT_LEADER has to belong to an active researcher.
CREATE FUNCTION guard_project_leader_eligibility() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.membership_role='PROJECT_LEADER' AND NOT is_researcher(NEW.user_id) THEN
   RAISE EXCEPTION 'Project leader must be an active researcher' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_project_leader_eligibility BEFORE INSERT OR UPDATE ON project_members
 FOR EACH ROW EXECUTE FUNCTION guard_project_leader_eligibility();

-- Log insertion and holder update commit/rollback together. Row locking and
-- expected previous_user_id reject stale/concurrent handover requests.
-- BEFORE only prepares the row; cross-table effects belong to AFTER so an
-- ON CONFLICT DO NOTHING insert cannot change a holder without a history row.
CREATE FUNCTION prepare_resource_handover() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 NEW.reason=btrim(NEW.reason);
 NEW.authorization_reference=btrim(NEW.authorization_reference);
 NEW.performed_at=clock_timestamp();
 RETURN NEW;
END $$;
CREATE TRIGGER prepare_resource_handover BEFORE INSERT ON resource_handovers
 FOR EACH ROW EXECUTE FUNCTION prepare_resource_handover();
CREATE FUNCTION apply_resource_handover() RETURNS trigger LANGUAGE plpgsql AS $$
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
CREATE TRIGGER apply_resource_handover AFTER INSERT ON resource_handovers
 FOR EACH ROW EXECUTE FUNCTION apply_resource_handover();
CREATE FUNCTION reject_handover_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Handover history is immutable' USING ERRCODE='23514'; END $$;
CREATE TRIGGER immutable_handover BEFORE UPDATE OR DELETE ON resource_handovers
 FOR EACH ROW EXECUTE FUNCTION reject_handover_mutation();

CREATE FUNCTION stamp_password_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.user_id<>OLD.user_id THEN RAISE EXCEPTION 'Credentials cannot move to another user' USING ERRCODE='23514'; END IF;
 IF NEW.password_hash IS DISTINCT FROM OLD.password_hash THEN NEW.password_changed_at=clock_timestamp();
 ELSIF NEW.password_changed_at IS DISTINCT FROM OLD.password_changed_at THEN
   RAISE EXCEPTION 'Password change timestamp follows hash changes' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER stamp_password_change BEFORE UPDATE ON local_credentials FOR EACH ROW EXECUTE FUNCTION stamp_password_change();
CREATE FUNCTION revoke_sessions_after_password_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE user_sessions SET revoked_at=clock_timestamp(),revocation_reason='PASSWORD_CHANGED'
 WHERE user_id=NEW.user_id AND revoked_at IS NULL;
 RETURN NEW;
END $$;
CREATE TRIGGER revoke_password_sessions AFTER UPDATE OF password_hash ON local_credentials
 FOR EACH ROW WHEN (OLD.password_hash IS DISTINCT FROM NEW.password_hash)
 EXECUTE FUNCTION revoke_sessions_after_password_change();

CREATE FUNCTION normalize_taxonomy() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_source taxonomy_source;
BEGIN
 NEW.name=btrim(regexp_replace(NEW.name,'[[:space:]]+',' ','g'));
 IF NEW.name='' THEN RAISE EXCEPTION 'Taxonomy name must not be empty' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND (NEW.source IS DISTINCT FROM OLD.source OR NEW.external_id IS DISTINCT FROM OLD.external_id) THEN
   RAISE EXCEPTION 'Taxonomy source identity is immutable' USING ERRCODE='23514';
 END IF;
 IF TG_TABLE_NAME='research_subfields' THEN SELECT source INTO parent_source FROM research_fields WHERE id=NEW.field_id;
 ELSIF TG_TABLE_NAME='research_topics' THEN
   SELECT source INTO parent_source FROM research_subfields WHERE id=NEW.subfield_id;
   IF NEW.source='LOCAL' AND TG_OP='INSERT' THEN
     IF NOT is_researcher(NEW.created_by) THEN RAISE EXCEPTION 'LOCAL topic creator must be a researcher' USING ERRCODE='23514'; END IF;
     NEW.is_active=true;
   END IF;
 END IF;
 IF NEW.source<>'LOCAL' AND parent_source IS NOT NULL AND parent_source<>NEW.source THEN
   RAISE EXCEPTION 'Imported child must use a parent from the same source' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER normalize_taxonomy BEFORE INSERT OR UPDATE ON research_fields FOR EACH ROW EXECUTE FUNCTION normalize_taxonomy();
CREATE TRIGGER normalize_taxonomy BEFORE INSERT OR UPDATE ON research_subfields FOR EACH ROW EXECUTE FUNCTION normalize_taxonomy();
CREATE TRIGGER normalize_taxonomy BEFORE INSERT OR UPDATE ON research_topics FOR EACH ROW EXECUTE FUNCTION normalize_taxonomy();

CREATE INDEX idx_topic_embeddings_pending
  ON topic_embeddings (index_version, next_attempt_at, topic_id) WHERE pending_token IS NOT NULL;
CREATE INDEX idx_topic_suggestions_pending_deadline
  ON topic_suggestion_requests (deadline_at) WHERE status = 'pending';

CREATE FUNCTION queue_topic_embedding_refresh() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.name, NEW.description, NEW.is_active)
       IS NOT DISTINCT FROM (OLD.name, OLD.description, OLD.is_active) THEN
      RETURN NEW;
    END IF;
  END IF;

  IF NEW.is_active THEN
    INSERT INTO topic_embeddings (index_version, topic_id)
    SELECT version, NEW.id FROM topic_embedding_indexes
    ON CONFLICT (index_version, topic_id) DO UPDATE
      SET pending_token = gen_random_uuid(), vector = NULL, failed_attempts = 0,
          next_attempt_at = CURRENT_TIMESTAMP;
  ELSE
    DELETE FROM topic_embeddings WHERE topic_id = NEW.id;
  END IF;

  RETURN NEW;
END $$;

CREATE TRIGGER queue_topic_embedding_refresh
AFTER INSERT OR UPDATE OF name, description, is_active ON research_topics
FOR EACH ROW EXECUTE FUNCTION queue_topic_embedding_refresh();

CREATE FUNCTION guard_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN
   IF OLD.released_at IS NOT NULL THEN RAISE EXCEPTION 'Released revision is immutable' USING ERRCODE='23514'; END IF;
   IF TG_OP='DELETE' THEN RETURN OLD; END IF;
   IF (NEW.id,NEW.output_id,NEW.revision_no) IS DISTINCT FROM (OLD.id,OLD.output_id,OLD.revision_no) THEN
     RAISE EXCEPTION 'Revision identity is immutable' USING ERRCODE='23514';
   END IF;
 END IF;
 IF NEW.released_at IS NOT NULL AND (NOT can_manage_output(NEW.released_by,NEW.output_id) OR length(btrim(NEW.title))=0) THEN
   RAISE EXCEPTION 'Only a managing researcher can release a valid revision' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER a_guard_revision BEFORE INSERT OR UPDATE OR DELETE ON output_revisions FOR EACH ROW EXECUTE FUNCTION guard_revision();

CREATE FUNCTION guard_revision_attachment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE rid uuid; frozen timestamptz;
BEGIN
 IF TG_OP='UPDATE' AND (NEW.revision_id,NEW.output_id) IS DISTINCT FROM (OLD.revision_id,OLD.output_id) THEN
   RAISE EXCEPTION 'Attachment cannot move between revisions; delete and insert in draft' USING ERRCODE='23514';
 END IF;
 IF TG_OP='DELETE' THEN rid=OLD.revision_id; ELSE rid=NEW.revision_id; END IF;
 SELECT released_at INTO frozen FROM output_revisions WHERE id=rid FOR UPDATE;
 IF frozen IS NOT NULL THEN RAISE EXCEPTION 'Released revision attachments are immutable' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE TRIGGER guard_revision_attachment BEFORE INSERT OR UPDATE OR DELETE ON output_topics FOR EACH ROW EXECUTE FUNCTION guard_revision_attachment();
CREATE TRIGGER guard_revision_attachment BEFORE INSERT OR UPDATE OR DELETE ON output_revision_files FOR EACH ROW EXECUTE FUNCTION guard_revision_attachment();
CREATE FUNCTION guard_file_payload() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (to_jsonb(NEW)-ARRAY['visibility','access_group_id','is_available']) IS DISTINCT FROM
    (to_jsonb(OLD)-ARRAY['visibility','access_group_id','is_available']) THEN
   RAISE EXCEPTION 'Stored file payload is immutable; upload a new file row' USING ERRCODE='23514';
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER guard_file_payload BEFORE UPDATE ON output_files FOR EACH ROW EXECUTE FUNCTION guard_file_payload();
-- Removing or replacing a file must remove its extracted text in the same
-- transaction. The caller already holds the file row, so the lock order stays
-- file, then extraction. Background jobs are left to the worker.
CREATE FUNCTION invalidate_article_full_text() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM article_full_text_extractions WHERE file_id=NEW.id ORDER BY id FOR UPDATE;
 DELETE FROM article_full_text_chunks c USING article_full_text_extractions e
  WHERE c.extraction_id=e.id AND e.file_id=NEW.id;
 UPDATE article_full_text_extractions
    SET status='INVALIDATED', failure_code=NULL, partial_reason=NULL, indexed_at=NULL
  WHERE file_id=NEW.id AND status<>'INVALIDATED';
 RETURN NULL;
END $$;
CREATE TRIGGER invalidate_article_full_text AFTER UPDATE OF is_available ON output_files
  FOR EACH ROW WHEN (OLD.is_available AND NOT NEW.is_available)
  EXECUTE FUNCTION invalidate_article_full_text();
CREATE TRIGGER touch_updated_at BEFORE UPDATE ON article_full_text_extractions
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
-- The lexemes of one extraction's chunks. A document whose lexemes exceed
-- the 1 MB tsvector limit gets NULL instead of failing the publish.
CREATE FUNCTION article_full_text_search_doc(extraction uuid) RETURNS tsvector LANGUAGE plpgsql AS $$
DECLARE doc tsvector;
BEGIN
 BEGIN
  SELECT array_to_tsvector(array_agg(DISTINCT t.lexeme)) INTO doc
    FROM article_full_text_chunks c, unnest(c.content_tsv) t
   WHERE c.extraction_id = extraction;
 EXCEPTION WHEN program_limit_exceeded THEN
  RETURN NULL;
 END;
 RETURN doc;
END $$;
-- The searchable extractions with one chunk matching a query, for the phrase
-- check of Article PDF search (RES-180). A phrase needs word positions, which
-- only the chunk vectors hold. The planner reads the GIN index only for rare
-- words: it does not count the cost of detoasting every stored vector, so for
-- common words it picks a sequential scan that is about three times slower.
-- The SET clause holds for this function only.
CREATE FUNCTION article_full_text_chunk_matches(q tsquery) RETURNS SETOF uuid
LANGUAGE sql STABLE SET enable_seqscan = off AS $$
 SELECT DISTINCT c.extraction_id
   FROM article_full_text_chunks c
   JOIN article_full_text_extractions e ON e.id = c.extraction_id
  WHERE c.content_tsv @@ q AND e.status IN ('INDEXED','PARTIAL');
$$;
-- Workers write the chunks first, then publish by setting the status or a
-- new indexed_at. Leaving the searchable states clears the document.
CREATE FUNCTION set_full_text_search_doc() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status NOT IN ('INDEXED','PARTIAL') THEN
   NEW.search_doc := NULL;
 ELSIF OLD.status NOT IN ('INDEXED','PARTIAL') OR NEW.indexed_at IS DISTINCT FROM OLD.indexed_at THEN
   NEW.search_doc := article_full_text_search_doc(NEW.id);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER set_full_text_search_doc BEFORE UPDATE OF status, indexed_at ON article_full_text_extractions
  FOR EACH ROW EXECUTE FUNCTION set_full_text_search_doc();
CREATE FUNCTION guard_output_release() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.current_release_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM output_revisions
 WHERE id=NEW.current_release_id AND output_id=NEW.id AND released_at IS NOT NULL) THEN
   RAISE EXCEPTION 'Current release must be a released revision of this output' USING ERRCODE='23514';
 END IF;
 IF TG_OP='UPDATE' AND OLD.first_shared_at IS NOT NULL AND
 (NEW.first_shared_at IS DISTINCT FROM OLD.first_shared_at OR NEW.sharing_status='DRAFT') THEN
   RAISE EXCEPTION 'Previously shared output cannot reset its history to draft; archive it' USING ERRCODE='23514';
 END IF;
 IF NEW.sharing_status='SHARED' AND (TG_OP='INSERT' OR NEW.current_release_id IS DISTINCT FROM OLD.current_release_id OR OLD.sharing_status<>'SHARED')
 AND NOT is_researcher(NEW.owner_id) THEN RAISE EXCEPTION 'Sharing requires an active researcher owner' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER a_guard_output_release BEFORE INSERT OR UPDATE ON research_outputs FOR EACH ROW EXECUTE FUNCTION guard_output_release();

-- The scope of a work is immutable. Moving a work to another container would
-- silently change who may edit it and who may read it, so the scope is fixed
-- at creation. The audience is the part that changes, and only the container
-- leads may change it.
CREATE FUNCTION guard_output_scope() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND
   (NEW.scope_type, NEW.scope_group_id, NEW.scope_project_id)
   IS DISTINCT FROM (OLD.scope_type, OLD.scope_group_id, OLD.scope_project_id) THEN
   RAISE EXCEPTION 'Output scope is immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER a_guard_output_scope BEFORE UPDATE ON research_outputs FOR EACH ROW EXECUTE FUNCTION guard_output_scope();

CREATE VIEW released_output_versions AS
 SELECT o.id AS output_id,o.owner_id,o.doi,o.scope_type,o.scope_group_id,o.scope_project_id,o.audience,o.access_group_id,o.first_shared_at,
 r.id AS revision_id,r.revision_no,r.title,r.abstract,r.venue,r.publisher,r.publication_year,r.publication_status,
 r.output_type,r.external_url,r.authors_snapshot,r.released_at
 FROM research_outputs o JOIN output_revisions r ON (r.output_id,r.id)=(o.id,o.current_release_id)
 WHERE o.sharing_status='SHARED' AND r.released_at IS NOT NULL;
CREATE VIEW group_output_releases AS
 SELECT l.group_id,l.accepted_at,r.*
 FROM group_output_links l JOIN research_groups g ON g.id=l.group_id
 JOIN research_outputs o ON o.id=l.output_id
 JOIN output_revisions r ON r.id=l.accepted_revision_id AND r.output_id=l.output_id
 WHERE g.is_active AND g.archived_at IS NULL AND o.sharing_status='SHARED' AND r.released_at IS NOT NULL;
CREATE FUNCTION visible_output_releases(actor uuid) RETURNS SETOF released_output_versions LANGUAGE sql STABLE AS $$
 SELECT r.* FROM released_output_versions r WHERE can_view_output(actor,r.output_id);
$$;
-- The owner's own working copy: an accepted F0 work that is not published yet.
-- It stays out of released_output_versions so it never reaches Discovery or Search,
-- but the researcher can still see it in their own profile.
-- The working copy is the editable draft revision (uq_output_editable_draft allows
-- one per output); current_release_id is only set once the revision is released.
-- A candidate is not a working copy: nobody owns it yet, and it is read
-- through the candidate review functions instead.
CREATE VIEW owner_output_versions AS
 SELECT o.id AS output_id,o.owner_id,o.doi,o.scope_type,o.scope_group_id,o.scope_project_id,o.audience,o.access_group_id,o.first_shared_at,o.import_state,
 r.id AS revision_id,r.revision_no,r.title,r.abstract,r.venue,r.publisher,r.publication_year,r.publication_status,
 r.output_type,r.external_url,r.authors_snapshot,r.released_at
 FROM research_outputs o
 LEFT JOIN output_revisions r ON r.output_id = o.id
  AND (r.id = o.current_release_id OR (o.current_release_id IS NULL AND r.released_at IS NULL))
 WHERE o.sharing_status <> 'SHARED' AND o.import_state <> 'CANDIDATE';
CREATE FUNCTION visible_owner_output_versions(actor uuid) RETURNS SETOF owner_output_versions LANGUAGE sql STABLE AS $$
 SELECT r.* FROM owner_output_versions r WHERE r.owner_id = actor AND can_view_output(actor,r.output_id);
$$;
CREATE FUNCTION visible_group_output_releases(actor uuid,target_group uuid) RETURNS SETOF group_output_releases LANGUAGE sql STABLE AS $$
 SELECT r.* FROM group_output_releases r WHERE r.group_id=target_group AND can_view_output(actor,r.output_id);
$$;
-- Search index permission filter. Mirrors can_view_output exactly: the owner
-- always sees the record, FPTU_COMMUNITY is visible to everyone, and
-- CONTAINER resolves to the scope audience of the work - the group, or the
-- parent group of a project.
-- The owner case matters - a PRIVATE-audience work stays findable by its
-- owner in search.
-- The non-output rows (researcher, group, opportunity) are not scoped work:
-- they carry no audience of their own and their access is derived from state.
-- A project row is different again: a project is a container of its own, so
-- it is visible exactly to the people who reach it - a project leader, a
-- project member, and a member of the group that owns it. That is the same
-- triple the output scope uses for a PROJECT-scoped work, so the project
-- row reuses that branch rather than inventing a rule of its own.
--
-- A RESEARCH_RECORD row is scoped work like an OUTPUT row: a record has a
-- group or a project, and a group-scoped record is not readable by the
-- whole community. Its audience is copied from the record's visibility.
-- The active-user requirement of can_view_output applies to every branch here:
-- an unknown, NULL or inactive actor sees nothing at all, and an inactive
-- owner does not reach their own private records either.
CREATE FUNCTION visible_search_index(actor uuid) RETURNS SETOF search_index LANGUAGE sql STABLE AS $$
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
-- RES-176: Private-file access requests and grants.
CREATE TYPE file_access_request_status AS ENUM (
  'PENDING', 'APPROVED', 'DECLINED', 'WITHDRAWN', 'CANCELLED'
);

CREATE TABLE file_access_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  output_id uuid NOT NULL,
  file_id uuid NOT NULL,
  requester_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status file_access_request_status NOT NULL DEFAULT 'PENDING',
  message varchar(1000),
  response varchar(1000),
  decided_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  decided_at timestamptz,
  cancel_reason varchar(32),
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_file_access_request_file FOREIGN KEY (output_id, file_id)
    REFERENCES output_files(output_id, id) ON DELETE RESTRICT,
  -- Lets a grant reference the exact requester and file it was approved for.
  CONSTRAINT uq_file_access_request_identity UNIQUE (id, file_id, requester_id),
  CONSTRAINT ck_file_access_request_text CHECK (
    (message IS NULL OR length(btrim(message)) > 0)
    AND (response IS NULL OR length(btrim(response)) > 0)
  ),
  CONSTRAINT ck_file_access_request_decision CHECK (
    (status = 'PENDING' AND decided_by IS NULL AND decided_at IS NULL)
    OR (status <> 'PENDING' AND decided_by IS NOT NULL AND decided_at IS NOT NULL)
  ),
  CONSTRAINT ck_file_access_request_withdrawal CHECK (
    status <> 'WITHDRAWN' OR decided_by = requester_id
  ),
  CONSTRAINT ck_file_access_request_response CHECK (
    response IS NULL OR status IN ('APPROVED', 'DECLINED')
  ),
  CONSTRAINT ck_file_access_request_cancel CHECK (
    (status = 'CANCELLED') = (cancel_reason IS NOT NULL)
  )
);

COMMENT ON TABLE file_access_requests IS 'A reader''s request for one exact Private output file. At most one pending request per requester and file.';

CREATE UNIQUE INDEX uq_file_access_request_pending
  ON file_access_requests(file_id, requester_id) WHERE status = 'PENDING';
CREATE INDEX idx_file_access_requests_requester
  ON file_access_requests(requester_id, created_at DESC, id DESC);
CREATE INDEX idx_file_access_requests_output
  ON file_access_requests(output_id, created_at DESC, id DESC);
CREATE INDEX idx_file_access_requests_decided_by ON file_access_requests(decided_by);

CREATE TRIGGER touch_updated_at BEFORE UPDATE ON file_access_requests
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- A decided request is final, and its identity never changes.
CREATE FUNCTION guard_file_access_request() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP = 'DELETE' THEN
   RAISE EXCEPTION 'File access requests are kept as history' USING ERRCODE = '23514';
 END IF;
 IF TG_OP = 'INSERT' AND NEW.status <> 'PENDING' THEN
   RAISE EXCEPTION 'A new file access request must be pending' USING ERRCODE = '23514';
 END IF;
 IF TG_OP = 'UPDATE' THEN
   IF (NEW.output_id, NEW.file_id, NEW.requester_id, NEW.message, NEW.created_at)
      IS DISTINCT FROM (OLD.output_id, OLD.file_id, OLD.requester_id, OLD.message, OLD.created_at) THEN
     RAISE EXCEPTION 'File access request identity is immutable' USING ERRCODE = '23514';
   END IF;
   IF OLD.status <> 'PENDING' AND ROW(NEW.*) IS DISTINCT FROM ROW(OLD.*) THEN
     RAISE EXCEPTION 'A decided file access request is final' USING ERRCODE = '23514';
   END IF;
 END IF;
 RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER guard_file_access_request BEFORE INSERT OR UPDATE OR DELETE ON file_access_requests
  FOR EACH ROW EXECUTE FUNCTION guard_file_access_request();

CREATE TABLE file_access_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE,
  file_id uuid NOT NULL,
  grantee_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  granted_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  granted_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  revoked_at timestamptz,
  CONSTRAINT fk_file_access_grant_request FOREIGN KEY (request_id, file_id, grantee_id)
    REFERENCES file_access_requests(id, file_id, requester_id) ON DELETE RESTRICT,
  CONSTRAINT ck_file_access_grant_revocation CHECK (
    (revoked_by IS NULL) = (revoked_at IS NULL)
  )
);

COMMENT ON TABLE file_access_grants IS 'Access to one exact Private file, issued by approving a request. Revocation is final; a new request issues a new grant.';

CREATE UNIQUE INDEX uq_file_access_grant_active
  ON file_access_grants(file_id, grantee_id) WHERE revoked_at IS NULL;
CREATE INDEX idx_file_access_grants_grantee ON file_access_grants(grantee_id);
CREATE INDEX idx_file_access_grants_granted_by ON file_access_grants(granted_by);
CREATE INDEX idx_file_access_grants_revoked_by ON file_access_grants(revoked_by);

-- A grant comes only from an approved request, and only revocation may change it.
CREATE FUNCTION guard_file_access_grant() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP = 'DELETE' THEN
   RAISE EXCEPTION 'File access grants are kept as history' USING ERRCODE = '23514';
 END IF;
 IF TG_OP = 'INSERT' THEN
   IF NEW.revoked_at IS NOT NULL OR NOT EXISTS (
     SELECT 1 FROM file_access_requests r
     WHERE r.id = NEW.request_id AND r.status = 'APPROVED' AND r.decided_by = NEW.granted_by
   ) THEN
     RAISE EXCEPTION 'A grant requires its approved request' USING ERRCODE = '23514';
   END IF;
 END IF;
 IF TG_OP = 'UPDATE' THEN
   IF (NEW.id, NEW.request_id, NEW.file_id, NEW.grantee_id, NEW.granted_by, NEW.granted_at)
      IS DISTINCT FROM (OLD.id, OLD.request_id, OLD.file_id, OLD.grantee_id, OLD.granted_by, OLD.granted_at) THEN
     RAISE EXCEPTION 'File access grant identity is immutable' USING ERRCODE = '23514';
   END IF;
   IF OLD.revoked_at IS NOT NULL AND (NEW.revoked_by, NEW.revoked_at)
      IS DISTINCT FROM (OLD.revoked_by, OLD.revoked_at) THEN
     RAISE EXCEPTION 'A revoked grant stays revoked' USING ERRCODE = '23514';
   END IF;
 END IF;
 RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER guard_file_access_grant BEFORE INSERT OR UPDATE OR DELETE ON file_access_grants
  FOR EACH ROW EXECUTE FUNCTION guard_file_access_grant();

-- The shared download policy. Existing owner, community and group rules are
-- unchanged. A grant is a separate rule: it opens only an available Private
-- file attached to the Article's current release, for a reader who can still
-- view the Article. It never reaches revisions pinned by groups.
CREATE FUNCTION can_view_output_file(actor uuid, target_file uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS (SELECT 1 FROM output_files f JOIN research_outputs o ON o.id=f.output_id
 WHERE f.id=target_file AND f.is_available AND can_view_output(actor,o.id)
 AND (
   ((o.owner_id=actor OR (f.visibility='FPTU_COMMUNITY' OR (f.visibility='RESEARCH_GROUP' AND is_group_member(actor,f.access_group_id))))
    AND (o.owner_id=actor OR EXISTS (SELECT 1 FROM output_revision_files rf WHERE rf.file_id=f.id AND
     (rf.revision_id=o.current_release_id OR EXISTS (SELECT 1 FROM group_output_releases g WHERE g.output_id=o.id AND g.id=rf.revision_id)))))
   OR (f.visibility='PRIVATE'
    AND EXISTS (SELECT 1 FROM output_revision_files rf WHERE rf.file_id=f.id AND rf.revision_id=o.current_release_id)
    AND EXISTS (SELECT 1 FROM file_access_grants g WHERE g.file_id=f.id AND g.grantee_id=actor AND g.revoked_at IS NULL))
 ));
$$;

CREATE FUNCTION guard_group_output() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE new_request boolean; new_decision boolean;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Remove group association using REMOVED status' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND (NEW.output_id,NEW.group_id) IS DISTINCT FROM (OLD.output_id,OLD.group_id) THEN
   RAISE EXCEPTION 'Group/output identity is immutable' USING ERRCODE='23514'; END IF;
 new_request=TG_OP='INSERT' OR (NEW.requested_revision_id,NEW.requested_by,NEW.requested_at) IS DISTINCT FROM (OLD.requested_revision_id,OLD.requested_by,OLD.requested_at);
 new_decision=TG_OP='INSERT' OR (NEW.status,NEW.decided_by,NEW.decided_at) IS DISTINCT FROM (OLD.status,OLD.decided_by,OLD.decided_at);
 IF NOT EXISTS (SELECT 1 FROM output_revisions WHERE id=NEW.requested_revision_id AND output_id=NEW.output_id AND released_at IS NOT NULL) THEN
   RAISE EXCEPTION 'Group can only receive a released revision' USING ERRCODE='23514'; END IF;
 IF new_request THEN
   IF NOT is_researcher(NEW.requested_by) OR NOT is_group_member(NEW.requested_by,NEW.group_id) OR NOT can_view_output(NEW.requested_by,NEW.output_id)
   OR NOT EXISTS (SELECT 1 FROM research_outputs WHERE id=NEW.output_id AND sharing_status='SHARED') THEN
     RAISE EXCEPTION 'Request requires a researcher member and a visible shared output' USING ERRCODE='23514'; END IF;
   IF NEW.status NOT IN ('PENDING','ACCEPTED') THEN RAISE EXCEPTION 'New request must be pending or directly accepted' USING ERRCODE='23514'; END IF;
   IF NEW.status='ACCEPTED' AND (NOT can_manage_group(NEW.requested_by,NEW.group_id) OR NOT can_manage_output(NEW.requested_by,NEW.output_id)) THEN
     RAISE EXCEPTION 'Direct inclusion requires leader ownership' USING ERRCODE='23514'; END IF;
 END IF;
 IF new_decision AND NEW.status<>'PENDING' AND NOT can_manage_group(NEW.decided_by,NEW.group_id) THEN
   RAISE EXCEPTION 'Only the current researcher leader can decide group inclusion' USING ERRCODE='23514'; END IF;
 IF NEW.status='ACCEPTED' AND (NEW.accepted_by IS DISTINCT FROM NEW.decided_by OR NEW.accepted_at IS DISTINCT FROM NEW.decided_at) THEN
   RAISE EXCEPTION 'Accepted pin must match decision' USING ERRCODE='23514'; END IF;
 IF NEW.status='REMOVED' AND (NEW.removed_by IS DISTINCT FROM NEW.decided_by OR NEW.removed_at IS DISTINCT FROM NEW.decided_at) THEN
   RAISE EXCEPTION 'Removal must match decision' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' AND NEW.status='PENDING' AND NEW.accepted_revision_id IS NOT NULL THEN
   RAISE EXCEPTION 'New pending link has no accepted revision' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND NEW.status IN ('PENDING','REJECTED') AND
 (NEW.accepted_revision_id,NEW.accepted_by,NEW.accepted_at) IS DISTINCT FROM (OLD.accepted_revision_id,OLD.accepted_by,OLD.accepted_at) THEN
   RAISE EXCEPTION 'Pending/rejected request must preserve previous accepted pin' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_group_output BEFORE INSERT OR UPDATE OR DELETE ON group_output_links FOR EACH ROW EXECUTE FUNCTION guard_group_output();

CREATE FUNCTION normalize_opportunity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' AND NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'Create the opportunity as DRAFT, then publish it' USING ERRCODE='23514'; END IF;
 NEW.expected_role=nullif(btrim(regexp_replace(NEW.expected_role,'[[:space:]]+',' ','g')),'');
 IF NEW.group_id IS NOT NULL AND NEW.project_id IS NOT NULL AND NOT EXISTS
 (SELECT 1 FROM research_projects WHERE id=NEW.project_id AND group_id=NEW.group_id) THEN
   RAISE EXCEPTION 'Opportunity group must match project group' USING ERRCODE='23514'; END IF;
 IF NEW.status='OPEN' AND (TG_OP='INSERT' OR OLD.status<>'OPEN') THEN
   IF NEW.application_deadline IS NULL OR NEW.application_deadline<=clock_timestamp() OR NEW.archived_at IS NOT NULL THEN
     RAISE EXCEPTION 'Opening requires a future cutoff and unarchived opportunity' USING ERRCODE='23514'; END IF;
   NEW.published_at=coalesce(NEW.published_at,clock_timestamp());
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER normalize_opportunity BEFORE INSERT OR UPDATE ON research_opportunities FOR EACH ROW EXECUTE FUNCTION normalize_opportunity();
CREATE FUNCTION guard_application() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o research_opportunities;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Keep application history; withdraw pending instead' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN
   SELECT * INTO o FROM research_opportunities WHERE id=NEW.opportunity_id FOR SHARE;
   IF NOT FOUND OR o.status<>'OPEN' OR o.archived_at IS NOT NULL OR o.application_deadline<=clock_timestamp() OR NOT is_researcher(NEW.applicant_id) OR NEW.status<>'PENDING' THEN
     RAISE EXCEPTION 'Application requires an eligible researcher and open unexpired opportunity' USING ERRCODE='23514'; END IF;
   IF o.auto_fill_on_acceptance AND EXISTS (
     SELECT 1 FROM opportunity_applications a
     WHERE a.opportunity_id=o.id AND a.status::text='ACCEPTED'
   ) THEN
     RAISE EXCEPTION 'This opportunity already has an accepted applicant' USING ERRCODE='23514';
   END IF;
   NEW.applied_at=clock_timestamp();
   NEW.response_due_at=((NEW.applied_at AT TIME ZONE 'Asia/Ho_Chi_Minh') + make_interval(days=>o.response_sla_days)) AT TIME ZONE 'Asia/Ho_Chi_Minh';
 ELSE
   IF OLD.status<>'PENDING' OR NEW.status::text NOT IN ('WITHDRAWN','INVITED_TO_DISCUSS','DECLINED','ACCEPTED') THEN
     RAISE EXCEPTION 'Only pending application can transition once' USING ERRCODE='23514'; END IF;
   IF (NEW.id,NEW.opportunity_id,NEW.applicant_id,NEW.applicant_note,NEW.applied_at,NEW.response_due_at) IS DISTINCT FROM
      (OLD.id,OLD.opportunity_id,OLD.applicant_id,OLD.applicant_note,OLD.applied_at,OLD.response_due_at) THEN
     RAISE EXCEPTION 'Application identity and SLA snapshot are immutable' USING ERRCODE='23514'; END IF;
   IF NEW.status='WITHDRAWN' THEN NEW.withdrawn_at=clock_timestamp();
   ELSE
     IF NOT can_manage_opportunity(NEW.responded_by,NEW.opportunity_id) THEN RAISE EXCEPTION 'Response requires opportunity management authority' USING ERRCODE='23514'; END IF;
     NEW.responded_at=clock_timestamp();
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_application BEFORE INSERT OR UPDATE OR DELETE ON opportunity_applications FOR EACH ROW EXECUTE FUNCTION guard_application();

-- Protect manual and automatic fill at the exact database cutoff.
CREATE FUNCTION guard_opportunity_fill_deadline() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'OPEN' AND NEW.status = 'FILLED'
     AND (OLD.application_deadline IS NULL OR OLD.application_deadline <= clock_timestamp()) THEN
    RAISE EXCEPTION 'Filling requires a future cutoff' USING ERRCODE = 'P0156';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_opportunity_fill_deadline BEFORE UPDATE OF status ON research_opportunities
  FOR EACH ROW EXECUTE FUNCTION guard_opportunity_fill_deadline();

CREATE FUNCTION guard_opportunity_fill_policy() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'DRAFT' AND NEW.auto_fill_on_acceptance IS DISTINCT FROM OLD.auto_fill_on_acceptance THEN
    RAISE EXCEPTION 'Fill policy can only change in draft' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_opportunity_fill_policy BEFORE UPDATE OF auto_fill_on_acceptance ON research_opportunities
  FOR EACH ROW EXECUTE FUNCTION guard_opportunity_fill_policy();

-- AFTER UPDATE means membership and fill only run for rows that were updated.
CREATE FUNCTION accept_opportunity_application() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  o research_opportunities%ROWTYPE;
  filled_id uuid;
BEGIN
  SELECT * INTO STRICT o FROM research_opportunities WHERE id = NEW.opportunity_id FOR UPDATE;

  IF o.group_id IS NOT NULL THEN
    -- Group membership writes lock the group first. Hold the same lock
    -- through acceptance and recheck permissions after any wait.
    PERFORM id FROM research_groups WHERE id = o.group_id FOR UPDATE;
    PERFORM user_id FROM group_members
    WHERE group_id = o.group_id AND user_id = NEW.responded_by FOR SHARE;
    IF NOT can_manage_opportunity(NEW.responded_by, o.id) THEN
      RAISE EXCEPTION 'Opportunity management authority changed' USING ERRCODE = 'P0168';
    END IF;
  END IF;

  IF o.auto_fill_on_acceptance AND EXISTS (
    SELECT 1 FROM opportunity_applications a
    WHERE a.opportunity_id = o.id AND a.id <> NEW.id AND a.status = 'ACCEPTED'
  ) THEN
    RAISE EXCEPTION 'This opportunity already has an accepted applicant' USING ERRCODE = 'P0167';
  END IF;

  IF o.group_id IS NOT NULL THEN
    INSERT INTO group_members (group_id, user_id, role)
    VALUES (o.group_id, NEW.applicant_id, 'MEMBER')
    ON CONFLICT (group_id, user_id) DO UPDATE
      SET archived_at = NULL, role = 'MEMBER'
      WHERE group_members.archived_at IS NOT NULL;
  END IF;

  IF o.auto_fill_on_acceptance AND o.status = 'OPEN' AND o.archived_at IS NULL THEN
    BEGIN
      UPDATE research_opportunities SET status = 'FILLED'
      WHERE id = o.id AND application_deadline > clock_timestamp()
      RETURNING id INTO filled_id;
    EXCEPTION WHEN SQLSTATE 'P0156' THEN
      -- The cutoff passed during this update. The sweep owns expiry.
      filled_id := NULL;
    END;
    IF filled_id IS NOT NULL THEN
      INSERT INTO audit_logs (id, actor_id, action, entity, entity_id, payload)
      VALUES (gen_random_uuid()::text, NEW.responded_by::text, 'OPPORTUNITY_STATUS_CHANGED',
        'research_opportunities', o.id::text,
        jsonb_build_object('fromStatus', 'OPEN', 'toStatus', 'FILLED',
          'reason', 'APPLICATION_ACCEPTED', 'applicationId', NEW.id));
    END IF;
  END IF;
  -- Also write the parent after a post-cutoff acceptance. Repeatable-read
  -- transactions must retry if their snapshot predates the accepted decision.
  IF o.auto_fill_on_acceptance AND filled_id IS NULL THEN
    UPDATE research_opportunities SET updated_at = clock_timestamp() WHERE id = o.id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER accept_opportunity_application AFTER UPDATE OF status ON opportunity_applications
  FOR EACH ROW WHEN (OLD.status = 'PENDING' AND NEW.status::text = 'ACCEPTED')
  EXECUTE FUNCTION accept_opportunity_application();

CREATE FUNCTION visible_opportunity_applications(actor uuid) RETURNS SETOF opportunity_applications LANGUAGE sql STABLE AS $$
 SELECT a.* FROM opportunity_applications a WHERE is_researcher(actor) AND
 (a.applicant_id=actor OR can_manage_opportunity(actor,a.opportunity_id));
$$;

CREATE FUNCTION guard_researcher_feature() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor uuid;
BEGIN
 IF TG_TABLE_NAME='user_follows' THEN actor=NEW.follower_id; ELSE actor=NEW.user_id; END IF;
 IF TG_TABLE_NAME='digest_preferences' THEN IF NOT NEW.enabled THEN RETURN NEW; END IF; END IF;
 IF NOT is_researcher(actor) THEN RAISE EXCEPTION 'This feature requires researcher access' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='research_interests' THEN
   IF NEW.source_type='DECLARED' AND NEW.status='SUGGESTED' THEN RAISE EXCEPTION 'Declared interests are explicitly selected, not inferred suggestions' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_researcher_feature BEFORE INSERT OR UPDATE ON user_follows FOR EACH ROW EXECUTE FUNCTION guard_researcher_feature();
CREATE TRIGGER guard_researcher_feature BEFORE INSERT OR UPDATE ON digest_preferences FOR EACH ROW EXECUTE FUNCTION guard_researcher_feature();
CREATE TRIGGER guard_researcher_feature BEFORE INSERT OR UPDATE ON research_interests FOR EACH ROW EXECUTE FUNCTION guard_researcher_feature();

ALTER TABLE research_updates ADD CONSTRAINT ck_update_target CHECK (
 (event_type IN ('OUTPUT_SHARED','OUTPUT_REVISION_RELEASED') AND output_id IS NOT NULL AND revision_id IS NOT NULL AND group_id IS NULL AND opportunity_id IS NULL AND seminar_id IS NULL AND project_id IS NULL) OR
 (event_type='OUTPUT_LINKED_TO_GROUP' AND output_id IS NOT NULL AND revision_id IS NOT NULL AND group_id IS NOT NULL AND opportunity_id IS NULL AND seminar_id IS NULL AND project_id IS NULL) OR
 (event_type='OPPORTUNITY_OPENED' AND opportunity_id IS NOT NULL AND output_id IS NULL AND revision_id IS NULL AND group_id IS NULL AND seminar_id IS NULL AND project_id IS NULL) OR
 (event_type='SEMINAR_PUBLISHED' AND seminar_id IS NOT NULL AND output_id IS NULL AND revision_id IS NULL AND group_id IS NULL AND opportunity_id IS NULL AND project_id IS NULL) OR
 (event_type='PROJECT_UPDATED' AND project_id IS NOT NULL AND output_id IS NULL AND revision_id IS NULL AND group_id IS NULL AND opportunity_id IS NULL AND seminar_id IS NULL)
);
ALTER TABLE pending_research_updates ADD CONSTRAINT ck_pending_research_update_target CHECK (
  (event_type IN ('OUTPUT_SHARED', 'OUTPUT_REVISION_RELEASED') AND output_id IS NOT NULL AND revision_id IS NOT NULL AND group_id IS NULL AND opportunity_id IS NULL AND seminar_id IS NULL) OR
  (event_type = 'OUTPUT_LINKED_TO_GROUP' AND output_id IS NOT NULL AND revision_id IS NOT NULL AND group_id IS NOT NULL AND opportunity_id IS NULL AND seminar_id IS NULL) OR
  (event_type = 'OPPORTUNITY_OPENED' AND opportunity_id IS NOT NULL AND output_id IS NULL AND revision_id IS NULL AND group_id IS NULL AND seminar_id IS NULL) OR
  (event_type = 'SEMINAR_PUBLISHED' AND seminar_id IS NOT NULL AND output_id IS NULL AND revision_id IS NULL AND group_id IS NULL AND opportunity_id IS NULL)
);

CREATE FUNCTION enqueue_research_update(
  p_key text, p_type research_update_type, p_actor uuid,
  p_output uuid DEFAULT NULL, p_revision uuid DEFAULT NULL,
  p_group uuid DEFAULT NULL, p_opportunity uuid DEFAULT NULL,
  p_seminar uuid DEFAULT NULL
) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  new_job_id uuid;
  queue_prefix text := COALESCE(
    NULLIF(current_setting('researchos.research_updates_queue_prefix', true), ''),
    'researchos'
  );
BEGIN
  IF EXISTS (SELECT 1 FROM research_updates WHERE event_key = p_key) THEN
    RETURN;
  END IF;

  -- Keep the scope encoding aligned with researchUpdateScope in the worker.
  INSERT INTO background_jobs (owner_id, kind, idempotency_key, payload, queue_prefix)
  VALUES (
    p_actor, 'research-update', p_key, jsonb_build_object('eventKey', p_key),
    '@research-updates:' || encode(sha256(convert_to(queue_prefix, 'UTF8')), 'hex')
  )
  ON CONFLICT (owner_id, kind, idempotency_key) DO NOTHING
  RETURNING id INTO new_job_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  INSERT INTO pending_research_updates (
    event_key, job_id, event_type, actor_id, output_id, revision_id,
    group_id, opportunity_id, seminar_id, occurred_at
  ) VALUES (
    p_key, new_job_id, p_type, p_actor, p_output, p_revision,
    p_group, p_opportunity, p_seminar, CURRENT_TIMESTAMP
  ) ON CONFLICT (event_key) DO NOTHING;
  IF NOT FOUND THEN
    -- The same event key may already be pending under a different actor.
    DELETE FROM background_jobs WHERE id = new_job_id;
    RETURN;
  END IF;

  -- A worker may publish a previous pending row while this insert waits.
  IF EXISTS (SELECT 1 FROM research_updates WHERE event_key = p_key) THEN
    DELETE FROM pending_research_updates WHERE job_id = new_job_id;
    DELETE FROM background_jobs WHERE id = new_job_id;
    RETURN;
  END IF;

  INSERT INTO outbox (job_id, generation) VALUES (new_job_id, 0);
END $$;

CREATE FUNCTION emit_research_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE kind research_update_type; actor uuid;
BEGIN
 IF TG_TABLE_NAME='research_outputs' THEN
   IF NEW.sharing_status='SHARED' AND (TG_OP='INSERT' OR OLD.first_shared_at IS NULL OR NEW.current_release_id IS DISTINCT FROM OLD.current_release_id) THEN
     kind=CASE WHEN TG_OP='INSERT' OR OLD.first_shared_at IS NULL THEN 'OUTPUT_SHARED'::research_update_type ELSE 'OUTPUT_REVISION_RELEASED'::research_update_type END;
     SELECT released_by INTO actor FROM output_revisions WHERE id=NEW.current_release_id;
     PERFORM enqueue_research_update('output:'||NEW.id||':'||NEW.current_release_id, kind, actor, NEW.id, NEW.current_release_id);
   END IF;
 ELSIF TG_TABLE_NAME='group_output_links' THEN
   IF NEW.accepted_revision_id IS NOT NULL AND (TG_OP='INSERT' OR NEW.accepted_revision_id IS DISTINCT FROM OLD.accepted_revision_id) THEN
     PERFORM enqueue_research_update('group:'||NEW.group_id||':'||NEW.output_id||':'||NEW.accepted_revision_id,
       'OUTPUT_LINKED_TO_GROUP', NEW.accepted_by, NEW.output_id, NEW.accepted_revision_id, NEW.group_id);
   END IF;
 ELSIF TG_TABLE_NAME='research_opportunities' THEN
   IF NEW.status='OPEN' AND (TG_OP='INSERT' OR OLD.published_at IS NULL) THEN
     PERFORM enqueue_research_update('opportunity:'||NEW.id, 'OPPORTUNITY_OPENED', NEW.creator_id, p_opportunity => NEW.id);
   END IF;
 ELSIF TG_TABLE_NAME='research_seminars' THEN
   IF NEW.published_at IS NOT NULL AND (TG_OP='INSERT' OR OLD.published_at IS NULL) THEN
     PERFORM enqueue_research_update('seminar:'||NEW.id, 'SEMINAR_PUBLISHED', NEW.organizer_id, p_seminar => NEW.id);
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER emit_research_update AFTER INSERT OR UPDATE ON research_outputs FOR EACH ROW EXECUTE FUNCTION emit_research_update();
CREATE TRIGGER emit_research_update AFTER INSERT OR UPDATE ON group_output_links FOR EACH ROW EXECUTE FUNCTION emit_research_update();
CREATE TRIGGER emit_research_update AFTER INSERT OR UPDATE ON research_opportunities FOR EACH ROW EXECUTE FUNCTION emit_research_update();
CREATE TRIGGER emit_research_update AFTER INSERT OR UPDATE ON research_seminars FOR EACH ROW EXECUTE FUNCTION emit_research_update();

-- The project activity event.
--
-- `PROJECT_UPDATED` is a member of the `research_update_type` enum and the
-- ledger constrains its shape, but nothing wrote it: the project module
-- did not exist yet. Now that a project has a hub and a board, a project
-- that changes in a way that matters has to reach the follow and digest
-- stream like any other meaningful event.
--
-- The event is written straight into the ledger rather than through the
-- outbox. The outbox path publishes a *pending* row that the worker later
-- moves into the ledger, and the pending row has no project column to
-- carry the subject; the ledger row does, and `guard_digest_item` reads it
-- to label the digest subject as a PROJECT. The worker is a separate
-- application and this is the database layer, so the event is written
-- where the subject can be carried.
--
-- The key is the project and a per-project counter, so the event is
-- idempotent and a replay cannot duplicate it. The counter is read under
-- an advisory lock, so two concurrent changes of the same project cannot
-- pick the same number.
--
-- The trigger watches the membership of a project: a change to the
-- authority of a member - who leads the project and who is in it - changes
-- the meaning of the project, so it is an event. A write that touches none
-- of them is not an event.
CREATE FUNCTION emit_project_update() RETURNS trigger LANGUAGE plpgsql AS $$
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
CREATE TRIGGER emit_project_update AFTER INSERT OR UPDATE ON project_members FOR EACH ROW EXECUTE FUNCTION emit_project_update();
CREATE FUNCTION reject_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Research event history is immutable' USING ERRCODE='23514'; END $$;
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON research_updates FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();

CREATE FUNCTION guard_digest_item() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE did uuid; delivery_state delivery_status; e research_updates;
BEGIN
 IF TG_OP='UPDATE' AND NEW.delivery_id<>OLD.delivery_id THEN RAISE EXCEPTION 'Cannot move digest item to another delivery' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN did=OLD.delivery_id; ELSE did=NEW.delivery_id; END IF;
 SELECT status INTO delivery_state FROM digest_deliveries WHERE id=did FOR UPDATE;
 IF delivery_state IN ('SENT','CANCELLED') THEN RAISE EXCEPTION 'Terminal digest content is immutable' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 SELECT * INTO e FROM research_updates WHERE id=NEW.event_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Digest event missing' USING ERRCODE='23503'; END IF;
 IF e.output_id IS NOT NULL THEN NEW.subject_type='OUTPUT'; NEW.subject_id=e.output_id;
 ELSIF e.opportunity_id IS NOT NULL THEN NEW.subject_type='OPPORTUNITY'; NEW.subject_id=e.opportunity_id;
 ELSIF e.seminar_id IS NOT NULL THEN NEW.subject_type='SEMINAR'; NEW.subject_id=e.seminar_id;
 ELSE NEW.subject_type='PROJECT'; NEW.subject_id=e.project_id; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_digest_item BEFORE INSERT OR UPDATE OR DELETE ON digest_items FOR EACH ROW EXECUTE FUNCTION guard_digest_item();
CREATE FUNCTION guard_digest_delivery() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' AND (NEW.status<>'PENDING' OR NEW.attempts<>0) THEN RAISE EXCEPTION 'New digest starts pending with zero attempts' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' THEN
   IF OLD.status IN ('SENT','CANCELLED') OR (NEW.id,NEW.user_id,NEW.period_start,NEW.period_end) IS DISTINCT FROM (OLD.id,OLD.user_id,OLD.period_start,OLD.period_end) THEN
     RAISE EXCEPTION 'Terminal delivery or recipient/window identity is immutable' USING ERRCODE='23514'; END IF;
   IF NEW.attempts<OLD.attempts THEN RAISE EXCEPTION 'Attempts cannot decrease' USING ERRCODE='23514'; END IF;
   IF NEW.status='SENT' AND OLD.status<>'PROCESSING' THEN RAISE EXCEPTION 'Only a processing delivery can become sent' USING ERRCODE='23514'; END IF;
   IF NEW.status='PROCESSING' AND (OLD.status<>'PROCESSING' OR OLD.locked_until<=clock_timestamp()) AND NEW.attempts<>OLD.attempts+1 THEN
     RAISE EXCEPTION 'Each processing lease increments attempts' USING ERRCODE='23514'; END IF;
 END IF;
 IF NEW.status='PROCESSING' AND (NEW.locked_until IS NULL OR NEW.locked_until<=clock_timestamp()) THEN RAISE EXCEPTION 'Processing requires a future lease' USING ERRCODE='23514'; END IF;
 -- Eligibility gates attempts. SENT records acceptance of an earlier submission.
 IF NEW.status='PROCESSING' THEN
   IF NOT is_researcher(NEW.user_id) OR NOT EXISTS (SELECT 1 FROM digest_preferences WHERE user_id=NEW.user_id AND enabled)
   OR NOT EXISTS (SELECT 1 FROM digest_items WHERE delivery_id=NEW.id) THEN
     RAISE EXCEPTION 'Dispatch requires eligible opted-in researcher and nonempty items' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_digest_delivery BEFORE INSERT OR UPDATE ON digest_deliveries FOR EACH ROW EXECUTE FUNCTION guard_digest_delivery();

-- Search index maintenance. The index is a plain table so a publish shows up
-- immediately instead of waiting for a refresh schedule. Triggers own it:
--   OUTPUT        indexed when the work is SHARED and the revision is the
--                 current release. The owner is the researcher themselves.
--   RESEARCHER    indexed when the group is active and not archived. A group
--                 is a public research unit, so visibility is FPTU_COMMUNITY.
--                 The owner is the group leader.
--   OPPORTUNITY   indexed when status = 'OPEN' and not archived. Visibility is
--                 FPTU_COMMUNITY - an open call for collaboration is public.
--                 The owner is the creator.
--   PROJECT       indexed while the project runs: it is neither archived nor
--                 cancelled. Visibility is not public - a project is a
--                 container of its own, so its row is visible to the people
--                 who reach it. The owner is the project lead.
--
--   RESEARCH_RECORD indexed when the record is not archived. Its audience is
--                 copied from the record's own visibility, so a group-scoped
--                 record stays inside the group and a private one stays with
--                 its owner. The owner is the researcher the record belongs to.
--
-- Drafts (accepted but not published), unconfirmed profiles, archived groups,
-- non-open opportunities, finished projects and archived records stay out of
-- the index by
-- design.

-- Recomputes the OUTPUT row of the index for one work. The work's document
-- contains the author names, so every change to output_authors has to refresh
-- it; sharing a work out of the shared helper keeps both paths identical.
-- A work that is not published (or has no current release) leaves the index.
CREATE FUNCTION sync_search_index_output(target uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  o research_outputs%ROWTYPE;
  r output_revisions%ROWTYPE;
  authors text;
BEGIN
  SELECT * INTO o FROM research_outputs WHERE id=target;
  IF NOT FOUND THEN
    DELETE FROM search_index WHERE entity_type='OUTPUT' AND entity_id=target;
    RETURN;
  END IF;
  IF o.sharing_status<>'SHARED' THEN
    DELETE FROM search_index WHERE entity_type='OUTPUT' AND entity_id=target;
    RETURN;
  END IF;
  SELECT * INTO r FROM output_revisions WHERE id=o.current_release_id;
  IF NOT FOUND THEN
    DELETE FROM search_index WHERE entity_type='OUTPUT' AND entity_id=target;
    RETURN;
  END IF;
  authors := coalesce(
    (SELECT string_agg(a.author_name_string, ' ' ORDER BY a.author_order)
       FROM output_authors a WHERE a.output_id=o.id),
    coalesce((SELECT string_agg(x->>'name', ' ') FROM jsonb_array_elements(r.authors_snapshot) x
       WHERE x ? 'name'), ''));
  INSERT INTO search_index(entity_type,entity_id,revision_id,owner_id,scope_type,scope_group_id,scope_project_id,audience,access_group_id,title,body,authors_text,doc)
  VALUES ('OUTPUT',o.id,r.id,o.owner_id,o.scope_type,o.scope_group_id,o.scope_project_id,o.audience,o.access_group_id,
          r.title, coalesce(r.abstract,''), authors,
          to_tsvector('simple', coalesce(r.title,'') || ' ' || coalesce(r.abstract,'') || ' ' || authors))
  ON CONFLICT (entity_type,entity_id) DO UPDATE SET
    revision_id=EXCLUDED.revision_id, owner_id=EXCLUDED.owner_id,
    scope_type=EXCLUDED.scope_type, scope_group_id=EXCLUDED.scope_group_id,
    scope_project_id=EXCLUDED.scope_project_id, audience=EXCLUDED.audience,
    access_group_id=EXCLUDED.access_group_id, title=EXCLUDED.title, body=EXCLUDED.body,
    authors_text=EXCLUDED.authors_text, doc=EXCLUDED.doc, updated_at=clock_timestamp();
END $$;

-- The per-entity helpers. They hold the indexing rule of one entity type
-- each, and both the maintenance trigger and the rebuild call them, so the
-- two paths cannot drift apart.
--
-- The trigger function cannot be reused for the rebuild: it is a trigger
-- function, so it reads NEW and OLD and returns NEW. These helpers take
-- the row id and work on the row itself.
--
-- A row that must not be indexed is deleted from the index rather than
-- left alone, so a helper repairs a row that was indexed by mistake.
CREATE FUNCTION sync_researcher_search_index(target uuid) RETURNS void LANGUAGE plpgsql AS $$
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

  -- The honorific is written the Vietnamese way: the rank and the
  -- degree in front of the name, glued together with a dot ("PGS.TS.").
  -- The stored value is a code, so the abbreviation is resolved here
  -- rather than read from the column.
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

  -- The name is stored bare, so the honorific is prepended here. A
  -- name that already carries one is not corrected here: the display
  -- name is composed by the application, and the index only has to
  -- hold something searchable.
  etitle:=btrim(regexp_replace(
    coalesce(nullif(honorific,'')||'. ','')||coalesce(u.full_name,''),
    '[[:space:]]+',' ','g'));

  -- The majors are searchable too: a reader looking for a researcher
  -- in "Artificial Intelligence" finds the ones who work in it.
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

CREATE FUNCTION sync_group_search_index(target uuid) RETURNS void LANGUAGE plpgsql AS $$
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

CREATE FUNCTION sync_opportunity_search_index(target uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  op research_opportunities%ROWTYPE;
  eaud output_audience;
  egroup uuid;
  etitle text;
  ebody text;
  eauthors text;
BEGIN
  SELECT * INTO op FROM research_opportunities WHERE id=target;
  IF NOT FOUND THEN
    DELETE FROM search_index WHERE entity_type='OPPORTUNITY' AND entity_id=target;
    RETURN;
  END IF;
  IF op.status<>'OPEN' OR op.archived_at IS NOT NULL THEN
    DELETE FROM search_index WHERE entity_type='OPPORTUNITY' AND entity_id=target;
    RETURN;
  END IF;
  -- An opportunity is a public job posting. The group that published it
  -- wants to attract people from outside the group, so the scope of the
  -- record does not narrow who may read it: a group-scoped opportunity is
  -- as public as a personal one. The scope still lives on the row, but it
  -- describes who published it, not who may see it.
  eaud:='FPTU_COMMUNITY'; egroup:=NULL;
  etitle:=op.title; ebody:=coalesce(op.description,'');
  eauthors:=coalesce((SELECT usr.full_name FROM users usr WHERE usr.id=op.creator_id),'');
  INSERT INTO search_index(entity_type,entity_id,revision_id,owner_id,scope_type,scope_group_id,scope_project_id,audience,access_group_id,title,body,authors_text,doc)
  VALUES ('OPPORTUNITY',op.id,NULL,op.creator_id,'PERSONAL',NULL,NULL,eaud,egroup,
          etitle, ebody, eauthors,
          to_tsvector('simple', coalesce(etitle,'')||' '||coalesce(ebody,'')||' '||coalesce(eauthors,'')))
  ON CONFLICT (entity_type,entity_id) DO UPDATE SET
    revision_id=EXCLUDED.revision_id, owner_id=EXCLUDED.owner_id,
    scope_type=EXCLUDED.scope_type, scope_group_id=EXCLUDED.scope_group_id,
    scope_project_id=EXCLUDED.scope_project_id, audience=EXCLUDED.audience,
    access_group_id=EXCLUDED.access_group_id, title=EXCLUDED.title, body=EXCLUDED.body,
    authors_text=EXCLUDED.authors_text, doc=EXCLUDED.doc, updated_at=clock_timestamp();
END $$;

CREATE FUNCTION sync_project_search_index(target uuid) RETURNS void LANGUAGE plpgsql AS $$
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

-- Recomputes the RESEARCH_RECORD row of the index for one record.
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
  -- The scope says where the record lives, the same way it does for a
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

CREATE FUNCTION sync_search_index() RETURNS trigger LANGUAGE plpgsql AS $$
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
  ELSIF TG_TABLE_NAME='research_records' THEN
    PERFORM sync_research_record_search_index(NEW.id);
    RETURN NEW;
    RETURN NEW;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sync_search_index AFTER INSERT OR UPDATE ON output_revisions FOR EACH ROW EXECUTE FUNCTION sync_search_index();
CREATE TRIGGER sync_search_index AFTER INSERT OR UPDATE ON research_outputs FOR EACH ROW EXECUTE FUNCTION sync_search_index();
CREATE TRIGGER sync_search_index AFTER INSERT OR UPDATE ON users FOR EACH ROW EXECUTE FUNCTION sync_search_index();
CREATE TRIGGER sync_search_index AFTER INSERT OR UPDATE ON researcher_profiles FOR EACH ROW EXECUTE FUNCTION sync_search_index();
CREATE TRIGGER sync_search_index AFTER INSERT OR UPDATE OR DELETE ON researcher_profile_majors FOR EACH ROW EXECUTE FUNCTION sync_search_index();
CREATE TRIGGER sync_search_index AFTER INSERT OR UPDATE ON research_groups FOR EACH ROW EXECUTE FUNCTION sync_search_index();
CREATE TRIGGER sync_search_index AFTER INSERT OR UPDATE OR DELETE ON group_members FOR EACH ROW EXECUTE FUNCTION sync_search_index();
CREATE TRIGGER sync_search_index AFTER INSERT OR UPDATE ON research_opportunities FOR EACH ROW EXECUTE FUNCTION sync_search_index();
CREATE TRIGGER sync_search_index AFTER INSERT OR UPDATE ON research_projects FOR EACH ROW EXECUTE FUNCTION sync_search_index();
CREATE TRIGGER sync_search_index AFTER INSERT OR UPDATE OR DELETE ON project_members FOR EACH ROW EXECUTE FUNCTION sync_search_index();
CREATE TRIGGER sync_search_index AFTER INSERT OR UPDATE ON research_records FOR EACH ROW EXECUTE FUNCTION sync_search_index();
CREATE TRIGGER sync_search_index_ri BEFORE UPDATE ON search_index FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- The search document of a work contains its author names, so a change to the
-- author list has to rebuild the document. Without this, an added name stays
-- unsearchable and a removed name keeps matching until the next output update.
CREATE FUNCTION sync_search_index_output_authors() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    PERFORM sync_search_index_output(OLD.output_id);
    RETURN OLD;
  END IF;
  PERFORM sync_search_index_output(NEW.output_id);
  -- An update may move an author to another work; both documents then change.
  IF TG_OP='UPDATE' AND OLD.output_id IS DISTINCT FROM NEW.output_id THEN
    PERFORM sync_search_index_output(OLD.output_id);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sync_search_index_authors AFTER INSERT OR UPDATE OR DELETE ON output_authors
 FOR EACH ROW EXECUTE FUNCTION sync_search_index_output_authors();

-- Source-row deletes remove the index row. entity_id has no foreign key
-- because it is polymorphic, so the delete has to be handled explicitly.
CREATE FUNCTION sync_search_index_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM search_index WHERE entity_type=TG_ARGV[0]::search_entity_type AND entity_id=OLD.id;
  RETURN OLD;
END $$;
CREATE TRIGGER sync_search_index_del AFTER DELETE ON research_outputs FOR EACH ROW EXECUTE FUNCTION sync_search_index_delete('OUTPUT');
CREATE TRIGGER sync_search_index_del AFTER DELETE ON users FOR EACH ROW EXECUTE FUNCTION sync_search_index_delete('RESEARCHER');
CREATE TRIGGER sync_search_index_del AFTER DELETE ON research_groups FOR EACH ROW EXECUTE FUNCTION sync_search_index_delete('GROUP');
CREATE TRIGGER sync_search_index_del AFTER DELETE ON research_opportunities FOR EACH ROW EXECUTE FUNCTION sync_search_index_delete('OPPORTUNITY');
CREATE TRIGGER sync_search_index_del AFTER DELETE ON research_projects FOR EACH ROW EXECUTE FUNCTION sync_search_index_delete('PROJECT');
CREATE TRIGGER sync_search_index_del AFTER DELETE ON research_records FOR EACH ROW EXECUTE FUNCTION sync_search_index_delete('RESEARCH_RECORD');

-- Deleting the profile of a retained user also has to clean up the index.
-- The delete trigger on users only fires when the account itself goes away;
-- a researcher profile can be removed while the account stays, and the
-- profile's bio, title and search document would otherwise stay public.
CREATE FUNCTION sync_search_index_delete_profile() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM search_index WHERE entity_type='RESEARCHER' AND entity_id=OLD.user_id;
  RETURN OLD;
END $$;
CREATE TRIGGER sync_search_index_profile_del AFTER DELETE ON researcher_profiles
 FOR EACH ROW EXECUTE FUNCTION sync_search_index_delete_profile();

-- Integrity check for the polymorphic entity reference.
CREATE FUNCTION guard_search_index_entity() RETURNS trigger LANGUAGE plpgsql AS $$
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
  IF NEW.entity_type='RESEARCH_RECORD' AND NOT EXISTS (SELECT 1 FROM research_records WHERE id=NEW.entity_id) THEN
    RAISE EXCEPTION 'Search index RESEARCH_RECORD points at a missing record' USING ERRCODE='23503'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_search_index BEFORE INSERT OR UPDATE ON search_index FOR EACH ROW EXECUTE FUNCTION guard_search_index_entity();

-- Rebuilds the whole search index from the source tables.
--
-- The triggers keep the index up to date, but they only ever see the rows
-- written *after* they exist. A row written before the trigger was created,
-- or while the trigger was missing, would stay out of the index for ever and
-- there would be no way to get it back. This function is that way back: it
-- recomputes every indexable row from the source tables.
--
-- It calls the same per-entity helpers as the maintenance trigger, so the
-- rebuilt index is the index the triggers would have produced. Running it
-- twice leaves the same rows in place: it is an upsert per row, keyed on
-- (entity_type, entity_id).
--
-- Rows that must not be indexed are removed rather than left alone, so a
-- rebuild also repairs an index that holds a row it should not.
--
-- The function reads the source tables and writes only search_index, so it
-- never fires the maintenance triggers and never changes any other data.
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
CREATE FUNCTION rebuild_search_index() RETURNS void LANGUAGE plpgsql AS $$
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

-- Provenance rules (RES-14, RES-140). The CHECK constraints on
-- field_provenance itself enforce the verification rules:
-- ck_field_provenance_unk_unverified (UNK is never VERIFIED) and
-- ck_field_provenance_no_auto_verify (AI_INF is never auto-promoted; only
-- a human confirmation, which sets is_locked, may stamp verified_at).
-- This trigger enforces the remaining rule — the lock — which no CHECK
-- can express because it spans rows: once a human confirms a field value
-- (is_locked), a sync job must never overwrite that field again. The
-- override direction is one-way, human wins over machine.
--
-- A sync write is any row written with is_locked = false. It is rejected
-- when a locked row already exists for the same (entity_type, entity_id,
-- field_name), whatever its source_ref: the PK keeps per-origin history,
-- so a re-sync under a new source_ref is still an overwrite of the field.
--
-- The human path always carries is_locked = true (confirmField), so it
-- passes the INSERT guard, and an UPDATE of an already-locked row may
-- only touch is_locked/verified_at — re-confirming, never re-sourcing.
CREATE FUNCTION guard_field_provenance_lock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   IF NOT NEW.is_locked AND EXISTS (
     SELECT 1 FROM field_provenance
     WHERE entity_type=NEW.entity_type AND entity_id=NEW.entity_id
       AND field_name=NEW.field_name AND is_locked
   ) THEN
     RAISE EXCEPTION 'Field is locked by a human confirmation; sync must not overwrite it' USING ERRCODE='23514';
   END IF;
   RETURN NEW;
 END IF;
 IF OLD.is_locked THEN
   IF (NEW.entity_type,NEW.entity_id,NEW.field_name,NEW.source,NEW.source_ref,NEW.synced_at)
      IS DISTINCT FROM
      (OLD.entity_type,OLD.entity_id,OLD.field_name,OLD.source,OLD.source_ref,OLD.synced_at) THEN
     RAISE EXCEPTION 'Field is locked by a human confirmation; sync must not overwrite it' USING ERRCODE='23514';
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_field_provenance_lock BEFORE INSERT OR UPDATE ON field_provenance
 FOR EACH ROW EXECUTE FUNCTION guard_field_provenance_lock();

-- Archive filters used by group hub reads.
CREATE INDEX group_members_active_user_idx ON group_members (user_id, group_id) WHERE archived_at IS NULL;
CREATE INDEX group_directions_active_group_idx ON group_directions (group_id, created_at) WHERE archived_at IS NULL;

-- Standalone real-time chat domain (RES-166).
CREATE TYPE "chat_conversation_type" AS ENUM (
  'DIRECT',
  'GROUP'
);

CREATE TYPE "chat_participant_role" AS ENUM (
  'MEMBER',
  'OWNER'
);

CREATE TYPE "chat_receipt_status" AS ENUM (
  'PENDING',
  'SENT',
  'DELIVERED',
  'FAILED'
);

CREATE TABLE "chat_conversations" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "title" varchar(120),
  "type" chat_conversation_type NOT NULL DEFAULT 'DIRECT',
  "created_by" uuid NOT NULL,
  "group_id" uuid,
  "project_id" uuid,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "archived_at" timestamptz,
  CONSTRAINT "ck_chat_conversation_title" CHECK (title IS NULL OR btrim(title) <> ''),
  CONSTRAINT "ck_chat_conversations_single_scope" CHECK (group_id IS NULL OR project_id IS NULL)
);

CREATE TABLE "chat_conversation_participants" (
  "conversation_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "role" chat_participant_role NOT NULL DEFAULT 'MEMBER',
  "joined_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "last_read_message_id" uuid,
  "last_read_at" timestamptz,
  "notification_muted" boolean NOT NULL DEFAULT false,
  PRIMARY KEY ("conversation_id", "user_id")
);

CREATE TABLE "chat_messages" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "conversation_id" uuid NOT NULL,
  "sender_id" uuid NOT NULL,
  "body" text NOT NULL DEFAULT '',
  "client_nonce" varchar(128),
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "edited_at" timestamptz,
  "deleted_at" timestamptz,
  "deleted_by" uuid,
  CONSTRAINT "ck_chat_message_body_len" CHECK (char_length(body) <= 4000),
  CONSTRAINT "ck_chat_message_deleted_pair" CHECK ((deleted_at IS NULL) = (deleted_by IS NULL))
);

CREATE TABLE "chat_message_mentions" (
  "message_id" uuid NOT NULL,
  "mentioned_user_id" uuid NOT NULL,
  "conversation_id" uuid NOT NULL,
  "mentioned_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  PRIMARY KEY ("message_id", "mentioned_user_id")
);

CREATE TABLE "chat_message_reactions" (
  "message_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "reaction" varchar(32) NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  PRIMARY KEY ("message_id", "user_id", "reaction"),
  CONSTRAINT "ck_chat_reaction_nonempty" CHECK (btrim(reaction) <> '')
);

CREATE TABLE "chat_message_attachments" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "message_id" uuid,
  "conversation_id" uuid NOT NULL,
  "uploaded_by" uuid NOT NULL,
  "storage_key" text UNIQUE NOT NULL,
  "file_name" text NOT NULL,
  "mime_type" varchar(100) NOT NULL,
  "size_bytes" bigint NOT NULL,
  "sha256" varchar(64) NOT NULL,
  "width" integer,
  "height" integer,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_chat_attachment_size" CHECK (size_bytes > 0 AND size_bytes <= 26214400),
  CONSTRAINT "ck_chat_attachment_sha256" CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "ck_chat_attachment_dimensions" CHECK ((width IS NULL AND height IS NULL) OR (width > 0 AND height > 0))
);

CREATE TABLE "chat_message_reads" (
  "message_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "read_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  PRIMARY KEY ("message_id", "user_id")
);

CREATE TABLE "chat_message_receipts" (
  "message_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "status" chat_receipt_status NOT NULL DEFAULT 'PENDING',
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  PRIMARY KEY ("message_id", "user_id")
);

ALTER TABLE "chat_conversations"
  ADD CONSTRAINT "chat_conversations_created_by_fkey"
  FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "chat_conversations"
  ADD CONSTRAINT "chat_conversations_group_id_fkey"
  FOREIGN KEY ("group_id") REFERENCES "research_groups" ("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "chat_conversations"
  ADD CONSTRAINT "chat_conversations_project_id_fkey"
  FOREIGN KEY ("project_id") REFERENCES "research_projects" ("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "chat_conversation_participants"
  ADD CONSTRAINT "chat_conversation_participants_conversation_id_fkey"
  FOREIGN KEY ("conversation_id") REFERENCES "chat_conversations" ("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "chat_conversation_participants"
  ADD CONSTRAINT "chat_conversation_participants_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "chat_conversation_participants"
  ADD CONSTRAINT "chat_conversation_participants_last_read_message_id_fkey"
  FOREIGN KEY ("last_read_message_id") REFERENCES "chat_messages" ("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "chat_messages"
  ADD CONSTRAINT "chat_messages_conversation_id_fkey"
  FOREIGN KEY ("conversation_id") REFERENCES "chat_conversations" ("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "chat_messages"
  ADD CONSTRAINT "chat_messages_sender_id_fkey"
  FOREIGN KEY ("sender_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "chat_messages"
  ADD CONSTRAINT "chat_messages_deleted_by_fkey"
  FOREIGN KEY ("deleted_by") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "chat_message_mentions"
  ADD CONSTRAINT "chat_message_mentions_message_id_fkey"
  FOREIGN KEY ("message_id") REFERENCES "chat_messages" ("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "chat_message_mentions"
  ADD CONSTRAINT "chat_message_mentions_mentioned_user_id_fkey"
  FOREIGN KEY ("mentioned_user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "chat_message_mentions"
  ADD CONSTRAINT "chat_message_mentions_conversation_id_fkey"
  FOREIGN KEY ("conversation_id") REFERENCES "chat_conversations" ("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "chat_message_reactions"
  ADD CONSTRAINT "chat_message_reactions_message_id_fkey"
  FOREIGN KEY ("message_id") REFERENCES "chat_messages" ("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "chat_message_reactions"
  ADD CONSTRAINT "chat_message_reactions_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "chat_message_attachments"
  ADD CONSTRAINT "chat_message_attachments_message_id_fkey"
  FOREIGN KEY ("message_id") REFERENCES "chat_messages" ("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "chat_message_attachments"
  ADD CONSTRAINT "chat_message_attachments_conversation_id_fkey"
  FOREIGN KEY ("conversation_id") REFERENCES "chat_conversations" ("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "chat_message_attachments"
  ADD CONSTRAINT "chat_message_attachments_uploaded_by_fkey"
  FOREIGN KEY ("uploaded_by") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "chat_message_reads"
  ADD CONSTRAINT "chat_message_reads_message_id_fkey"
  FOREIGN KEY ("message_id") REFERENCES "chat_messages" ("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "chat_message_reads"
  ADD CONSTRAINT "chat_message_reads_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "chat_message_receipts"
  ADD CONSTRAINT "chat_message_receipts_message_id_fkey"
  FOREIGN KEY ("message_id") REFERENCES "chat_messages" ("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "chat_message_receipts"
  ADD CONSTRAINT "chat_message_receipts_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE NO ACTION;

CREATE INDEX "idx_chat_conversations_created_by" ON "chat_conversations" ("created_by");
CREATE INDEX "idx_chat_conversations_archived_at" ON "chat_conversations" ("archived_at");
CREATE INDEX "idx_chat_conversations_active" ON "chat_conversations" ("updated_at") WHERE (archived_at IS NULL);
CREATE UNIQUE INDEX "uq_chat_conversations_group" ON "chat_conversations" ("group_id") WHERE (group_id IS NOT NULL);
CREATE UNIQUE INDEX "uq_chat_conversations_project" ON "chat_conversations" ("project_id") WHERE (project_id IS NOT NULL);

CREATE INDEX "idx_chat_participants_user_id" ON "chat_conversation_participants" ("user_id");
CREATE INDEX "idx_chat_participants_user_conversation" ON "chat_conversation_participants" ("user_id", "conversation_id");
CREATE INDEX "idx_chat_participants_last_read_msg" ON "chat_conversation_participants" ("last_read_message_id");

CREATE UNIQUE INDEX "uq_chat_messages_client_nonce"
  ON "chat_messages" ("conversation_id", "sender_id", "client_nonce")
  WHERE (client_nonce IS NOT NULL);
CREATE INDEX "idx_chat_messages_history" ON "chat_messages" ("conversation_id", "created_at", "id");
CREATE INDEX "idx_chat_messages_sender" ON "chat_messages" ("sender_id", "created_at");

CREATE INDEX "idx_chat_mentions_user_id" ON "chat_message_mentions" ("mentioned_user_id");
CREATE INDEX "idx_chat_mentions_conversation_id" ON "chat_message_mentions" ("conversation_id");
CREATE INDEX "idx_chat_mentions_user_time" ON "chat_message_mentions" ("mentioned_user_id", "mentioned_at");

CREATE INDEX "idx_chat_reactions_message_id" ON "chat_message_reactions" ("message_id");

CREATE INDEX "idx_chat_attachments_message_id" ON "chat_message_attachments" ("message_id");
CREATE INDEX "idx_chat_attachments_conversation_id" ON "chat_message_attachments" ("conversation_id");
CREATE INDEX "idx_chat_attachments_uploaded_by" ON "chat_message_attachments" ("uploaded_by");

CREATE INDEX "idx_chat_reads_user_id" ON "chat_message_reads" ("user_id");
CREATE INDEX "idx_chat_reads_message_user" ON "chat_message_reads" ("message_id", "user_id");

CREATE INDEX "idx_chat_receipts_user_status" ON "chat_message_receipts" ("user_id", "status");

CREATE OR REPLACE FUNCTION guard_chat_message_participant() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM chat_conversation_participants
    WHERE conversation_id = NEW.conversation_id AND user_id = NEW.sender_id
  ) THEN
    RAISE EXCEPTION 'Chat message sender must be a conversation participant' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_chat_message_participant
  BEFORE INSERT ON chat_messages
  FOR EACH ROW EXECUTE FUNCTION guard_chat_message_participant();

CREATE OR REPLACE FUNCTION guard_chat_attachment_consistency() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  msg_conv uuid;
BEGIN
  IF NEW.message_id IS NOT NULL THEN
    SELECT conversation_id INTO msg_conv FROM chat_messages WHERE id = NEW.message_id;
    IF msg_conv IS NULL OR msg_conv <> NEW.conversation_id THEN
      RAISE EXCEPTION 'Chat attachment message must belong to the same conversation' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_chat_attachment_consistency
  BEFORE INSERT OR UPDATE ON chat_message_attachments
  FOR EACH ROW EXECUTE FUNCTION guard_chat_attachment_consistency();

CREATE TRIGGER touch_updated_at
  BEFORE UPDATE ON chat_conversations
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE OR REPLACE FUNCTION guard_chat_message_content() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cur_body text;
  cur_deleted_at timestamptz;
BEGIN
  SELECT body, deleted_at INTO cur_body, cur_deleted_at FROM chat_messages WHERE id = NEW.id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF cur_deleted_at IS NULL AND btrim(cur_body) = '' AND NOT EXISTS (
    SELECT 1 FROM chat_message_attachments WHERE message_id = NEW.id
  ) THEN
    RAISE EXCEPTION 'Chat message body cannot be empty without confirmed attachments' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER trg_chat_message_content
  AFTER INSERT OR UPDATE ON chat_messages
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION guard_chat_message_content();

CREATE UNIQUE INDEX uq_system_background_job_request
  ON background_jobs (queue_prefix, kind, idempotency_key) WHERE owner_id IS NULL;

-- RES-185 notification schema

-- CreateEnum
CREATE TYPE "notification_type" AS ENUM ('OUTPUT_SHARED', 'REVISION_RELEASED', 'OUTPUT_LINKED', 'OPPORTUNITY_OPENED', 'SEMINAR_PUBLISHED', 'CHAT_MENTION', 'DIRECT_MESSAGE', 'GROUP_MEMBER_ADDED', 'GROUP_MEMBER_REMOVED', 'GROUP_OUTPUT_REQUESTED', 'GROUP_OUTPUT_ACCEPTED', 'GROUP_OUTPUT_REJECTED', 'APPLICATION_RECEIVED', 'APPLICATION_ACCEPTED', 'APPLICATION_DECLINED', 'APPLICATION_WITHDRAWN', 'OPPORTUNITY_EXPIRED', 'FOLLOW', 'CONVERSATION_PARTICIPANT_ADDED', 'FILE_ACCESS_REQUESTED', 'FILE_ACCESS_APPROVED', 'FILE_ACCESS_DECLINED', 'FILE_ACCESS_REVOKED', 'PROJECT_MEMBER_ADDED', 'PROJECT_MEMBER_REMOVED');

-- CreateEnum
CREATE TYPE "notification_subject_type" AS ENUM ('OUTPUT', 'GROUP', 'OPPORTUNITY', 'SEMINAR', 'MESSAGE', 'CONVERSATION', 'APPLICATION', 'RESEARCHER', 'PROJECT');

-- CreateEnum
CREATE TYPE "notification_channel" AS ENUM ('WEBSOCKET', 'FCM');

-- CreateEnum
CREATE TYPE "notification_delivery_status" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'FAILED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "push_platform" AS ENUM ('WEB', 'ANDROID', 'IOS');

-- CreateTable
CREATE TABLE "notification_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "event_key" VARCHAR(200) NOT NULL,
    "event_type" "notification_type" NOT NULL,
    "actor_id" UUID,
    "subject_type" "notification_subject_type" NOT NULL,
    "subject_id" UUID NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(6),

    CONSTRAINT "notification_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "recipient_id" UUID NOT NULL,
    "event_key" VARCHAR(200) NOT NULL,
    "event_type" "notification_type" NOT NULL,
    "actor_id" UUID,
    "subject_type" "notification_subject_type" NOT NULL,
    "subject_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "link" TEXT NOT NULL,
    "locale" VARCHAR(10) NOT NULL,
    "content_snapshot" JSONB NOT NULL,
    "read_at" TIMESTAMPTZ(6),
    "archived_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_deliveries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "notification_id" UUID NOT NULL,
    "channel" "notification_channel" NOT NULL,
    "device_id" UUID,
    "status" "notification_delivery_status" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_until" TIMESTAMPTZ(6),
    "provider_message_id" TEXT,
    "last_error" TEXT,
    "sent_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "push_devices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "token" VARCHAR(1024) NOT NULL,
    "platform" "push_platform" NOT NULL,
    "locale" VARCHAR(10) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "push_devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "user_id" UUID NOT NULL,
    "websocket_enabled" BOOLEAN NOT NULL DEFAULT true,
    "push_enabled" BOOLEAN NOT NULL DEFAULT true,
    "muted_types" "notification_type"[] NOT NULL DEFAULT ARRAY[]::"notification_type"[],
    "timezone" VARCHAR(100) NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    "locale" VARCHAR(10) NOT NULL DEFAULT 'en',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("user_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "notification_events_event_key_key" ON "notification_events"("event_key");

-- CreateIndex
CREATE INDEX "idx_notification_events_pending" ON "notification_events"("created_at", "id") WHERE (processed_at IS NULL);

-- CreateIndex
CREATE INDEX "notification_events_actor_id_idx" ON "notification_events"("actor_id");

-- CreateIndex
CREATE INDEX "idx_notifications_inbox" ON "notifications"("recipient_id", "created_at" DESC, "id" DESC) WHERE (archived_at IS NULL);

-- CreateIndex
CREATE INDEX "idx_notifications_unread" ON "notifications"("recipient_id") WHERE ((archived_at IS NULL) AND (read_at IS NULL));

-- CreateIndex
CREATE INDEX "notifications_actor_id_idx" ON "notifications"("actor_id");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_recipient_id_event_key_key" ON "notifications"("recipient_id", "event_key");

-- CreateIndex
CREATE INDEX "notification_deliveries_device_id_idx" ON "notification_deliveries"("device_id");

-- CreateIndex
CREATE INDEX "idx_notification_deliveries_ready" ON "notification_deliveries"("next_attempt_at", "id") WHERE (status = 'PENDING'::notification_delivery_status);

-- CreateIndex
CREATE INDEX "idx_notification_deliveries_lease" ON "notification_deliveries"("locked_until") WHERE (status = 'PROCESSING'::notification_delivery_status);

-- CreateIndex
CREATE UNIQUE INDEX "notification_deliveries_notification_id_channel_device_id_key" ON "notification_deliveries"("notification_id", "channel", "device_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_notification_delivery_without_device" ON "notification_deliveries"("notification_id", "channel") WHERE (device_id IS NULL);

-- CreateIndex
CREATE UNIQUE INDEX "push_devices_token_key" ON "push_devices"("token");

-- CreateIndex
CREATE INDEX "push_devices_user_id_is_active_idx" ON "push_devices"("user_id", "is_active");

-- AddForeignKey
ALTER TABLE "notification_events" ADD CONSTRAINT "notification_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notifications"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "push_devices"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "push_devices" ADD CONSTRAINT "push_devices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE notification_deliveries
  ADD CONSTRAINT ck_notification_delivery_attempts CHECK (attempts >= 0),
  ADD CONSTRAINT ck_notification_delivery_target CHECK ((channel = 'FCM') = (device_id IS NOT NULL));

ALTER TABLE push_devices
  ADD CONSTRAINT ck_push_devices_revoked_inactive CHECK (revoked_at IS NULL OR NOT is_active);

CREATE TYPE "study_mode" AS ENUM ('CHINH_QUY', 'TAI_CHUC', 'LIEN_THONG', 'TU_XA', 'KHAC');

CREATE TABLE "researcher_education" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE,
  "institution_id" uuid NOT NULL REFERENCES "institutions" ("id") ON DELETE RESTRICT,
  "start_month" integer NOT NULL CHECK ("start_month" BETWEEN 1 AND 12),
  "start_year" integer NOT NULL CHECK ("start_year" BETWEEN 1 AND 9999),
  "end_month" integer CHECK ("end_month" BETWEEN 1 AND 12),
  "end_year" integer CHECK ("end_year" BETWEEN 1 AND 9999),
  "is_current" boolean NOT NULL DEFAULT false,
  "field_of_study" varchar(255),
  "degree_level" "academic_degree" NOT NULL CHECK ("degree_level" <> 'NONE'),
  "study_mode" "study_mode" NOT NULL,
  "country_code" varchar(2) CHECK ("country_code" ~ '^[A-Z]{2}$'),
  "city_code" varchar(255),
  CONSTRAINT "researcher_education_period_check" CHECK (
    ("is_current" AND "end_year" IS NULL AND "end_month" IS NULL)
    OR (NOT "is_current" AND "end_year" IS NOT NULL AND "end_month" IS NOT NULL
      AND ("end_year", "end_month") >= ("start_year", "start_month"))
  ),
  CONSTRAINT "researcher_education_city_check" CHECK ("city_code" IS NULL OR "country_code" IS NOT NULL)
);

CREATE INDEX "idx_researcher_education_user" ON "researcher_education" ("user_id");
CREATE INDEX "idx_researcher_education_institution" ON "researcher_education" ("institution_id");

CREATE TYPE "assistant_role" AS ENUM ('user', 'assistant');
CREATE TYPE "assistant_message_status" AS ENUM ('streaming', 'complete', 'cancelled', 'failed');

CREATE TABLE "assistant_conversations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "title" varchar(200) NOT NULL CHECK (length(btrim("title")) > 0),
  "archived" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "idx_assistant_owner_history"
  ON "assistant_conversations" ("owner_id", "updated_at", "id");

CREATE TABLE "assistant_messages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "conversation_id" uuid NOT NULL REFERENCES "assistant_conversations"("id") ON DELETE CASCADE,
  -- User message and answer share a transaction timestamp. Use insertion order for replay.
  "position" bigserial NOT NULL,
  "role" assistant_role NOT NULL,
  "content" text NOT NULL,
  "status" assistant_message_status NOT NULL,
  "reply_to_id" uuid,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "uq_assistant_message_thread" UNIQUE ("conversation_id", "id"),
  CONSTRAINT "uq_assistant_message_order" UNIQUE ("conversation_id", "position"),
  CONSTRAINT "assistant_messages_conversation_id_reply_to_id_fkey"
    FOREIGN KEY ("conversation_id", "reply_to_id") REFERENCES "assistant_messages" ("conversation_id", "id"),
  CONSTRAINT "ck_assistant_message_role" CHECK (
    ("role" = 'user' AND "status" = 'complete' AND "reply_to_id" IS NULL)
    OR ("role" = 'assistant' AND "reply_to_id" IS NOT NULL AND "reply_to_id" <> "id")
  )
);
CREATE UNIQUE INDEX "uq_assistant_active_stream"
  ON "assistant_messages" ("conversation_id") WHERE "status" = 'streaming';

-- Deleting a transcript detaches its accounting records, retaining no text.
CREATE TABLE "assistant_usage" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "request_id" uuid NOT NULL,
  "message_id" uuid UNIQUE REFERENCES "assistant_messages"("id") ON DELETE SET NULL,
  "model" text NOT NULL,
  "input_tokens" integer CHECK ("input_tokens" >= 0),
  "output_tokens" integer CHECK ("output_tokens" >= 0),
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "uq_assistant_request" UNIQUE ("owner_id", "request_id")
);
CREATE INDEX "idx_assistant_usage_month" ON "assistant_usage" ("owner_id", "created_at");

COMMIT;

-- One current local-model vector per window. No copy of the source text.
CREATE TABLE article_pdf_embeddings (
    extraction_id uuid NOT NULL,
    page_number integer NOT NULL,
    chunk_no integer NOT NULL,
    window_start integer NOT NULL,
    index_version text NOT NULL,
    content_hash bytea NOT NULL,
    vector bytea,
    lease_token uuid,
    next_attempt_at timestamptz(6) NOT NULL DEFAULT now(),
    attempts integer NOT NULL DEFAULT 0,
    PRIMARY KEY (extraction_id, page_number, chunk_no, window_start),
    CONSTRAINT fk_article_pdf_embeddings_chunk FOREIGN KEY (extraction_id, page_number, chunk_no)
        REFERENCES article_full_text_chunks (extraction_id, page_number, chunk_no)
        ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT ck_pdf_embedding_window CHECK (window_start >= 1 AND attempts >= 0),
    CONSTRAINT ck_pdf_embedding_hash CHECK (octet_length(content_hash) = 32),
    CONSTRAINT ck_pdf_embedding_vector CHECK (
        vector IS NULL OR (octet_length(vector) = 4096 AND lease_token IS NULL)
    )
);
CREATE INDEX idx_pdf_embeddings_pending ON article_pdf_embeddings (next_attempt_at)
    WHERE vector IS NULL;
COMMENT ON TABLE article_pdf_embeddings IS 'Private derived search data. Recheck current release and file permissions before ranking. Never expose vectors in API responses.';

-- Private research workspaces of the assistant: pinned articles, notes and review runs.
CREATE TABLE assistant_workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title varchar(200) NOT NULL CHECK (length(btrim(title)) > 0),
  updated_at timestamptz(6) NOT NULL DEFAULT now()
);
CREATE INDEX idx_assistant_workspaces_owner ON assistant_workspaces(owner_id, updated_at, id);

-- Tombstones retain opaque IDs when a release is replaced or removed. Authorization
-- and the current revision are checked on each read, including report export.
CREATE TABLE assistant_pins (
  workspace_id uuid NOT NULL REFERENCES assistant_workspaces(id) ON DELETE CASCADE,
  output_id uuid NOT NULL,
  revision_id uuid NOT NULL,
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, output_id)
);
CREATE TABLE assistant_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES assistant_workspaces(id) ON DELETE CASCADE,
  output_id uuid,
  file_id uuid,
  extraction uuid,
  stamp char(32),
  page integer,
  text varchar(4000) NOT NULL CHECK (length(btrim(text)) > 0),
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id, output_id) REFERENCES assistant_pins(workspace_id, output_id) ON DELETE CASCADE,
  CHECK ((page IS NULL AND file_id IS NULL AND extraction IS NULL AND stamp IS NULL)
    OR (page IS NOT NULL AND page > 0 AND output_id IS NOT NULL AND file_id IS NOT NULL AND extraction IS NOT NULL AND stamp IS NOT NULL))
);
CREATE INDEX assistant_notes_workspace_id_output_id_idx ON assistant_notes(workspace_id,output_id);

-- Store verified paraphrases and source fingerprints only. No raw passages.
CREATE TABLE assistant_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES assistant_workspaces(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  question varchar(2000) NOT NULL CHECK (length(btrim(question)) > 0),
  locale varchar(8) NOT NULL CHECK (locale IN ('vi','en')),
  status varchar(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','complete','failed','cancelled','unavailable')),
  version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
  state jsonb NOT NULL CHECK (jsonb_typeof(state) = 'object'),
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  updated_at timestamptz(6) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX assistant_runs_workspace_id_request_id_key ON assistant_runs(workspace_id,request_id);
CREATE INDEX assistant_runs_workspace_id_created_at_idx ON assistant_runs(workspace_id,created_at);
