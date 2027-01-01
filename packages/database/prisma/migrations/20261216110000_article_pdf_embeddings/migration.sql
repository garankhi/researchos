BEGIN;
SET LOCAL lock_timeout = '5s';

-- One current local-model vector per window. No copy of the source text.
CREATE TABLE article_pdf_embeddings (
    extraction_id uuid NOT NULL,
    page_number integer NOT NULL,
    chunk_no integer NOT NULL,
    window_start integer NOT NULL,
    index_version text NOT NULL,
    content_hash bytea NOT NULL,
    vector bytea,
    lease_token uuid,
    next_attempt_at timestamptz(6) NOT NULL DEFAULT now(),
    attempts integer NOT NULL DEFAULT 0,
    PRIMARY KEY (extraction_id, page_number, chunk_no, window_start),
    CONSTRAINT fk_article_pdf_embeddings_chunk FOREIGN KEY (extraction_id, page_number, chunk_no)
        REFERENCES article_full_text_chunks (extraction_id, page_number, chunk_no)
        ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT ck_pdf_embedding_window CHECK (window_start >= 1 AND attempts >= 0),
    CONSTRAINT ck_pdf_embedding_hash CHECK (octet_length(content_hash) = 32),
    CONSTRAINT ck_pdf_embedding_vector CHECK (
        vector IS NULL OR (octet_length(vector) = 4096 AND lease_token IS NULL)
    )
);
CREATE INDEX idx_pdf_embeddings_pending ON article_pdf_embeddings (next_attempt_at)
    WHERE vector IS NULL;
COMMENT ON TABLE article_pdf_embeddings IS 'Private derived search data. Recheck current release and file permissions before ranking. Never expose vectors in API responses.';
COMMIT;
