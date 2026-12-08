-- The validations a record carries.
--
-- A record could be moved to VALIDATED, but nothing said WHO checked it,
-- what kind of check it was, or what the check looked at. A validation
-- that names nobody carries no trust, so the act of validating becomes
-- a record of its own:
--
--   record_validations (record_id, validator_id, validation_type)
--
-- One row is one assertion: "I checked this record, this way". The
-- triple is unique, so the same person cannot check the same record
-- twice in the same way - a second peer review by the same peer is not
-- a second opinion.
--
-- The evidence in this table is NOT the record's own `evidence` column.
-- That column is an attribute of the record and says what backs the
-- claim. This evidence proves the validation ACT itself: what the
-- validator actually looked at when they checked it.
--
-- The owner is NOT excluded from validating their own record. Whether
-- that is allowed is a question of authority, not of identity: a
-- supervisor who owns their own record may validate it, because they
-- hold the authority the kind of check asks for. The row records who
-- validated, so a reader can see the check was self-attested.
--
-- The migration is written so that running it twice is a no-op.

-- ---------------------------------------------------------------------------
-- 1. The vocabulary of a kind of check.
-- ---------------------------------------------------------------------------

CREATE TYPE validation_type AS ENUM (
  'SUPERVISOR',
  'PEER_REVIEW',
  'REPLICATION',
  'DATA_CHECK',
  'METHOD_REVIEW'
);

-- ---------------------------------------------------------------------------
-- 2. The validations of a record.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS record_validations (
  id uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  record_id uuid NOT NULL,
  validator_id uuid NOT NULL,
  validation_type validation_type NOT NULL,
  evidence text,
  note text,
  created_at timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT uq_record_validation UNIQUE (record_id, validator_id, validation_type),
  CONSTRAINT ck_record_validation_evidence CHECK (evidence IS NULL OR length(btrim(evidence)) > 0),
  CONSTRAINT ck_record_validation_note CHECK (note IS NULL OR length(btrim(note)) > 0)
);

COMMENT ON TABLE record_validations IS 'The validations a record carries. A validation is an ACT somebody performs: the row says who checked the record, what kind of check it was, and what the check looked at. It is a separate table rather than columns on the record because a record may be validated more than once - by a supervisor, then by a peer who re-ran the method - and each of those is its own assertion with its own evidence. The evidence here is NOT the record evidence column: that column is an attribute of the record and says what backs the claim, while this evidence proves the validation act itself. The validator may be the owner of the record - whether that is allowed is a question of authority, decided by can_validate_record, not by this table - and the row records who validated, so a reader can see the check was self-attested. A validation grants no access: the record keeps its own audience.';

COMMENT ON COLUMN record_validations.validator_id IS 'Who performed the validation. The validator is the session holder, never a value from the request body. The same person may not validate the same record twice in the same way: uq_record_validation makes the assertion unique.';

COMMENT ON COLUMN record_validations.validation_type IS 'What kind of check it was. SUPERVISOR is an authority claim and needs the group lead, the project lead or an admin; PEER_REVIEW, REPLICATION, DATA_CHECK and METHOD_REVIEW are expertise claims and any researcher who may read the record may perform them. There is no AI-scored value: a machine-proposed relation is not a validation and lives in knowledge_graph_edges instead.';

COMMENT ON COLUMN record_validations.evidence IS 'What the validation looked at - the proof that the check was actually performed. This is NOT the record evidence attribute, which says what backs the claim. An empty evidence is not stored.';

COMMENT ON COLUMN record_validations.note IS 'The validator comment, in their own words. Optional, but an empty note is not stored.';

-- The reader follows the validations out of the record, and the
-- validator's own list of the records they checked is read the other way.
CREATE INDEX IF NOT EXISTS idx_record_validations_record ON record_validations (record_id);

CREATE INDEX IF NOT EXISTS idx_record_validations_validator ON record_validations (validator_id);

-- ---------------------------------------------------------------------------
-- 3. The foreign keys.
--
-- A record may not outlive its validations: deleting the record drops
-- them, because a validation of a record that no longer exists is a
-- claim about nothing. The validator may be gone; the validation itself
-- stays, because a record that was checked by somebody who has since
-- left FPTU is still a record that was checked.
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'record_validations_record_id_fkey'
  ) THEN
    ALTER TABLE record_validations
      ADD CONSTRAINT record_validations_record_id_fkey
      FOREIGN KEY (record_id) REFERENCES research_records (id)
      ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'record_validations_validator_id_fkey'
  ) THEN
    ALTER TABLE record_validations
      ADD CONSTRAINT record_validations_validator_id_fkey
      FOREIGN KEY (validator_id) REFERENCES users (id)
      ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Who may perform a validation of a given kind.
--
-- Validation is an act somebody performs, so the question is not "is
-- this your record" but "do you hold the authority this kind of check
-- asks for". The two are separate: a supervisor who owns their own
-- record may validate it, because they hold the authority; a peer may
-- not validate a record they cannot read, because then they are not
-- checking anything.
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
-- ---------------------------------------------------------------------------

-- Who may read a record.
--
-- The audience of a record decides its reach, and the reach is the same
-- one the API applies: the owner alone for a private record, the members
-- of the record's group and project for a group record, and every active
-- researcher for a community record.
--
-- A validation is performed ON a record, so the validator has to be able
-- to read it - a validation of a record nobody can read is a claim about
-- nothing that anybody could check.
CREATE OR REPLACE FUNCTION can_read_record(actor uuid, target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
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

CREATE OR REPLACE FUNCTION can_validate_record(actor uuid, target uuid, kind validation_type) RETURNS boolean LANGUAGE sql STABLE AS $$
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
