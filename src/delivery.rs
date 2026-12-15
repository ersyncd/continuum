use crate::{context::Error, library::project_exists};
use rmcp::schemars;
use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Deserialize, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Requirement,
    Constraint,
    Proposal,
    ApprovedDecision,
    RejectedDecision,
    SupersededDecision,
    PendingTask,
    CompletedTask,
    ExecutionResult,
    Blocker,
    Handoff,
    InProgressTask,
    BlockedTask,
    CancelledTask,
    Fact,
    Preference,
}

impl Kind {
    fn label(&self) -> &'static str {
        match self {
            Self::Requirement => "requirement",
            Self::Constraint => "constraint",
            Self::Proposal => "proposal",
            Self::ApprovedDecision => "approved_decision",
            Self::RejectedDecision => "rejected_decision",
            Self::SupersededDecision => "superseded_decision",
            Self::PendingTask => "pending_task",
            Self::CompletedTask => "completed_task",
            Self::ExecutionResult => "execution_result",
            Self::Blocker => "blocker",
            Self::Handoff => "handoff",
            Self::InProgressTask => "in_progress_task",
            Self::BlockedTask => "blocked_task",
            Self::CancelledTask => "cancelled_task",
            Self::Fact => "fact",
            Self::Preference => "preference",
        }
    }
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum Evidence {
    Conversation { id: i64 },
    Message { id: i64 },
    MessageVersion { id: i64, version: i64 },
    Note { id: i64 },
    TestReference { reference: String },
    UserEntry,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Submission {
    pub project_id: String,
    pub kind: Kind,
    pub text: String,
    pub target_id: Option<i64>,
    pub supersedes_id: Option<i64>,
    pub evidence: Option<Evidence>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct State {
    pub project_id: String,
    pub after: Option<i64>,
    pub limit: Option<u32>,
    pub kind: Option<Kind>,
    pub current: Option<bool>,
}

#[derive(Serialize)]
pub struct Note {
    pub id: i64,
    pub kind: String,
    pub text: String,
    author: String,
    created_at_ms: i64,
    target_id: Option<i64>,
    supersedes_id: Option<i64>,
    evidence: Option<NoteEvidence>,
    current: bool,
}

#[derive(Serialize)]
struct NoteEvidence {
    #[serde(rename = "type")]
    kind: String,
    id: Option<i64>,
    version: Option<i64>,
    reference: Option<String>,
    available: Option<bool>,
    captured_at_ms: Option<i64>,
}

pub(crate) const CURRENT: &str = "NOT EXISTS (
    SELECT 1 FROM project_notes next WHERE next.project_id=n.project_id AND next.id>n.id
      AND ((n.kind IN ('proposal','fact','preference') AND next.target_id=n.id)
        OR (n.kind='approved_decision'
            AND (next.supersedes_id=n.id OR next.target_id=n.id AND next.kind='superseded_decision'))
        OR (n.kind IN ('pending_task','in_progress_task','blocked_task','completed_task','cancelled_task')
            AND next.kind IN ('pending_task','in_progress_task','blocked_task','completed_task','cancelled_task')
            AND next.target_id=coalesce(n.target_id,n.id))
        OR (n.kind='blocker' AND next.kind IN ('completed_task','cancelled_task')
            AND next.target_id=n.target_id)))";

pub(crate) const EVIDENCE_AVAILABLE: &str = "CASE n.evidence_type
         WHEN 'conversation' THEN EXISTS(SELECT 1 FROM conversations c WHERE c.id=n.evidence_id AND c.project_id=n.project_id)
         WHEN 'message' THEN EXISTS(SELECT 1 FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE m.id=n.evidence_id AND c.project_id=n.project_id)
         WHEN 'message_version' THEN EXISTS(SELECT 1 FROM message_versions v JOIN messages m ON m.id=v.message_id JOIN conversations c ON c.id=m.conversation_id WHERE v.message_id=n.evidence_id AND v.version=n.evidence_version AND c.project_id=n.project_id)
         WHEN 'note' THEN EXISTS(SELECT 1 FROM project_notes e WHERE e.id=n.evidence_id AND e.project_id=n.project_id)
       END";

fn notes_query() -> String {
    format!(
        "SELECT id, kind, text, author, created_at_ms, target_id, supersedes_id,
       evidence_type, evidence_id, evidence_version, evidence_reference,
       {EVIDENCE_AVAILABLE},
       (SELECT v.captured_at_ms FROM message_versions v JOIN messages m ON m.id=v.message_id
        JOIN conversations c ON c.id=m.conversation_id
        WHERE n.evidence_type='message_version' AND v.message_id=n.evidence_id
          AND v.version=n.evidence_version AND c.project_id=n.project_id),
       {CURRENT}
       FROM project_notes n"
    )
}

pub fn submit(db: &Connection, input: &Submission, manual: bool) -> Result<i64, Error> {
    submit_note(db, input, manual, false)
}

pub fn submit_shared(db: &Connection, input: &Submission) -> Result<i64, Error> {
    submit_note(db, input, false, true)
}

fn submit_note(
    db: &Connection,
    input: &Submission,
    manual: bool,
    shared_only: bool,
) -> Result<i64, Error> {
    let text = input.text.trim();
    if text.is_empty() || text.len() > 4096 || text.contains('\0') {
        return Err(Error::Invalid("note must contain 1 to 4096 bytes of text"));
    }
    if !manual
        && matches!(
            input.kind,
            Kind::ApprovedDecision
                | Kind::RejectedDecision
                | Kind::SupersededDecision
                | Kind::Preference
        )
    {
        return Err(Error::Invalid(
            "decision status and preferences require manual submission",
        ));
    }

    // Serialize lifecycle validation and append so two simultaneous approvals or updates
    // cannot both succeed against a state which has already changed.
    let tx = Transaction::new_unchecked(db, TransactionBehavior::Immediate)?;
    if shared_only {
        crate::continuity::require_enabled(&tx, &input.project_id)?;
    } else {
        project_exists(&tx, &input.project_id)?;
    }
    let project = &input.project_id;
    let kind = input.kind.label();
    if let Some(target) = input.target_id {
        let previous = note_kind(&tx, project, target)?;
        match input.kind {
            Kind::ApprovedDecision | Kind::RejectedDecision if previous == "proposal" => {
                if has_link(&tx, project, target, false)? {
                    return Err(Error::Conflict("proposal already has a disposition"));
                }
            }
            Kind::SupersededDecision if previous == "approved_decision" => {
                ensure_active_decision(&tx, project, target)?;
            }
            Kind::PendingTask
            | Kind::InProgressTask
            | Kind::BlockedTask
            | Kind::CompletedTask
            | Kind::CancelledTask
                if previous == "pending_task" && is_task_root(&tx, project, target)? =>
            {
                let current: String = tx.query_row(
                    "SELECT kind FROM project_notes WHERE project_id=?1
                     AND (id=?2 OR target_id=?2)
                     AND kind IN ('pending_task','in_progress_task','blocked_task','completed_task','cancelled_task')
                     ORDER BY id DESC LIMIT 1",
                    params![project, target],
                    |row| row.get(0),
                )?;
                if current == kind
                    || matches!(current.as_str(), "completed_task" | "cancelled_task")
                {
                    return Err(Error::Conflict(
                        "invalid transition from current task status",
                    ));
                }
            }
            Kind::ExecutionResult | Kind::Blocker | Kind::Handoff
                if previous == "pending_task" && is_task_root(&tx, project, target)? => {}
            Kind::Fact | Kind::Preference if previous == kind => {
                if has_link(&tx, project, target, false)? {
                    return Err(Error::Conflict("entry has already been corrected"));
                }
                if !manual
                    && tx.query_row(
                        "SELECT author='user' FROM project_notes WHERE id=?1",
                        [target],
                        |row| row.get::<_, bool>(0),
                    )?
                {
                    return Err(Error::Invalid(
                        "correcting a user entry requires manual submission",
                    ));
                }
            }
            _ => return Err(Error::Invalid("target is incompatible with this note type")),
        }
    } else if matches!(
        input.kind,
        Kind::InProgressTask | Kind::BlockedTask | Kind::CancelledTask
    ) {
        return Err(Error::Invalid("task status requires a pending task ID"));
    }
    if let Some(replaced) = input.supersedes_id {
        if !matches!(input.kind, Kind::ApprovedDecision)
            || note_kind(&tx, project, replaced)? != "approved_decision"
        {
            return Err(Error::Invalid(
                "only an approved decision may replace an approved decision",
            ));
        }
        ensure_active_decision(&tx, project, replaced)?;
    }

    let (evidence_type, evidence_id, evidence_version, evidence_reference) =
        evidence_fields(&tx, project, input.evidence.as_ref(), manual)?;
    let author = if manual { "user" } else { "agent" };
    let id = tx.query_row(
        "INSERT INTO project_notes(project_id,kind,text,author,created_at_ms,target_id,supersedes_id,
         evidence_type,evidence_id,evidence_version,evidence_reference)
         VALUES (?1,?2,?3,?4,CAST(unixepoch('subsec') * 1000 AS INTEGER),?5,?6,?7,?8,?9,?10)
         RETURNING id",
        params![project, kind, text, author, input.target_id, input.supersedes_id,
                evidence_type, evidence_id, evidence_version, evidence_reference],
        |row| row.get(0),
    )?;
    tx.commit()?;
    Ok(id)
}

