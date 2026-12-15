ALTER TABLE message_versions
ADD COLUMN response_state TEXT NOT NULL DEFAULT 'unknown'
CHECK (response_state IN ('unknown', 'streaming'));

CREATE TABLE database_identity (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    id TEXT NOT NULL DEFAULT (lower(hex(randomblob(16))))
) STRICT;
INSERT INTO database_identity (singleton) VALUES (1);

PRAGMA user_version = 5;
