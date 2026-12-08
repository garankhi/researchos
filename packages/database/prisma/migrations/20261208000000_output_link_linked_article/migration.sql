-- A work may name the article it belongs to.
--
-- The "Add new" drawer creates five kinds of published research. A dataset,
-- a software or a report often IS the artifact behind an article: the code
-- and the data of a paper, the technical report that accompanies it. The
-- platform already had a way to say that two artifacts belong together -
-- `output_links` - and this migration adds the one relation the creation
-- flow needs:
--
--   LINKED_ARTICLE   the source work is the artifact behind, or
--                    accompanies, the target article.
--
-- The direction is the one the author asserts: the source is the dataset,
-- the software or the report; the target is the article. The article does
-- not claim the dataset - it does not know it exists - so this relation
-- has NO inverse. That is deliberate, and it is why `LINKED_ARTICLE` is
-- not in the inverse table of the link vocabulary.
--
-- The article is named only once. A work cannot claim two articles, so a
-- partial unique index holds that rule in the database itself:
--
--   uq_output_link_one_linked_article
--
-- It covers the LINKED_ARTICLE rows only, so the ordinary unique
-- constraint `uq_output_link` (source, target, link_type) keeps doing its
-- job for the other link types, where the same source may point at many
-- targets.
--
-- The enum value is added in its own transaction, because PostgreSQL
-- refuses to use a new enum value in the same transaction that adds it
-- ("unsafe use of new value"), and the partial unique index below names
-- the new value.
--
-- The migration is written so that running it twice is a no-op.

-- ---------------------------------------------------------------------------
-- 1. The enum value.
-- ---------------------------------------------------------------------------

BEGIN;

ALTER TYPE output_link_type ADD VALUE IF NOT EXISTS 'LINKED_ARTICLE';

COMMIT;

-- ---------------------------------------------------------------------------
-- 2. At most one linked article per source work.
-- ---------------------------------------------------------------------------

CREATE UNIQUE INDEX IF NOT EXISTS uq_output_link_one_linked_article
  ON output_links (source_output_id)
  WHERE link_type = 'LINKED_ARTICLE';

COMMENT ON INDEX uq_output_link_one_linked_article IS 'At most one linked article per source work. A dataset, a software or a report names the article it belongs to, and it names exactly one: the relation is the assertion, so a second one would be a second claim about the same work. The index is partial, so the other link types are unaffected - the same source may point at many targets there.';
