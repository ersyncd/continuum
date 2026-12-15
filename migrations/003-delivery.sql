CREATE TABLE project_repositories (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    root TEXT NOT NULL,
    PRIMARY KEY (project_id, root)
) STRICT;

CREATE TABLE project_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    text TEXT NOT NULL,
    author TEXT NOT NULL CHECK (author IN ('user', 'agent')),
    created_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX project_notes_scoped ON project_notes(project_id, id DESC);

PRAGMA user_version = 3;
