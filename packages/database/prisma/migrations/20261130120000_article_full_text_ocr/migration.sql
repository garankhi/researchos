-- OCR extractor for Article PDFs.
-- Only the OCR extractor writes PARTIAL records, so no stored row can break the
-- new reason list.
BEGIN;

ALTER TABLE "article_full_text_extractions"
  ADD COLUMN "reprocess_count" smallint NOT NULL DEFAULT 0,
  ADD CONSTRAINT "ck_full_text_reprocess_count" CHECK (reprocess_count BETWEEN 0 AND 3),
  ADD CONSTRAINT "ck_full_text_partial_reason" CHECK (partial_reason IN ('ocr_unavailable','ocr_page_failed','ocr_page_limit'));

COMMIT;
