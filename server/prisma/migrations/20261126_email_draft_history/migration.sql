-- EmailDrafts stores delivery history separately from the Outlook mailbox
-- models. Keep this migration idempotent because older installations may have
-- created these tables lazily when the email-drafts route was first used.

CREATE TABLE IF NOT EXISTS "tea_post_email_attachments" (
    "id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    CONSTRAINT "tea_post_email_attachments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "tea_post_email_history" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "total" DOUBLE PRECISION NOT NULL,
    "subject" TEXT NOT NULL,
    "sender_name" TEXT NOT NULL,
    "sender_email" TEXT NOT NULL,
    "status" TEXT NOT NULL CHECK ("status" IN ('sent', 'failed', 'skipped')),
    "message" TEXT NOT NULL,
    "kind" TEXT NOT NULL CHECK ("kind" IN ('faculty', 'test')),
    "sent_at" TIMESTAMPTZ NOT NULL,
    "attachment_id" TEXT,
    CONSTRAINT "tea_post_email_history_pkey" PRIMARY KEY ("id")
);

-- The attachment column was added after the initial lazy-created history
-- table. Make the migration safe for databases that already contain it.
ALTER TABLE "tea_post_email_history"
  ADD COLUMN IF NOT EXISTS "attachment_id" TEXT;

CREATE INDEX IF NOT EXISTS "tea_post_email_history_sent_at_idx"
  ON "tea_post_email_history" ("sent_at" DESC);

CREATE INDEX IF NOT EXISTS "tea_post_email_history_attachment_id_idx"
  ON "tea_post_email_history" ("attachment_id");
