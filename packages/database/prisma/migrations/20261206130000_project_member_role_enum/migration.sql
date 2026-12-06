-- The authority tier of a project membership (RES-XXX).
--
-- This migration does one thing: it adds the type. Everything that *uses*
-- the type — the column, the backfill, the trigger functions, the
-- permission filters — lives in the next migration.
--
-- The split is not a style choice. PostgreSQL refuses to read a value that
-- was added by the running transaction: "unsafe use of new value
-- 'PROJECT_LEADER' of enum type project_member_role". The value has to be
-- committed before another transaction may compare against it.
--
-- Prisma runs each migration file in its own transaction, so one file that
-- both adds the value and compares against it fails. Two files, each in its
-- own transaction, work: the first commits the value, the second may then
-- read it.

CREATE TYPE "project_member_role" AS ENUM ('PROJECT_LEADER','MEMBER');
