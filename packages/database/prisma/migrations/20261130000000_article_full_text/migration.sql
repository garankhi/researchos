-- Full-text index of verified Article PDFs.
-- The (file_id) index is built without CONCURRENTLY: output_revision_files is
-- still small, and the migration stays in one transaction.
BEGIN;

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
  "indexed_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  "updated_at" timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CONSTRAINT "ck_full_text_extractor" CHECK (length(btrim(extractor_version)) > 0 AND extractor_rank > 0),
  CONSTRAINT "ck_full_text_attempts" CHECK (attempts BETWEEN 0 AND 3),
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
  PRIMARY KEY ("extraction_id", "page_number", "chunk_no"),
  CONSTRAINT "ck_full_text_chunk_position" CHECK (page_number >= 1 AND chunk_no >= 1),
  CONSTRAINT "ck_full_text_chunk_content" CHECK (char_length(content) BETWEEN 1 AND 20000)
);

CREATE UNIQUE INDEX "uq_full_text_file_version" ON "article_full_text_extractions" ("file_id", "extractor_version");

CREATE INDEX "output_revision_files_file_id_idx" ON "output_revision_files" ("file_id");

COMMENT ON TABLE "article_full_text_extractions" IS 'One text extraction of a stored Article PDF per extractor version. The text is for search indexing only and is never returned by the API.';

ALTER TABLE "article_full_text_extractions" ADD FOREIGN KEY ("file_id") REFERENCES "output_files" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "article_full_text_extractions" ADD FOREIGN KEY ("job_id") REFERENCES "background_jobs" ("id") ON DELETE CASCADE ON UPDATE NO ACTION DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "article_full_text_chunks" ADD FOREIGN KEY ("extraction_id") REFERENCES "article_full_text_extractions" ("id") ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;

CREATE UNIQUE INDEX uq_full_text_searchable ON article_full_text_extractions(file_id) WHERE status IN ('INDEXED','PARTIAL');
CREATE INDEX idx_full_text_chunk_fts ON article_full_text_chunks USING gin(to_tsvector('simple', content));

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

COMMIT;
