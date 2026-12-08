-- The vocabulary of the research record, applied to the database comments.
--
-- The entity is a RECORD, not a finding. The attribute that holds what was
-- learned is still the column `research_records.finding`, and the pipeline
-- stage is still the milestone enum value `FINDING`; neither is renamed
-- here, because a column and an enum value are names, not prose.
--
-- Only the COMMENTS change. No table, column, index or constraint is
-- touched, so this migration is safe to run on a database that holds data
-- and safe to run twice.

-- The works a record is written up in, and the records a work reports.
COMMENT ON TABLE "record_output_links" IS 'The records a work reports, and the works that report a record. A record is the LEARNED KNOWLEDGE and a work is an ARTIFACT; the relation is many to many, because one record may be written up in many works and one work may report several records. The link says where the work came from, not what the work says: the knowledge a work carries lives in knowledge_graph_edges. A link grants no access - both ends keep their own audience and their own owner. A work may outlive its record, so deleting the record drops the link and leaves the work readable.';

-- The record itself: what was learned, and how far it may be read.
COMMENT ON TABLE "research_records" IS 'Retained advanced-phase module; not the publication table. API enforces validation transitions, group/project access and audit history. A record is the LEARNED KNOWLEDGE - what was learned - while research_outputs is an ARTIFACT - what was produced from it; the two are joined many to many by record_output_links, so a record may have many works, a work may report many records, and either may stand alone.';

COMMENT ON COLUMN "research_records"."visibility" IS 'Who may read the record. PRIVATE is the owner working copy, RESEARCH_GROUP is the group the record belongs to, and FPTU_COMMUNITY is the top tier - the whole university. There is no level beyond it: ResearchOS is an FPTU-internal platform, so "visible on the public internet" is not a visibility this product models.';

-- The evidence behind a record.
COMMENT ON TABLE "record_files" IS 'Immutable payload metadata of the documents attached to a record. A record is the LEARNED KNOWLEDGE, so its files are the evidence behind it: the uploaded object is written once, and only its visibility and availability may change afterwards. An attachment is not an Article PDF - it is whatever document backs the claim, so nothing is extracted from it and no title, author or date is ever read out of it. The visibility of a file may never be broader than the visibility of the record that carries it, and the API enforces that rule because the database cannot compare two columns of two rows.';
