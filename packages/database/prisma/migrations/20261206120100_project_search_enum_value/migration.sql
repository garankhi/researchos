-- The PROJECT member of the search_entity_type enum (RES-211).
--
-- This migration does one thing: it adds the value. Everything that
-- *uses* the value — the CHECK constraint, the trigger functions, the
-- permission filter — lives in the next migration.
--
-- The split is not a style choice. PostgreSQL refuses to read a value
-- that was added by the running transaction: "unsafe use of new value
-- 'PROJECT' of enum type search_entity_type". The value has to be
-- committed before another transaction may compare against it.
--
-- Prisma runs each migration file in its own transaction, so one file
-- that both adds the value and compares against it fails. Two files,
-- each in its own transaction, work: the first commits the value, the
-- second may then read it.

ALTER TYPE "search_entity_type" ADD VALUE IF NOT EXISTS 'PROJECT';