fn note_kind(db: &Connection, project: &str, id: i64) -> Result<String, Error> {
    db.query_row(
        "SELECT kind FROM project_notes WHERE project_id=?1 AND id=?2",
        params![project, id],
        |row| row.get(0),
    )
    .optional()?
    .ok_or(Error::Invalid(
        "referenced note does not exist in this project",
    ))
}

fn has_link(db: &Connection, project: &str, id: i64, decision_only: bool) -> Result<bool, Error> {
    Ok(db.query_row(
        "SELECT EXISTS(SELECT 1 FROM project_notes WHERE project_id=?1
           AND ((target_id=?2 AND (NOT ?3 OR kind='superseded_decision'))
                OR (supersedes_id=?2 AND ?3)))",
        params![project, id, decision_only],
        |row| row.get(0),
    )?)
}

fn ensure_active_decision(db: &Connection, project: &str, id: i64) -> Result<(), Error> {
    if has_link(db, project, id, true)? {
        return Err(Error::Conflict("decision has already been superseded"));
    }
    Ok(())
}

fn is_task_root(db: &Connection, project: &str, id: i64) -> Result<bool, Error> {
    Ok(db.query_row(
        "SELECT target_id IS NULL FROM project_notes WHERE project_id=?1 AND id=?2",
        params![project, id],
        |row| row.get(0),
    )?)
}

