CREATE TYPE "assistant_role" AS ENUM ('user', 'assistant');
CREATE TYPE "assistant_message_status" AS ENUM ('streaming', 'complete', 'cancelled', 'failed');

CREATE TABLE "assistant_conversations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "title" varchar(200) NOT NULL CHECK (length(btrim("title")) > 0),
  "archived" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "idx_assistant_owner_history"
  ON "assistant_conversations" ("owner_id", "updated_at", "id");

CREATE TABLE "assistant_messages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "conversation_id" uuid NOT NULL REFERENCES "assistant_conversations"("id") ON DELETE CASCADE,
  -- User message and answer share a transaction timestamp. Use insertion order for replay.
  "position" bigserial NOT NULL,
  "role" assistant_role NOT NULL,
  "content" text NOT NULL,
  "status" assistant_message_status NOT NULL,
  "reply_to_id" uuid,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "uq_assistant_message_thread" UNIQUE ("conversation_id", "id"),
  CONSTRAINT "uq_assistant_message_order" UNIQUE ("conversation_id", "position"),
  CONSTRAINT "assistant_messages_conversation_id_reply_to_id_fkey"
    FOREIGN KEY ("conversation_id", "reply_to_id") REFERENCES "assistant_messages" ("conversation_id", "id"),
  CONSTRAINT "ck_assistant_message_role" CHECK (
    ("role" = 'user' AND "status" = 'complete' AND "reply_to_id" IS NULL)
    OR ("role" = 'assistant' AND "reply_to_id" IS NOT NULL AND "reply_to_id" <> "id")
  )
);
CREATE UNIQUE INDEX "uq_assistant_active_stream"
  ON "assistant_messages" ("conversation_id") WHERE "status" = 'streaming';

-- Deleting a transcript detaches its accounting records, retaining no text.
CREATE TABLE "assistant_usage" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "request_id" uuid NOT NULL,
  "message_id" uuid UNIQUE REFERENCES "assistant_messages"("id") ON DELETE SET NULL,
  "model" text NOT NULL,
  "input_tokens" integer CHECK ("input_tokens" >= 0),
  "output_tokens" integer CHECK ("output_tokens" >= 0),
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "uq_assistant_request" UNIQUE ("owner_id", "request_id")
);
CREATE INDEX "idx_assistant_usage_month" ON "assistant_usage" ("owner_id", "created_at");

