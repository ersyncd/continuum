CREATE TABLE projects (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    name TEXT NOT NULL,
    description TEXT
) STRICT;

CREATE TABLE conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL REFERENCES projects(id),
    provider TEXT NOT NULL,
    source_id TEXT NOT NULL,
    UNIQUE (provider, source_id)
) STRICT;

CREATE TABLE messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    identity TEXT NOT NULL,
    source_id TEXT,
    role TEXT NOT NULL,
    current_version INTEGER NOT NULL DEFAULT 0,
    last_position INTEGER NOT NULL,
    UNIQUE (conversation_id, identity)
) STRICT;

CREATE TABLE message_versions (
    message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    content TEXT NOT NULL,
    captured_at_ms INTEGER NOT NULL,
    original_at_ms INTEGER,
    capture_position INTEGER NOT NULL,
    partial INTEGER NOT NULL CHECK (partial IN (0, 1)),
    PRIMARY KEY (message_id, version)
) STRICT;

CREATE VIRTUAL TABLE message_fts USING fts5(project, content, tokenize='unicode61');

CREATE TRIGGER messages_index_current AFTER UPDATE OF current_version ON messages
WHEN NEW.current_version <> OLD.current_version
BEGIN
    DELETE FROM message_fts WHERE rowid = NEW.id;
    INSERT INTO message_fts(rowid, project, content)
    SELECT NEW.id, c.project_id, v.content FROM conversations c, message_versions v
    WHERE c.id = NEW.conversation_id AND v.message_id = NEW.id AND v.version = NEW.current_version;
END;

CREATE TRIGGER messages_unindex AFTER DELETE ON messages
BEGIN
    DELETE FROM message_fts WHERE rowid = OLD.id;
END;

PRAGMA user_version = 2;