type EvidenceFields<'a> = (
    Option<&'static str>,
    Option<i64>,
    Option<i64>,
    Option<&'a str>,
);

fn evidence_fields<'a>(
    db: &Connection,
    project: &str,
    evidence: Option<&'a Evidence>,
    manual: bool,
) -> Result<EvidenceFields<'a>, Error> {
    let (kind, id, version, sql) = match evidence {
        None => return Ok((None, None, None, None)),
        Some(Evidence::Conversation { id }) => (
            "conversation",
            id,
            None,
            "SELECT EXISTS(SELECT 1 FROM conversations WHERE project_id=?1 AND id=?2)",
        ),
        Some(Evidence::Message { id }) => (
            "message",
            id,
            None,
            "SELECT EXISTS(SELECT 1 FROM messages m JOIN conversations c ON c.id=m.conversation_id
              WHERE c.project_id=?1 AND m.id=?2)",
        ),
        Some(Evidence::MessageVersion { id, version }) => (
            "message_version",
            id,
            Some(*version),
            "SELECT EXISTS(SELECT 1 FROM message_versions v JOIN messages m ON m.id=v.message_id
              JOIN conversations c ON c.id=m.conversation_id
              WHERE c.project_id=?1 AND m.id=?2 AND v.version=?3)",
        ),
        Some(Evidence::Note { id }) => (
            "note",
            id,
            None,
            "SELECT EXISTS(SELECT 1 FROM project_notes WHERE project_id=?1 AND id=?2)",
        ),
        Some(Evidence::TestReference { reference }) => {
            let reference = reference.trim();
            if reference.is_empty()
                || reference.len() > 1024
                || reference.chars().any(char::is_control)
            {
                return Err(Error::Invalid("invalid test evidence reference"));
            }
            return Ok((Some("test_reference"), None, None, Some(reference)));
        }
        Some(Evidence::UserEntry) if manual => return Ok((Some("user_entry"), None, None, None)),
        Some(Evidence::UserEntry) => {
            return Err(Error::Invalid(
                "user-authored evidence requires manual submission",
            ));
        }
    };
    let exists = if let Some(version) = version {
        db.query_row(sql, params![project, id, version], |row| {
            row.get::<_, bool>(0)
        })?
    } else {
        db.query_row(sql, params![project, id], |row| row.get::<_, bool>(0))?
    };
    if !exists {
        return Err(Error::Invalid(
            "referenced evidence does not exist in this project",
        ));
    }
    Ok((Some(kind), Some(*id), version, None))
}

