ALTER TABLE conversations ADD COLUMN title TEXT;
CREATE INDEX conversations_project_catalog ON conversations(project_id, id);
PRAGMA user_version = 8;
