ALTER TABLE conversations ADD COLUMN summary_enabled INTEGER NOT NULL DEFAULT 0
    CHECK (summary_enabled IN (0, 1));

CREATE TABLE summary_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    marker TEXT NOT NULL UNIQUE DEFAULT ('[Continuum Summary: ' || lower(hex(randomblob(16))) || ']'),
    created_at_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
    claimed_at_ms INTEGER,
    completed_at_ms INTEGER,
    prompt_source_id TEXT,
    reply_source_id TEXT,
    summary TEXT,
    CHECK ((summary IS NULL AND completed_at_ms IS NULL AND prompt_source_id IS NULL AND reply_source_id IS NULL)
        OR (summary IS NOT NULL AND claimed_at_ms IS NOT NULL AND completed_at_ms IS NOT NULL
            AND prompt_source_id IS NOT NULL AND reply_source_id IS NOT NULL))
) STRICT;

CREATE UNIQUE INDEX summary_requests_open ON summary_requests(conversation_id) WHERE summary IS NULL;
PRAGMA user_version = 9;