fn read_note(row: &rusqlite::Row<'_>) -> rusqlite::Result<Note> {
    let evidence = row
        .get::<_, Option<String>>(7)?
        .map(|kind| {
            Ok::<_, rusqlite::Error>(NoteEvidence {
                kind,
                id: row.get(8)?,
                version: row.get(9)?,
                reference: row.get(10)?,
                available: row.get(11)?,
                captured_at_ms: row.get(12)?,
            })
        })
        .transpose()?;
    Ok(Note {
        id: row.get(0)?,
        kind: row.get(1)?,
        text: row.get(2)?,
        author: row.get(3)?,
        created_at_ms: row.get(4)?,
        target_id: row.get(5)?,
        supersedes_id: row.get(6)?,
        evidence,
        current: row.get(13)?,
    })
}

pub fn state(db: &Connection, input: &State) -> Result<Vec<Note>, Error> {
    project_exists(db, &input.project_id)?;
    let limit = input.limit.unwrap_or(10);
    if !(1..=20).contains(&limit) || input.after.is_some_and(|id| id <= 0) {
        return Err(Error::Invalid("invalid note cursor or limit"));
    }
    let notes = notes_query();
    let mut query = db.prepare_cached(&format!(
        "{notes}
         WHERE project_id=?1 AND (?2 IS NULL OR id < ?2)
            AND (?4 IS NULL OR kind=?4) AND (?5 IS NULL OR ({CURRENT})=?5)
         ORDER BY id DESC LIMIT ?3"
    ))?;
    let kind = input.kind.as_ref().map(Kind::label);
    Ok(query
        .query_map(
            params![input.project_id, input.after, limit, kind, input.current],
            read_note,
        )?
        .collect::<Result<_, _>>()?)
}

