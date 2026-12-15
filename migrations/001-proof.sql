CREATE TABLE test_context (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
CREATE VIRTUAL TABLE test_fts USING fts5(value);
PRAGMA user_version = 1;
