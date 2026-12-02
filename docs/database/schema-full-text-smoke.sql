-- The Article full-text index: constraints, indexes and the invalidation
-- trigger. Prisma cannot express any of the behaviour asserted here.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.assert_true(ok boolean, message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'Assertion failed: %',message; END IF; END $$;
CREATE FUNCTION pg_temp.expect_error(command text, expected text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE actual text;
BEGIN
 BEGIN EXECUTE command;
 EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS actual=RETURNED_SQLSTATE;
  IF actual=expected THEN RETURN; END IF;
  RAISE EXCEPTION 'Expected %, got %: % / %',expected,actual,command,SQLERRM;
 END;
 RAISE EXCEPTION 'Expected % but succeeded: %',expected,command;
END $$;

DO $$
DECLARE
 u uuid=gen_random_uuid(); work uuid=gen_random_uuid(); r1 uuid=gen_random_uuid(); r2 uuid=gen_random_uuid();
 file1 uuid=gen_random_uuid(); file2 uuid=gen_random_uuid();
 job1 uuid=gen_random_uuid(); job2 uuid=gen_random_uuid(); job3 uuid=gen_random_uuid(); job4 uuid=gen_random_uuid();
 e1 uuid=gen_random_uuid(); e2 uuid=gen_random_uuid(); other uuid=gen_random_uuid();
 n int; stamp timestamptz; definition text; valid boolean;
BEGIN
 INSERT INTO users(id,user_type,email,full_name,department_unit)
 VALUES(u,'FACULTY','full-text@test.invalid','Full Text Tester','FPTU');
 INSERT INTO research_outputs(id,sharing_status,owner_id,created_by) VALUES(work,'DRAFT',u,u);
 INSERT INTO output_revisions(id,output_id,revision_no,title,abstract,created_by)
 VALUES(r1,work,1,'Full text work','Abstract.',u);
 INSERT INTO output_files(id,output_id,uploaded_by,storage_key,file_name,mime_type,size_bytes,sha256) VALUES
 (file1,work,u,'full-text/1','one.pdf','application/pdf',10,repeat('a',64)),
 (file2,work,u,'full-text/2','two.pdf','application/pdf',10,repeat('b',64));
 INSERT INTO output_revision_files(output_id,revision_id,file_id) VALUES(work,r1,file1),(work,r1,file2);
 INSERT INTO background_jobs(id,owner_id,kind,idempotency_key,payload)
 SELECT j,u,'article-full-text-v1',j::text,'{}'::jsonb FROM unnest(ARRAY[job1,job2,job3,job4]) j;

 INSERT INTO article_full_text_extractions(id,file_id,extractor_version,extractor_rank,job_id)
 VALUES(e1,file1,'pdfjs-1',1,job1),(other,file2,'pdfjs-1',1,job2);

 -- Uniqueness: one row per file and version, one row per job.
 PERFORM pg_temp.expect_error(format('INSERT INTO article_full_text_extractions(file_id,extractor_version,extractor_rank,job_id) VALUES(%L,''pdfjs-1'',1,%L)',file1,job3),'23505');
 PERFORM pg_temp.expect_error(format('INSERT INTO article_full_text_extractions(file_id,extractor_version,extractor_rank,job_id) VALUES(%L,''other-1'',2,%L)',file1,job1),'23505');

 -- Value constraints.
 PERFORM pg_temp.expect_error(format('UPDATE article_full_text_extractions SET extractor_version='' '' WHERE id=%L',e1),'23514');
 PERFORM pg_temp.expect_error(format('UPDATE article_full_text_extractions SET extractor_rank=0 WHERE id=%L',e1),'23514');
 PERFORM pg_temp.expect_error(format('UPDATE article_full_text_extractions SET attempts=4 WHERE id=%L',e1),'23514');
 PERFORM pg_temp.expect_error(format('UPDATE article_full_text_extractions SET attempts=-1 WHERE id=%L',e1),'23514');
 PERFORM pg_temp.expect_error(format('UPDATE article_full_text_extractions SET reprocess_count=4 WHERE id=%L',e1),'23514');
 PERFORM pg_temp.expect_error(format('UPDATE article_full_text_extractions SET reprocess_count=-1 WHERE id=%L',e1),'23514');
 SELECT reprocess_count INTO n FROM article_full_text_extractions WHERE id=e1;
 PERFORM pg_temp.assert_true(n=0,'a new record has not been reprocessed');
 UPDATE article_full_text_extractions SET reprocess_count=3 WHERE id=e1;
 PERFORM pg_temp.expect_error(format('UPDATE article_full_text_extractions SET page_count=-1 WHERE id=%L',e1),'23514');
 PERFORM pg_temp.expect_error(format('UPDATE article_full_text_extractions SET character_count=-1 WHERE id=%L',e1),'23514');

 -- The status decides which of the outcome columns are set.
 PERFORM pg_temp.expect_error(format('UPDATE article_full_text_extractions SET status=''FAILED'' WHERE id=%L',e1),'23514');
 PERFORM pg_temp.expect_error(format('UPDATE article_full_text_extractions SET failure_code=''corrupt'' WHERE id=%L',e1),'23514');
 PERFORM pg_temp.expect_error(format('UPDATE article_full_text_extractions SET status=''INDEXED'' WHERE id=%L',e1),'23514');
 PERFORM pg_temp.expect_error(format('UPDATE article_full_text_extractions SET indexed_at=now() WHERE id=%L',e1),'23514');
 PERFORM pg_temp.expect_error(format('UPDATE article_full_text_extractions SET status=''PARTIAL'',indexed_at=now() WHERE id=%L',e1),'23514');
 PERFORM pg_temp.expect_error(format('UPDATE article_full_text_extractions SET partial_reason=''x'' WHERE id=%L',e1),'23514');
 PERFORM pg_temp.expect_error(format('UPDATE article_full_text_extractions SET status=''PARTIAL'',indexed_at=now(),partial_reason='' '' WHERE id=%L',e1),'23514');
 UPDATE article_full_text_extractions SET status='FAILED',failure_code='unavailable' WHERE id=e1;
 PERFORM pg_temp.expect_error(format('UPDATE article_full_text_extractions SET status=''PARTIAL'',failure_code=NULL,partial_reason=''x'',indexed_at=now() WHERE id=%L',e1),'23514');
 UPDATE article_full_text_extractions SET status='PARTIAL',failure_code=NULL,partial_reason='ocr_page_failed',indexed_at=now() WHERE id=e1;
 UPDATE article_full_text_extractions SET partial_reason='ocr_page_limit' WHERE id=e1;
 UPDATE article_full_text_extractions SET partial_reason='ocr_unavailable' WHERE id=e1;
 UPDATE article_full_text_extractions SET status='INDEXED',partial_reason=NULL WHERE id=e1;

 -- A file has at most one searchable extraction.
 INSERT INTO article_full_text_extractions(id,file_id,extractor_version,extractor_rank,job_id)
 VALUES(e2,file1,'next-1',2,job3);
 PERFORM pg_temp.expect_error(format('UPDATE article_full_text_extractions SET status=''INDEXED'',indexed_at=now() WHERE id=%L',e2),'23505');
 PERFORM pg_temp.expect_error(format('UPDATE article_full_text_extractions SET status=''PARTIAL'',partial_reason=''ocr_unavailable'',indexed_at=now() WHERE id=%L',e2),'23505');

 -- Chunk constraints. The largest chunk, made of distinct words, still fits
 -- in the expression index.
 INSERT INTO article_full_text_chunks(extraction_id,page_number,chunk_no,text_source,content)
 SELECT e1,1,1,'embedded',left(string_agg(md5(i::text),' '),20000) FROM generate_series(1,700) i;
 INSERT INTO article_full_text_chunks(extraction_id,page_number,chunk_no,text_source,content)
 VALUES(e1,2,1,'embedded','Nghiên cứu zzmarker toàn văn'),(other,1,1,'ocr','another file zzother');
 PERFORM pg_temp.expect_error(format('INSERT INTO article_full_text_chunks VALUES(%L,1,1,''embedded'',''duplicate'')',e1),'23505');
 PERFORM pg_temp.expect_error(format('INSERT INTO article_full_text_chunks VALUES(%L,0,1,''embedded'',''x'')',e1),'23514');
 PERFORM pg_temp.expect_error(format('INSERT INTO article_full_text_chunks VALUES(%L,3,0,''embedded'',''x'')',e1),'23514');
 PERFORM pg_temp.expect_error(format('INSERT INTO article_full_text_chunks VALUES(%L,3,1,''embedded'','''')',e1),'23514');
 PERFORM pg_temp.expect_error(format('INSERT INTO article_full_text_chunks VALUES(%L,3,1,''embedded'',repeat(''a'',20001))',e1),'23514');

 SELECT count(*) INTO n FROM article_full_text_chunks
  WHERE content_tsv @@ plainto_tsquery('simple','zzmarker');
 PERFORM pg_temp.assert_true(n=1,'the simple query finds the chunk');

 SELECT pg_get_indexdef(i.indexrelid), i.indisvalid INTO definition, valid
   FROM pg_index i WHERE i.indexrelid=to_regclass('idx_full_text_chunk_tsv');
 PERFORM pg_temp.assert_true(valid AND definition LIKE '%USING gin (content_tsv)%','the GIN index is valid and covers the stored vector');
 PERFORM pg_temp.assert_true((SELECT content_tsv FROM article_full_text_chunks WHERE extraction_id=e1 AND page_number=2)
   = to_tsvector('simple','Nghiên cứu zzmarker toàn văn'),'the stored vector is the simple vector of the content, with positions');
 PERFORM pg_temp.assert_true(EXISTS(SELECT 1 FROM pg_indexes WHERE tablename='output_revision_files' AND indexdef LIKE '%(file_id)%'),'output_revision_files is indexed by file');

 -- Releasing, a new revision and a visibility change keep the text.
 UPDATE output_revisions SET released_at=clock_timestamp(),released_by=u WHERE id=r1;
 INSERT INTO output_revisions(id,output_id,revision_no,title,abstract,created_by)
 VALUES(r2,work,2,'Full text work','Second.',u);
 INSERT INTO output_revision_files(output_id,revision_id,file_id) VALUES(work,r2,file1);
 UPDATE output_files SET visibility='FPTU_COMMUNITY' WHERE id=file1;
 UPDATE output_files SET is_available=true WHERE id=file1;
 SELECT count(*) INTO n FROM article_full_text_chunks WHERE extraction_id=e1;
 PERFORM pg_temp.assert_true(n=2,'revisions and visibility keep the chunks');
 SELECT count(*) INTO n FROM article_full_text_extractions WHERE file_id=file1 AND status='INVALIDATED';
 PERFORM pg_temp.assert_true(n=0,'nothing is invalidated while the file stays available');

 -- Removing the file removes its text and invalidates every version.
 UPDATE article_full_text_extractions SET status='FAILED',failure_code='corrupt' WHERE id=e2;
 -- now() is fixed inside a transaction, so start from an old timestamp.
 ALTER TABLE article_full_text_extractions DISABLE TRIGGER touch_updated_at;
 UPDATE article_full_text_extractions SET updated_at=timestamptz '2000-01-01' WHERE id=e1;
 ALTER TABLE article_full_text_extractions ENABLE TRIGGER touch_updated_at;
 SELECT updated_at INTO stamp FROM article_full_text_extractions WHERE id=e1;
 UPDATE output_files SET is_available=false WHERE id=file1;
 SELECT count(*) INTO n FROM article_full_text_chunks WHERE extraction_id IN (e1,e2);
 PERFORM pg_temp.assert_true(n=0,'the removed file keeps no text');
 SELECT count(*) INTO n FROM article_full_text_extractions
  WHERE file_id=file1 AND status='INVALIDATED' AND failure_code IS NULL AND indexed_at IS NULL;
 PERFORM pg_temp.assert_true(n=2,'every version of the removed file is invalidated');
 PERFORM pg_temp.assert_true(EXISTS(SELECT 1 FROM article_full_text_extractions WHERE id=e1 AND updated_at>stamp),'invalidation keeps updated_at current');
 SELECT count(*) INTO n FROM article_full_text_chunks WHERE extraction_id=other;
 PERFORM pg_temp.assert_true(n=1,'another file keeps its text');
 PERFORM pg_temp.assert_true(EXISTS(SELECT 1 FROM article_full_text_extractions WHERE id=other AND status='PENDING'),'another file keeps its status');
 SELECT count(*) INTO n FROM background_jobs WHERE id IN (job1,job3) AND status='PENDING';
 PERFORM pg_temp.assert_true(n=2,'the trigger leaves the jobs alone');

 -- The trigger fires only when the file stops being available.
 INSERT INTO article_full_text_chunks VALUES(e1,1,1,'embedded','left in place');
 UPDATE output_files SET is_available=false WHERE id=file1;
 UPDATE output_files SET is_available=true WHERE id=file1;
 SELECT count(*) INTO n FROM article_full_text_chunks WHERE extraction_id=e1;
 PERFORM pg_temp.assert_true(n=1,'only the change from available to unavailable removes text');

 -- Deleting an extraction removes its chunks.
 DELETE FROM article_full_text_extractions WHERE id=other;
 SELECT count(*) INTO n FROM article_full_text_chunks WHERE extraction_id=other;
 PERFORM pg_temp.assert_true(n=0,'chunks follow their extraction');

 RAISE NOTICE 'PASS the Article full-text index';
END $$;

ROLLBACK;
