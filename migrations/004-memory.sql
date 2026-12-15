ALTER TABLE project_notes ADD COLUMN target_id INTEGER REFERENCES project_notes(id);
ALTER TABLE project_notes ADD COLUMN supersedes_id INTEGER REFERENCES project_notes(id);
ALTER TABLE project_notes ADD COLUMN evidence_type TEXT
    CHECK (evidence_type IN ('conversation','message','message_version','note','test_reference','user_entry'));
ALTER TABLE project_notes ADD COLUMN evidence_id INTEGER;
ALTER TABLE project_notes ADD COLUMN evidence_version INTEGER;
ALTER TABLE project_notes ADD COLUMN evidence_reference TEXT;
CREATE INDEX project_notes_targets ON project_notes(project_id, target_id, id);
CREATE INDEX project_notes_supersessions ON project_notes(project_id, supersedes_id);

PRAGMA user_version = 4;
