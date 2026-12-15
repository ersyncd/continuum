CREATE TABLE history_search_rows (
    id INTEGER PRIMARY KEY,
    message_id INTEGER NOT NULL,
    version INTEGER NOT NULL,
    UNIQUE (message_id, version),
    FOREIGN KEY (message_id, version) REFERENCES message_versions(message_id, version) ON DELETE CASCADE
) STRICT;

CREATE VIRTUAL TABLE history_fts USING fts5(project, content, tokenize='unicode61');

CREATE TRIGGER history_search_index AFTER INSERT ON history_search_rows BEGIN
    INSERT INTO history_fts(rowid, project, content)
    SELECT NEW.id, c.project_id, v.content
    FROM message_versions v
    JOIN messages m ON m.id = v.message_id
    JOIN conversations c ON c.id = m.conversation_id
    WHERE v.message_id = NEW.message_id AND v.version = NEW.version;
END;

CREATE TRIGGER history_search_unindex AFTER DELETE ON history_search_rows BEGIN
    DELETE FROM history_fts WHERE rowid = OLD.id;
END;

INSERT INTO history_search_rows(message_id, version)
SELECT v.message_id, v.version FROM message_versions v
JOIN messages m ON m.id = v.message_id
WHERE v.version <> m.current_version
ORDER BY v.message_id, v.version;

CREATE TRIGGER messages_index_previous AFTER UPDATE OF current_version ON messages
WHEN OLD.current_version <> 0 AND NEW.current_version <> OLD.current_version
BEGIN
    DELETE FROM history_search_rows WHERE message_id = NEW.id AND version = NEW.current_version;
    INSERT INTO history_search_rows(message_id, version) VALUES (OLD.id, OLD.current_version);
END;

PRAGMA user_version = 6;
