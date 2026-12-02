-- The file-wide search document of an Article PDF (RES-180): the trigger that
-- builds article_full_text_extractions.search_doc and its GIN index.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.assert_true(ok boolean, message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'Assertion failed: %',message; END IF; END $$;

DO $$
DECLARE
 u uuid=gen_random_uuid(); work uuid=gen_random_uuid(); r1 uuid=gen_random_uuid();
 file1 uuid=gen_random_uuid(); file2 uuid=gen_random_uuid();
 job1 uuid=gen_random_uuid(); job2 uuid=gen_random_uuid(); job3 uuid=gen_random_uuid();
 e1 uuid=gen_random_uuid(); e2 uuid=gen_random_uuid(); big uuid=gen_random_uuid();
 doc tsvector; definition text; valid boolean;
BEGIN
 INSERT INTO users(id,user_type,email,full_name,department_unit)
 VALUES(u,'FACULTY','search-doc@test.invalid','Search Doc Tester','FPTU');
 INSERT INTO research_outputs(id,sharing_status,owner_id,created_by) VALUES(work,'DRAFT',u,u);
 INSERT INTO output_revisions(id,output_id,revision_no,title,abstract,created_by)
 VALUES(r1,work,1,'Search doc work','Abstract.',u);
 INSERT INTO output_files(id,output_id,uploaded_by,storage_key,file_name,mime_type,size_bytes,sha256) VALUES
 (file1,work,u,'search-doc/1','one.pdf','application/pdf',10,repeat('c',64)),
 (file2,work,u,'search-doc/2','two.pdf','application/pdf',10,repeat('d',64));
 INSERT INTO output_revision_files(output_id,revision_id,file_id) VALUES(work,r1,file1),(work,r1,file2);
 INSERT INTO background_jobs(id,owner_id,kind,idempotency_key,payload)
 SELECT j,u,'article-full-text-v1',j::text,'{}'::jsonb FROM unnest(ARRAY[job1,job2,job3]) j;
 INSERT INTO article_full_text_extractions(id,file_id,extractor_version,extractor_rank,job_id)
 VALUES(e1,file1,'pdfjs-1',1,job1),(big,file2,'pdfjs-1',1,job2);

 -- Not searchable yet: no document, even with chunks in place.
 INSERT INTO article_full_text_chunks(extraction_id,page_number,chunk_no,text_source,content) VALUES
 (e1,2,1,'embedded','Alpha shared Nghiên'),(e1,2,2,'embedded','shared alpha'),(e1,9,1,'ocr','Beta cứu');
 UPDATE article_full_text_extractions SET status='PROCESSING',attempts=1 WHERE id=e1;
 PERFORM pg_temp.assert_true((SELECT search_doc IS NULL FROM article_full_text_extractions WHERE id=e1),'a processing extraction has no document');
 PERFORM pg_temp.assert_true(NOT EXISTS(SELECT 1 FROM article_full_text_chunk_matches(websearch_to_tsquery('simple','"alpha shared"')) m WHERE m=e1),'a processing extraction has no chunk match');

 -- Publishing builds the document from every chunk: distinct lexemes, no positions.
 UPDATE article_full_text_extractions SET status='INDEXED',indexed_at=clock_timestamp() WHERE id=e1;
 SELECT search_doc INTO doc FROM article_full_text_extractions WHERE id=e1;
 PERFORM pg_temp.assert_true(doc = 'alpha beta cứu nghiên shared'::tsvector,format('the document holds each lexeme once: %s',doc));
 PERFORM pg_temp.assert_true(doc = strip(doc),'the document keeps no positions');
 PERFORM pg_temp.assert_true(doc @@ websearch_to_tsquery('simple','alpha beta'),'words on different pages match the file');
 PERFORM pg_temp.assert_true(NOT doc @@ websearch_to_tsquery('simple','alpha -beta'),'an exclusion applies to the whole file');

 -- Other updates keep the document; so does PARTIAL with the same indexed_at.
 INSERT INTO article_full_text_chunks VALUES(e1,10,1,'embedded','gamma');
 UPDATE article_full_text_extractions SET attempts=2 WHERE id=e1;
 UPDATE article_full_text_extractions SET status='PARTIAL',partial_reason='ocr_page_failed' WHERE id=e1;
 PERFORM pg_temp.assert_true((SELECT search_doc=doc FROM article_full_text_extractions WHERE id=e1),'a change without a new snapshot keeps the document');
 -- A phrase is matched on one chunk, with the positions of the stored vector.
 PERFORM pg_temp.assert_true(EXISTS(SELECT 1 FROM article_full_text_chunk_matches(websearch_to_tsquery('simple','"alpha shared"')) m WHERE m=e1),'a phrase inside one chunk matches');
 PERFORM pg_temp.assert_true(NOT EXISTS(SELECT 1 FROM article_full_text_chunk_matches(websearch_to_tsquery('simple','"nghiên shared"')) m WHERE m=e1),'a phrase across two chunks does not match');
 PERFORM pg_temp.assert_true((SELECT count(*) FROM article_full_text_chunk_matches(websearch_to_tsquery('simple','alpha')) m WHERE m=e1)=1,'an extraction is listed once');
 PERFORM pg_temp.assert_true(current_setting('enable_seqscan')='on','the planner setting stays inside the function');

 -- Replacing the snapshot and setting a new indexed_at rebuilds it.
 DELETE FROM article_full_text_chunks WHERE extraction_id=e1;
 INSERT INTO article_full_text_chunks VALUES(e1,1,1,'ocr','delta replaced');
 UPDATE article_full_text_extractions SET indexed_at=clock_timestamp() WHERE id=e1;
 PERFORM pg_temp.assert_true((SELECT search_doc='delta replaced'::tsvector FROM article_full_text_extractions WHERE id=e1),'a new indexed_at rebuilds the document');

 -- Leaving the searchable states clears it.
 UPDATE article_full_text_extractions SET status='SUPERSEDED',partial_reason=NULL,indexed_at=NULL WHERE id=e1;
 PERFORM pg_temp.assert_true((SELECT search_doc IS NULL FROM article_full_text_extractions WHERE id=e1),'a superseded extraction has no document');

 -- A searchable snapshot without chunks gets NULL, not an empty document.
 INSERT INTO article_full_text_extractions(id,file_id,extractor_version,extractor_rank,job_id)
 VALUES(e2,file1,'next-1',2,job3);
 UPDATE article_full_text_extractions SET status='INDEXED',indexed_at=clock_timestamp() WHERE id=e2;
 PERFORM pg_temp.assert_true((SELECT search_doc IS NULL FROM article_full_text_extractions WHERE id=e2),'a snapshot without chunks has no document');

 -- Removing the file invalidates the extraction and clears the document.
 INSERT INTO article_full_text_chunks VALUES(e2,1,1,'embedded','epsilon');
 UPDATE article_full_text_extractions SET indexed_at=clock_timestamp() WHERE id=e2;
 PERFORM pg_temp.assert_true((SELECT search_doc='epsilon'::tsvector FROM article_full_text_extractions WHERE id=e2),'the second version is indexed');
 UPDATE output_files SET is_available=false WHERE id=file1;
 PERFORM pg_temp.assert_true((SELECT status='INVALIDATED' AND search_doc IS NULL FROM article_full_text_extractions WHERE id=e2),'an invalidated extraction has no document');

 -- Lexemes over the 1 MB tsvector limit: the publish succeeds, the document is NULL.
 INSERT INTO article_full_text_chunks(extraction_id,page_number,chunk_no,text_source,content)
 SELECT big,p,1,'embedded',string_agg(md5((p*1000+k)::text)||md5((p*1000+k+1)::text),' ')
   FROM generate_series(1,60) p, generate_series(1,300) k GROUP BY p;
 UPDATE article_full_text_extractions SET status='INDEXED',indexed_at=clock_timestamp() WHERE id=big;
 PERFORM pg_temp.assert_true((SELECT status='INDEXED' AND search_doc IS NULL FROM article_full_text_extractions WHERE id=big),'an oversized document is NULL and the publish succeeds');

 SELECT pg_get_indexdef(i.indexrelid), i.indisvalid INTO definition, valid
   FROM pg_index i WHERE i.indexrelid=to_regclass('idx_full_text_search_doc');
 PERFORM pg_temp.assert_true(valid AND definition LIKE '%USING gin (search_doc)%','the GIN index on search_doc is valid');

 RAISE NOTICE 'PASS the Article full-text search document';
END $$;

ROLLBACK;
