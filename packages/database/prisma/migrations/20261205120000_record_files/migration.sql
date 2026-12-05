-- A research record can carry an attached file.
--
-- A record is a FINDING, and its evidence may be a document. Until now
-- only `research_outputs` could hold files: `output_files` requires an
-- `output_id`, and the Article PDF upload flow ends in `output_files`.
-- The two tables below give a finding the same capability.
--
-- `record_files` is the durable record of an uploaded document: the
-- payload is written once, and only its visibility and availability may
-- change afterwards. `record_creation_uploads` is the owner-scoped
-- temporary session that ends when the verified object is consumed into a
-- `record_files` row.
--
-- No enum value is added here: `visibility_level` already has the three
-- tiers the platform models, and a record file may never be broader than
-- the record that carries it.

BEGIN;

CREATE TABLE record_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  record_id uuid NOT NULL REFERENCES research_records(id) ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE,
  uploaded_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE,
  storage_key text NOT NULL UNIQUE,
  file_name text NOT NULL,
  mime_type varchar(100) NOT NULL,
  size_bytes bigint NOT NULL,
  sha256 varchar(64) NOT NULL,
  visibility visibility_level NOT NULL DEFAULT 'PRIVATE',
  access_group_id uuid REFERENCES research_groups(id) ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE,
  is_available boolean NOT NULL DEFAULT true,
  uploaded_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT ck_record_file_size CHECK (size_bytes > 0),
  CONSTRAINT ck_record_file_sha256 CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ck_record_file_access_scope CHECK (
    (visibility = 'RESEARCH_GROUP' AND access_group_id IS NOT NULL)
    OR (visibility = 'FPTU_COMMUNITY')
    OR (visibility = 'PRIVATE' AND access_group_id IS NULL)
  )
);

CREATE TABLE record_creation_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE,
  storage_key text NOT NULL UNIQUE,
  file_name varchar(255) NOT NULL,
  mime_type varchar(100) NOT NULL,
  size_bytes bigint NOT NULL,
  sha256 varchar(64) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at timestamptz NOT NULL,
  verified_at timestamptz,
  consumed_at timestamptz,
  consumed_file_id uuid UNIQUE REFERENCES record_files(id) ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE,
  storage_deleted_at timestamptz,
  CONSTRAINT ck_record_creation_upload CHECK (
    length(btrim(file_name)) > 0 AND size_bytes > 0 AND sha256 ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT ck_record_creation_upload_expiry CHECK (expires_at > created_at),
  CONSTRAINT ck_record_creation_upload_consumption CHECK (
    (consumed_at IS NULL AND consumed_file_id IS NULL) OR
    (consumed_at IS NOT NULL AND consumed_file_id IS NOT NULL
      AND verified_at IS NOT NULL AND storage_deleted_at IS NULL)
  )
);

COMMENT ON TABLE record_files IS 'Immutable payload metadata of the documents attached to a finding. A record is a FINDING, so its files are the evidence behind it: the uploaded object is written once, and only its visibility and availability may change afterwards. The visibility of a file may never be broader than the visibility of the record that carries it, and the API enforces that rule because the database cannot compare two columns of two rows.';

COMMENT ON TABLE record_creation_uploads IS 'Owner-scoped temporary evidence document. Consumption links the verified object to its durable record_files row. Cleanup deletes only expired unconsumed objects.';

-- The attachments of one finding: the reader opens a record and lists the
-- documents that stand behind it.
CREATE INDEX record_files_record_id_idx ON record_files(record_id);

-- The files a researcher uploaded themselves, for the owner's own view.
CREATE INDEX record_files_uploaded_by_idx ON record_files(uploaded_by);

CREATE INDEX idx_record_creation_uploads_cleanup ON record_creation_uploads(expires_at, id)
 WHERE consumed_at IS NULL AND storage_deleted_at IS NULL;

COMMIT;
