ALTER TABLE summary_requests ADD COLUMN closed_at_ms INTEGER;
ALTER TABLE summary_requests ADD COLUMN dispatch_at_ms INTEGER;
ALTER TABLE summary_requests ADD COLUMN observed_at_ms INTEGER;
ALTER TABLE summary_requests ADD COLUMN dispatch_failed INTEGER NOT NULL DEFAULT 0 CHECK (dispatch_failed IN (0, 1));

DROP INDEX summary_requests_open;
CREATE UNIQUE INDEX summary_requests_open ON summary_requests(conversation_id)
    WHERE summary IS NULL AND closed_at_ms IS NULL;

PRAGMA user_version = 10;
