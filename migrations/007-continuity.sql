ALTER TABLE projects ADD COLUMN context_enabled INTEGER NOT NULL DEFAULT 1
    CHECK (context_enabled IN (0, 1));
ALTER TABLE conversations ADD COLUMN sync_enabled INTEGER NOT NULL DEFAULT 0
    CHECK (sync_enabled IN (0, 1));

CREATE TABLE context_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    question TEXT NOT NULL,
    requested_by TEXT NOT NULL CHECK (requested_by IN ('agent', 'user')),
    created_at_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
    answer TEXT,
    answered_by TEXT CHECK (answered_by IN ('agent', 'user')),
    answered_at_ms INTEGER,
    CHECK ((answer IS NULL AND answered_by IS NULL AND answered_at_ms IS NULL)
        OR (answer IS NOT NULL AND answered_by IS NOT NULL AND answered_at_ms IS NOT NULL))
) STRICT;

CREATE INDEX context_requests_project ON context_requests(project_id, id);
PRAGMA user_version = 7;
