-- One-time migration for the existing shared D1 database `common`.
-- New installations only need `server/schema.sql`.
--
-- Renames the legacy `codetk_*` tables to the `toolstack_*` prefix and drops
-- the retired OCR rate-limit table. Run exactly once before deploying the
-- Worker version that uses the new prefix.

DROP TABLE IF EXISTS codetk_ocr_rate;

ALTER TABLE codetk_admin_credentials RENAME TO toolstack_admin_credentials;
ALTER TABLE codetk_users RENAME TO toolstack_users;
ALTER TABLE codetk_comments RENAME TO toolstack_comments;
ALTER TABLE codetk_sensitive_words RENAME TO toolstack_sensitive_words;
ALTER TABLE codetk_admin_login_fail RENAME TO toolstack_admin_login_fail;
ALTER TABLE codetk_pv RENAME TO toolstack_pv;

DROP INDEX IF EXISTS idx_codetk_comments_tool_status;
DROP INDEX IF EXISTS idx_codetk_comments_parent;
DROP INDEX IF EXISTS idx_codetk_comments_user_day;
DROP INDEX IF EXISTS idx_codetk_comments_created;
DROP INDEX IF EXISTS idx_codetk_sensitive_words_category;

CREATE INDEX IF NOT EXISTS idx_toolstack_comments_tool_status ON toolstack_comments (tool, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_toolstack_comments_parent ON toolstack_comments (parent_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_toolstack_comments_user_day ON toolstack_comments (user_id, created_day);
CREATE INDEX IF NOT EXISTS idx_toolstack_comments_created ON toolstack_comments (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_toolstack_sensitive_words_category ON toolstack_sensitive_words (category);