pub fn package_notes(db: &Connection, project: &str) -> Result<Vec<Note>, Error> {
    project_exists(db, project)?;
    let notes = notes_query();
    let mut query = db.prepare_cached(&format!(
        "{notes}
        WHERE n.project_id=?1 AND {CURRENT}
        ORDER BY CASE n.kind
            WHEN 'constraint' THEN 0 WHEN 'requirement' THEN 1 WHEN 'approved_decision' THEN 2
            WHEN 'blocked_task' THEN 3 WHEN 'blocker' THEN 4 WHEN 'pending_task' THEN 5
            WHEN 'in_progress_task' THEN 6 WHEN 'handoff' THEN 7 WHEN 'fact' THEN 8
            WHEN 'preference' THEN 9 ELSE 10 END, n.id DESC LIMIT 101"
    ))?;
    Ok(query
        .query_map([project], read_note)?
        .collect::<Result<_, _>>()?)
}

fn directory(path: &str) -> Result<std::path::PathBuf, Error> {
    if path.len() > 4096 || !Path::new(path).is_absolute() {
        return Err(Error::Invalid("an absolute directory path is required"));
    }
    std::fs::canonicalize(path)
        .ok()
        .filter(|canonical| canonical.is_dir())
        .ok_or(Error::Invalid("directory does not exist"))
}

pub fn associate(db: &Connection, project: &str, root: &str) -> Result<(), Error> {
    project_exists(db, project)?;
    let root = directory(root)?;
    let root = root
        .to_str()
        .ok_or(Error::Invalid("directory path must be UTF-8"))?;
    db.execute(
        "INSERT OR IGNORE INTO project_repositories VALUES (?1, ?2)",
        params![project, root],
    )?;
    Ok(())
}

