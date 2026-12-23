-- The figures an author uploads for a published article (RES-229).
--
-- A figure is not an `output_files` row. Those rows are the documents of a
-- work: the access requests, the full-text index and the download button all
-- read them, and none of those rules apply to a picture. A figure has one
-- rule of its own: whoever may view the work may view its figures.
--
-- Two objects stand behind each row: the image itself and the thumbnail the
-- cards show, so that a list of works never loads the full images.

BEGIN;

CREATE TABLE output_figures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  output_id uuid NOT NULL REFERENCES research_outputs(id) ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE,
  uploaded_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE,
  storage_key text NOT NULL UNIQUE,
  thumbnail_storage_key text NOT NULL UNIQUE,
  caption varchar(1000),
  size_bytes integer NOT NULL,
  width integer NOT NULL,
  height integer NOT NULL,
  uploaded_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT ck_output_figure_size CHECK (size_bytes BETWEEN 1 AND 20971520),
  CONSTRAINT ck_output_figure_dimensions CHECK (width > 0 AND height > 0),
  CONSTRAINT ck_output_figure_caption CHECK (caption IS NULL OR length(btrim(caption)) > 0)
);

COMMENT ON TABLE output_figures IS 'Images an author uploads for a published article. Whoever may view the work may view its figures, even when the PDF of the work is private. The API limits each work to 20 figures under a lock on the output row.';

-- The figures of a work, in the order they were uploaded.
CREATE INDEX idx_output_figures_output ON output_figures(output_id, uploaded_at, id);
CREATE INDEX idx_output_figures_uploaded_by ON output_figures(uploaded_by);

COMMIT;
