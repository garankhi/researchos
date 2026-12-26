-- Extend the permitted use of indexed passages without reindexing files.
BEGIN;
SET LOCAL lock_timeout = '5s';
COMMENT ON TABLE "article_full_text_extractions" IS 'One extraction of a stored Article PDF per extractor version. Use for search indexing and user-requested Assistant analysis of selected PDFs only. Check current revision and file access before sharing bounded passages with the configured model. Never return raw extracted text via the API.';
COMMIT;