pub fn resolve_shared(db: &Connection, cwd: &str) -> Result<Vec<String>, Error> {
    let cwd = directory(cwd)?;
    let mut query = db.prepare(
        "SELECT project_id, root FROM project_repositories
         JOIN projects ON projects.id = project_id
         WHERE projects.context_enabled = 1 ORDER BY project_id",
    )?;
    let mut ids = Vec::new();
    for row in query.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })? {
        let (id, root) = row?;
        if cwd.starts_with(root) && ids.last() != Some(&id) {
            ids.push(id);
        }
        if ids.len() == 21 {
            return Err(Error::Conflict(
                "too many matching projects; select a project ID manually",
            ));
        }
    }
    Ok(ids)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library;

    fn fixture() -> (Connection, String, String) {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("PRAGMA foreign_keys=ON;").unwrap();
        for migration in [
            include_str!("../migrations/001-proof.sql"),
            include_str!("../migrations/002-lite.sql"),
            include_str!("../migrations/003-delivery.sql"),
            include_str!("../migrations/004-memory.sql"),
        ] {
            db.execute_batch(migration).unwrap();
        }
        let project = library::create_project(&db, "Synthetic project", None)
            .unwrap()
            .id;
        let other = library::create_project(&db, "Control project", None)
            .unwrap()
            .id;
        (db, project, other)
    }

    fn entry(project: &str, kind: Kind, target_id: Option<i64>) -> Submission {
        Submission {
            project_id: project.into(),
            kind,
            target_id,
            text: "Catatan uji".into(),
            supersedes_id: None,
            evidence: None,
        }
    }

    #[test]
    fn dispositions_require_manual_authority_and_remain_in_history() {
        let (db, project, other) = fixture();
        let proposal = submit(&db, &entry(&project, Kind::Proposal, None), false).unwrap();
        assert!(
            submit(
                &db,
                &entry(&project, Kind::ApprovedDecision, Some(proposal)),
                false
            )
            .is_err()
        );
        assert!(
            submit(
                &db,
                &entry(&other, Kind::ApprovedDecision, Some(proposal)),
                true
            )
            .is_err()
        );
        let old = submit(
            &db,
            &entry(&project, Kind::ApprovedDecision, Some(proposal)),
            true,
        )
        .unwrap();
        assert!(
            submit(
                &db,
                &entry(&project, Kind::RejectedDecision, Some(proposal)),
                true
            )
            .is_err()
        );

        let second_proposal = submit(&db, &entry(&project, Kind::Proposal, None), false).unwrap();
        let mut replacement = entry(&project, Kind::ApprovedDecision, Some(second_proposal));
        replacement.supersedes_id = Some(old);
        let new = submit(&db, &replacement, true).unwrap();
        assert!(
            submit(
                &db,
                &entry(&project, Kind::SupersededDecision, Some(old)),
                true
            )
            .is_err()
        );
        let notes = package_notes(&db, &project).unwrap();
        assert_eq!(
            notes.iter().map(|note| note.id).collect::<Vec<_>>(),
            vec![new]
        );
        let old_state = state(
            &db,
            &State {
                project_id: project.clone(),
                after: None,
                limit: None,
                kind: Some(Kind::ApprovedDecision),
                current: Some(false),
            },
        )
        .unwrap();
        assert_eq!(old_state[0].id, old);
        assert_eq!(old_state[0].target_id, Some(proposal));
        assert_eq!(notes[0].supersedes_id, Some(old));
        db.execute("DELETE FROM projects WHERE id=?1", [&project])
            .unwrap();
    }

    #[test]
    fn tasks_use_root_identity_and_terminal_state() {
        let (db, project, other) = fixture();
        let task = submit(&db, &entry(&project, Kind::PendingTask, None), true).unwrap();
        let in_progress = submit(
            &db,
            &entry(&project, Kind::InProgressTask, Some(task)),
            false,
        )
        .unwrap();
        assert!(submit(&db, &entry(&other, Kind::CompletedTask, Some(task)), false).is_err());
        assert!(
            submit(
                &db,
                &entry(&project, Kind::CompletedTask, Some(in_progress)),
                false
            )
            .is_err()
        );
        let blocked = submit(&db, &entry(&project, Kind::BlockedTask, Some(task)), false).unwrap();
        let mut complete = entry(&project, Kind::CompletedTask, Some(task));
        complete.evidence = Some(Evidence::Note { id: blocked });
        let done = submit(&db, &complete, false).unwrap();
        let result = submit(
            &db,
            &entry(&project, Kind::ExecutionResult, Some(task)),
            false,
        )
        .unwrap();
        assert!(submit(&db, &entry(&project, Kind::PendingTask, Some(task)), false).is_err());

        let package = package_notes(&db, &project).unwrap();
        assert_eq!(
            package.iter().map(|note| note.id).collect::<Vec<_>>(),
            vec![result, done]
        );
        assert_eq!(package[1].evidence.as_ref().unwrap().available, Some(true));
    }

    #[test]
    fn evidence_remains_explicitly_unavailable_after_deletion() {
        let (db, project, other) = fixture();
        let conversation: i64 = db
            .query_row(
                "INSERT INTO conversations(project_id,provider,source_id)
             VALUES (?1,'chatgpt','fixture') RETURNING id",
                [&project],
                |row| row.get(0),
            )
            .unwrap();
        let mut fact = entry(&other, Kind::Fact, None);
        fact.evidence = Some(Evidence::Conversation { id: conversation });
        assert!(submit(&db, &fact, false).is_err());

        fact.project_id = project.clone();
        let old = submit(&db, &fact, true).unwrap();
        let mut correction = entry(&project, Kind::Fact, Some(old));
        correction.evidence = Some(Evidence::Conversation { id: conversation });
        assert!(submit(&db, &correction, false).is_err());
        let current = submit(&db, &correction, true).unwrap();
        assert!(submit(&db, &entry(&project, Kind::Preference, None), false).is_err());
        db.execute("DELETE FROM conversations WHERE id=?1", [conversation])
            .unwrap();

        let package = package_notes(&db, &project).unwrap();
        assert_eq!(package.len(), 1);
        assert_eq!(package[0].id, current);
        let evidence = package[0].evidence.as_ref().unwrap();
        assert_eq!(evidence.id, Some(conversation));
        assert_eq!(evidence.available, Some(false));
    }
}
