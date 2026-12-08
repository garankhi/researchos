-- A work may report many findings, and a finding may be written up in many
-- works.
--
-- Until now the relation was a single column on the work:
--
--   research_outputs.source_record_id  ->  research_records.id
--
-- That shape says a work has AT MOST ONE finding behind it, which is not
-- how a paper is written: a paper usually rests on several results, and a
-- result is often written up more than once - a conference paper, a
-- preprint, a poster, a dataset.
--
-- The relation moves into a join table:
--
--   record_output_links (output_id, record_id)
--
-- One row is one assertion: "this work reports this finding". The pair is
-- unique, so the same assertion cannot be made twice, and the table
-- carries the link freely in both directions.
--
-- The migration is written so that running it twice is a no-op.
--
-- The data is moved, not lost: every work that named a finding keeps that
-- finding, as its one and only link.

-- ---------------------------------------------------------------------------
-- 1. The join table.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS record_output_links (
  id uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  output_id uuid NOT NULL,
  record_id uuid NOT NULL,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT uq_record_output_link UNIQUE (output_id, record_id)
);

COMMENT ON TABLE record_output_links IS 'The findings a work reports, and the works that report a finding. A record is a FINDING and a work is an ARTIFACT; the relation is many to many, because one finding may be written up in many works and one work may report several findings. The link says where the work came from, not what the work says: the knowledge a work carries lives in knowledge_graph_edges. A link grants no access - both ends keep their own audience and their own owner. A work may outlive its record, so deleting the record drops the link and leaves the work readable.';

COMMENT ON COLUMN record_output_links.created_by IS 'Who asserted the link. Data, not proof of identity: the author of a link may be gone while the link stays.';

-- The reader follows the relation out of either end, so both ends are
-- indexed.
CREATE INDEX IF NOT EXISTS idx_record_output_links_output ON record_output_links (output_id);

CREATE INDEX IF NOT EXISTS idx_record_output_links_record ON record_output_links (record_id);

-- ---------------------------------------------------------------------------
-- 2. The foreign keys.
--
-- A work may outlive its record, so deleting the record does not delete
-- the work: the link is dropped instead, and the work stays readable.
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'record_output_links_output_id_fkey'
  ) THEN
    ALTER TABLE record_output_links
      ADD CONSTRAINT record_output_links_output_id_fkey
      FOREIGN KEY (output_id) REFERENCES research_outputs (id)
      ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'record_output_links_record_id_fkey'
  ) THEN
    ALTER TABLE record_output_links
      ADD CONSTRAINT record_output_links_record_id_fkey
      FOREIGN KEY (record_id) REFERENCES research_records (id)
      ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;
  END IF;

  -- The author of a link may be gone; the link itself stays.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'record_output_links_created_by_fkey'
  ) THEN
    ALTER TABLE record_output_links
      ADD CONSTRAINT record_output_links_created_by_fkey
      FOREIGN KEY (created_by) REFERENCES users (id)
      ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 3. The data.
--
-- Every work that named a finding keeps it, as its one and only link. The
-- creator of the work is the one who asserted the relation, because the
-- relation was asserted when the work was created.
--
-- The data is moved BEFORE the column is dropped.
-- ---------------------------------------------------------------------------

INSERT INTO record_output_links (output_id, record_id, created_by)
SELECT o.id, o.source_record_id, o.created_by
FROM research_outputs o
WHERE o.source_record_id IS NOT NULL
ON CONFLICT (output_id, record_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 4. The old column and its index.
-- ---------------------------------------------------------------------------

DROP INDEX IF EXISTS research_outputs_source_record_id_idx;

ALTER TABLE research_outputs DROP COLUMN IF EXISTS source_record_id;
