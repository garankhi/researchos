-- Scoped chat conversations (RES-xxx).
--
-- A conversation may now belong to a research group or to a research
-- project. The link is what lets a container provision its own chat room and
-- keep it in step with its membership: a group leader is an OWNER of the
-- room, a member is a MEMBER of it.
--
-- A conversation belongs to at most one scope. The check constraint says so,
-- and two partial unique indexes say that a scope has at most one
-- conversation. Both indexes are partial because a DIRECT conversation has
-- neither column set, and NULLs must not collide with each other.
--
-- The backfill creates the room for every live group and project that does
-- not have one yet, so the feature starts with rooms for the containers that
-- already exist rather than only for the ones created afterwards.
--
-- Neither research_groups nor research_projects has a creator column (both
-- had their lead column dropped when leadership moved into the membership
-- tables). The room's creator is therefore the first active leader, and,
-- when a container has no active leader, its first active member. A
-- container with no active member at all gets no room, because
-- chat_conversations.created_by is NOT NULL and a room nobody belongs to
-- would have no owner.

-- ---------------------------------------------------------------------------
-- 1. The scope columns.
-- ---------------------------------------------------------------------------

ALTER TABLE "chat_conversations"
  ADD COLUMN IF NOT EXISTS "group_id" uuid,
  ADD COLUMN IF NOT EXISTS "project_id" uuid;

ALTER TABLE "chat_conversations"
  ADD CONSTRAINT "chat_conversations_group_id_fkey"
    FOREIGN KEY ("group_id") REFERENCES "research_groups"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
  ADD CONSTRAINT "chat_conversations_project_id_fkey"
    FOREIGN KEY ("project_id") REFERENCES "research_projects"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
  ADD CONSTRAINT "ck_chat_conversations_single_scope"
    CHECK ("group_id" IS NULL OR "project_id" IS NULL);

CREATE UNIQUE INDEX "uq_chat_conversations_group"
  ON "chat_conversations" ("group_id") WHERE "group_id" IS NOT NULL;

CREATE UNIQUE INDEX "uq_chat_conversations_project"
  ON "chat_conversations" ("project_id") WHERE "project_id" IS NOT NULL;

COMMENT ON COLUMN "chat_conversations"."group_id" IS 'The research group this conversation belongs to. NULL for a direct or ad-hoc conversation. A group has at most one conversation (partial unique index).';
COMMENT ON COLUMN "chat_conversations"."project_id" IS 'The research project this conversation belongs to. NULL for a direct or ad-hoc conversation. A project has at most one conversation (partial unique index).';

-- ---------------------------------------------------------------------------
-- 2. The notification vocabulary.
--
-- PROJECT joins the subject types, and the project membership events join
-- the notification types. The values are only declared here: nothing in this
-- transaction compares against them, which PostgreSQL would refuse.
-- ---------------------------------------------------------------------------

ALTER TYPE "notification_subject_type" ADD VALUE IF NOT EXISTS 'PROJECT';

ALTER TYPE "notification_type" ADD VALUE IF NOT EXISTS 'PROJECT_MEMBER_ADDED';
ALTER TYPE "notification_type" ADD VALUE IF NOT EXISTS 'PROJECT_MEMBER_REMOVED';

-- ---------------------------------------------------------------------------
-- 3. The rooms for the groups.
--
-- The pick lateral chooses the room's creator: a leader first, then any
-- active member, oldest membership first so the choice is stable.
-- ---------------------------------------------------------------------------

INSERT INTO "chat_conversations" ("title", "type", "created_by", "group_id")
SELECT
  left('Group: ' || g."name", 120),
  'GROUP',
  pick."user_id",
  g."id"
FROM "research_groups" g
JOIN LATERAL (
  SELECT m."user_id"
  FROM "group_members" m
  WHERE m."group_id" = g."id" AND m."archived_at" IS NULL
  ORDER BY (m."role" = 'GROUP_LEADER') DESC, m."joined_at" ASC, m."user_id" ASC
  LIMIT 1
) pick ON true
WHERE g."archived_at" IS NULL
ON CONFLICT ("group_id") WHERE "group_id" IS NOT NULL DO NOTHING;

-- Every active member joins the room: a leader is an OWNER, everybody else
-- is a MEMBER. The creator is an active member, so the room always has at
-- least one OWNER.
INSERT INTO "chat_conversation_participants" ("conversation_id", "user_id", "role", "joined_at")
SELECT
  c."id",
  m."user_id",
  CASE WHEN m."role" = 'GROUP_LEADER'
    THEN 'OWNER'::chat_participant_role
    ELSE 'MEMBER'::chat_participant_role
  END,
  m."joined_at"
FROM "chat_conversations" c
JOIN "group_members" m ON m."group_id" = c."group_id" AND m."archived_at" IS NULL
WHERE c."group_id" IS NOT NULL
ON CONFLICT ("conversation_id", "user_id") DO NOTHING;

-- ---------------------------------------------------------------------------
-- 4. The rooms for the projects.
--
-- project_members has no archive stamp: a membership row is the membership.
-- ---------------------------------------------------------------------------

INSERT INTO "chat_conversations" ("title", "type", "created_by", "project_id")
SELECT
  left('Project: ' || p."title", 120),
  'GROUP',
  pick."user_id",
  p."id"
FROM "research_projects" p
JOIN LATERAL (
  SELECT m."user_id"
  FROM "project_members" m
  WHERE m."project_id" = p."id"
  ORDER BY (m."membership_role" = 'PROJECT_LEADER') DESC, m."joined_at" ASC, m."user_id" ASC
  LIMIT 1
) pick ON true
WHERE p."archived_at" IS NULL
ON CONFLICT ("project_id") WHERE "project_id" IS NOT NULL DO NOTHING;

INSERT INTO "chat_conversation_participants" ("conversation_id", "user_id", "role", "joined_at")
SELECT
  c."id",
  m."user_id",
  CASE WHEN m."membership_role" = 'PROJECT_LEADER'
    THEN 'OWNER'::chat_participant_role
    ELSE 'MEMBER'::chat_participant_role
  END,
  m."joined_at"
FROM "chat_conversations" c
JOIN "project_members" m ON m."project_id" = c."project_id"
WHERE c."project_id" IS NOT NULL
ON CONFLICT ("conversation_id", "user_id") DO NOTHING;
