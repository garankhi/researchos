-- RES-180 AC7: corpus for measuring Article full-text search.
--
-- Run by hand on an EMPTY scratch database built from ResearchOS.sql, never
-- on a shared one:
--
--   createdb res180_bench
--   psql -d res180_bench -f docs/database/ResearchOS.sql
--   psql -d res180_bench -v chunks=50000 -f docs/database/search-full-text-bench.sql
--
-- `chunks` sets the corpus size (50000 is the D7 target, 200000 the stress
-- run). One Article holds ~25 chunks on average, so 50000 gives ~2000
-- Articles. The data is deterministic (setseed).
--
-- Shape (D7):
-- - one owner, one reader (`bbbbbbbb-…-0002`) who can open most files but is
--   denied every PRIVATE file;
-- - every Article has one PDF, 20% of them PRIVATE; every 10th Article also
--   has a second, PRIVATE PDF, so the reader is denied often;
-- - skewed files: the first 20 files hold 20% of all chunks (~500 each);
-- - 1% of chunks are close to 20000 characters, the rest ~300 words;
-- - words follow a log-uniform law over 50000 words (`w1` is in nearly every
--   chunk, `w40000` is rare);
-- - `raremarker` is in 5 chunks only;
-- - `pa` and `pb` are each in ~half the chunks but adjacent ("pa pb") in 10.
--
-- Queries to time as the reader: `raremarker` (rare word), `w1` (common
-- word), `"pa pb"` (common phrase that rarely matches), `w1 w2`.

\set ON_ERROR_STOP on
\if :{?chunks}
\else
  \set chunks 50000
\endif

SELECT setseed(0.180);

BEGIN;

INSERT INTO users (id, user_type, email, full_name, department_unit) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'FACULTY', 'bench-owner@example.invalid', 'Bench Owner', 'Bench'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'FACULTY', 'bench-reader@example.invalid', 'Bench Reader', 'Bench');

CREATE TEMP TABLE bench_article AS
SELECT
  n,
  (md5('article-' || n))::uuid AS output_id,
  (md5('revision-' || n))::uuid AS revision_id
FROM generate_series(1, greatest(:chunks / 25, 1)) AS n;

CREATE TEMP TABLE bench_file AS
SELECT
  row_number() OVER (ORDER BY a.n, k.k) AS fn,
  a.output_id,
  a.revision_id,
  (md5('file-' || a.n || '-' || k.k))::uuid AS file_id,
  (md5('extraction-' || a.n || '-' || k.k))::uuid AS extraction_id,
  (md5('job-' || a.n || '-' || k.k))::uuid AS job_id,
  CASE WHEN k.k = 2 OR a.n % 5 = 0 THEN 'PRIVATE' ELSE 'FPTU_COMMUNITY' END AS visibility
FROM bench_article a
CROSS JOIN LATERAL generate_series(1, CASE WHEN a.n % 10 = 0 THEN 2 ELSE 1 END) AS k(k);

INSERT INTO research_outputs (id, owner_id, created_by, audience)
SELECT output_id, 'aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'FPTU_COMMUNITY'
FROM bench_article;

INSERT INTO output_files
  (id, output_id, uploaded_by, storage_key, file_name, mime_type, size_bytes, sha256, visibility)
SELECT file_id, output_id, 'aaaaaaaa-0000-4000-8000-000000000001', file_id::text, 'bench.pdf',
       'application/pdf', 10, repeat('a', 64), visibility::visibility_level
FROM bench_file;

INSERT INTO output_revisions (id, output_id, revision_no, title, abstract, created_by)
SELECT revision_id, output_id, 1, 'Bench article ' || n,
       'Abstract of bench article ' || n || CASE WHEN n % 50 = 0 THEN ' w1' ELSE '' END,
       'aaaaaaaa-0000-4000-8000-000000000001'
FROM bench_article;

INSERT INTO output_revision_files (output_id, revision_id, file_id)
SELECT output_id, revision_id, file_id FROM bench_file;

UPDATE output_revisions r
SET released_at = now(), released_by = 'aaaaaaaa-0000-4000-8000-000000000001'
FROM bench_article a WHERE r.id = a.revision_id;

UPDATE research_outputs o
SET current_release_id = a.revision_id, sharing_status = 'SHARED', first_shared_at = now()
FROM bench_article a WHERE o.id = a.output_id;

INSERT INTO background_jobs (id, owner_id, kind, idempotency_key, payload, status)
SELECT job_id, 'aaaaaaaa-0000-4000-8000-000000000001', 'article-full-text-v1', job_id::text, '{}', 'COMPLETED'
FROM bench_file;

INSERT INTO article_full_text_extractions (id, file_id, extractor_version, extractor_rank, job_id)
SELECT extraction_id, file_id, 'bench-v1', 1, job_id FROM bench_file;

-- Chunk g goes to one of the 20 heavy files for the first 20% of chunks,
-- otherwise round-robin over all files.
CREATE TEMP TABLE bench_chunk AS
SELECT
  g,
  CASE WHEN g <= :chunks / 5 THEN (g % 20) + 1
       ELSE (g % (SELECT count(*) FROM bench_file)) + 1 END AS fn,
  CASE WHEN g % 100 = 0 THEN 3800 ELSE 300 END AS words
FROM generate_series(1, :chunks) AS g;

INSERT INTO article_full_text_chunks (extraction_id, page_number, chunk_no, text_source, content)
SELECT
  f.extraction_id,
  -- two chunks per page on even files, one on odd ones
  CASE WHEN f.fn % 2 = 0 THEN (o.ord + 1) / 2 ELSE o.ord END,
  o.ord,
  'embedded',
  CASE WHEN random() < 0.5 THEN 'pb ' ELSE '' END
  || (SELECT string_agg('w' || floor(exp(random() * ln(50000)))::int, ' ')
      FROM generate_series(1, c.words) WHERE c.g IS NOT NULL)
  || CASE WHEN random() < 0.5 THEN ' pa' ELSE '' END
  || CASE WHEN c.g IN (7, 1013, 20011, 33331, 49999) THEN ' raremarker' ELSE '' END
  || CASE WHEN c.g % (:chunks / 10) = 3 THEN ' pa pb' ELSE '' END
FROM (
  SELECT c.*, row_number() OVER (PARTITION BY c.fn ORDER BY c.g)::int AS ord
  FROM bench_chunk c
) o
JOIN bench_chunk c ON c.g = o.g
JOIN bench_file f ON f.fn = o.fn;

-- Publishing fires the trigger that builds search_doc (D1).
UPDATE article_full_text_extractions
SET status = 'INDEXED', indexed_at = clock_timestamp()
WHERE extractor_version = 'bench-v1';

COMMIT;

-- Outside the transaction: VACUUM sets the visibility map and flushes the
-- GIN pending list, so the timings reflect a settled table, as in production.
VACUUM ANALYZE;

SELECT
  (SELECT count(*) FROM bench_article) AS articles,
  (SELECT count(*) FROM bench_file) AS files,
  (SELECT count(*) FROM bench_file WHERE visibility = 'PRIVATE') AS private_files,
  (SELECT count(*) FROM article_full_text_chunks) AS chunks,
  (SELECT count(*) FROM article_full_text_extractions WHERE search_doc IS NULL) AS without_search_doc,
  (SELECT max(length(content)) FROM article_full_text_chunks) AS longest_chunk;
