-- File-wide search document of an Article PDF (RES-180).
-- search_doc holds every distinct 'simple' lexeme of the searchable snapshot,
-- without positions, so a query can match words that sit on different pages.
-- A trigger keeps it in step with the snapshot; the worker is unchanged.
BEGIN;

ALTER TABLE "article_full_text_extractions" ADD COLUMN "search_doc" tsvector;

COMMENT ON COLUMN "article_full_text_extractions"."search_doc" IS 'Distinct lexemes of every chunk, without positions. NULL when not searchable, when the snapshot has no chunks, or when it exceeds the tsvector size limit; search then falls back to the chunks.';

-- The lexemes of one extraction's chunks. A document whose lexemes exceed
-- the 1 MB tsvector limit gets NULL instead of failing the publish.
CREATE FUNCTION article_full_text_search_doc(extraction uuid) RETURNS tsvector LANGUAGE plpgsql AS $$
DECLARE doc tsvector;
BEGIN
 BEGIN
  SELECT array_to_tsvector(array_agg(DISTINCT t.lexeme)) INTO doc
    FROM article_full_text_chunks c, unnest(to_tsvector('simple', c.content)) t
   WHERE c.extraction_id = extraction;
 EXCEPTION WHEN program_limit_exceeded THEN
  RETURN NULL;
 END;
 RETURN doc;
END $$;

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

-- Backfill the snapshots that are already searchable, keeping updated_at.
ALTER TABLE "article_full_text_extractions" DISABLE TRIGGER touch_updated_at;
UPDATE "article_full_text_extractions" SET search_doc = article_full_text_search_doc(id)
 WHERE status IN ('INDEXED','PARTIAL');
ALTER TABLE "article_full_text_extractions" ENABLE TRIGGER touch_updated_at;

CREATE INDEX idx_full_text_search_doc ON article_full_text_extractions USING gin(search_doc);

COMMIT;
