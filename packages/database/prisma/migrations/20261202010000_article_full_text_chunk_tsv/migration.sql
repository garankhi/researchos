-- Stored search vector of each Article PDF chunk (RES-180).
-- The expression index on to_tsvector('simple', content) holds no word
-- positions, so every phrase query re-parsed the text of each candidate
-- chunk. A stored vector keeps the positions on the row: the phrase check
-- reads them instead of parsing again, and search_doc is built from them.
--
-- Adding a stored generated column rewrites the table under an ACCESS
-- EXCLUSIVE lock; run it in a maintenance window on a large table.
BEGIN;

-- Dropped first: the rewrite below rebuilds every index of the table, and
-- this one is replaced anyway.
DROP INDEX idx_full_text_chunk_fts;

ALTER TABLE "article_full_text_chunks"
  ADD COLUMN "content_tsv" tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED;

COMMENT ON COLUMN "article_full_text_chunks"."content_tsv" IS 'The ''simple'' search vector of the chunk, with positions. Generated from content.';

CREATE INDEX idx_full_text_chunk_tsv ON article_full_text_chunks USING gin(content_tsv);

CREATE OR REPLACE FUNCTION article_full_text_search_doc(extraction uuid) RETURNS tsvector LANGUAGE plpgsql AS $$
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

COMMIT;
