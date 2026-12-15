use crate::context::{Error, Provider, check_project_id};
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::Serialize;

pub fn require_enabled(db: &Connection, project_id: &str) -> Result<(), Error> {
    check_project_id(project_id)?;
    if db
        .query_row(
            "SELECT 1 FROM projects WHERE id = ?1 AND context_enabled = 1",
            [project_id],
            |_| Ok(()),
        )
        .optional()?
        .is_none()
    {
        return Err(Error::Invalid("context unavailable"));
    }
    Ok(())
}

pub fn set_access(db: &Connection, project_id: &str, enabled: bool) -> Result<(), Error> {
    check_project_id(project_id)?;
    if db.execute(
        "UPDATE projects SET context_enabled = ?2 WHERE id = ?1",
        params![project_id, enabled],
    )? == 0
    {
        return Err(Error::Invalid("unknown context"));
    }
    Ok(())
}

pub fn access_status(db: &Connection, project_id: &str) -> Result<bool, Error> {
    check_project_id(project_id)?;
    db.query_row(
        "SELECT context_enabled FROM projects WHERE id = ?1",
        [project_id],
        |row| row.get(0),
    )
    .optional()?
    .ok_or(Error::Invalid("unknown context"))
}

#[derive(Serialize)]
pub struct Context {
    id: String,
    name: String,
    enabled: bool,
}

pub fn list(db: &Connection, after: Option<&str>) -> Result<Vec<Context>, Error> {
    if let Some(id) = after {
        check_project_id(id)?;
    }
    Ok(db
        .prepare("SELECT id,name,context_enabled FROM projects WHERE id > ?1 ORDER BY id LIMIT 50")?
        .query_map([after.unwrap_or("")], |row| {
            Ok(Context {
                id: row.get(0)?,
                name: row.get(1)?,
                enabled: row.get(2)?,
            })
        })?
        .collect::<Result<_, _>>()?)
}

#[derive(Serialize)]
pub struct ContextRequest {
    id: i64,
    question: String,
    requested_by: String,
    created_at_ms: i64,
    answer: Option<String>,
    answered_by: Option<String>,
    answered_at_ms: Option<i64>,
}

const FIELDS: &str = "id,question,requested_by,created_at_ms,answer,answered_by,answered_at_ms";

fn request_row(row: &Row<'_>) -> rusqlite::Result<ContextRequest> {
    Ok(ContextRequest {
        id: row.get(0)?,
        question: row.get(1)?,
        requested_by: row.get(2)?,
        created_at_ms: row.get(3)?,
        answer: row.get(4)?,
        answered_by: row.get(5)?,
        answered_at_ms: row.get(6)?,
    })
}

fn request_text(text: &str) -> Result<&str, Error> {
    let text = text.trim();
    if text.is_empty() || text.len() > 4096 || text.contains('\0') {
        return Err(Error::Invalid(
            "context question or answer must be 1–4096 bytes",
        ));
    }
    Ok(text)
}

pub fn requests(db: &Connection, project_id: &str) -> Result<Vec<ContextRequest>, Error> {
    let tx = db.unchecked_transaction()?;
    require_enabled(&tx, project_id)?;
    Ok(tx
        .prepare(&format!(
            "SELECT {FIELDS} FROM context_requests WHERE project_id = ?1
         ORDER BY answer IS NOT NULL,id DESC LIMIT 20"
        ))?
        .query_map([project_id], request_row)?
        .collect::<Result<_, _>>()?)
}

pub fn request(
    db: &Connection,
    project_id: &str,
    question: &str,
    actor: &str,
) -> Result<ContextRequest, Error> {
    check_project_id(project_id)?;
    let question = request_text(question)?;
    db.query_row(
        &format!(
            "INSERT INTO context_requests(project_id,question,requested_by)
         SELECT id,?2,?3 FROM projects WHERE id = ?1 AND context_enabled = 1
         RETURNING {FIELDS}"
        ),
        params![project_id, question, actor],
        request_row,
    )
    .optional()?
    .ok_or(Error::Invalid("context unavailable"))
}

pub fn answer(
    db: &Connection,
    project_id: &str,
    id: i64,
    answer: &str,
    actor: &str,
) -> Result<ContextRequest, Error> {
    check_project_id(project_id)?;
    let answer = request_text(answer)?;
    db.query_row(
        &format!(
            "UPDATE context_requests SET answer = ?3, answered_by = ?4,
         answered_at_ms = CAST(unixepoch('subsec') * 1000 AS INTEGER)
         WHERE project_id = ?1 AND id = ?2 AND answer IS NULL AND requested_by <> ?4
         AND EXISTS (SELECT 1 FROM projects WHERE id = ?1 AND context_enabled = 1)
         RETURNING {FIELDS}"
        ),
        params![project_id, id, answer, actor],
        request_row,
    )
    .optional()?
    .ok_or(Error::Invalid(
        "no open request from the other side in this context",
    ))
}

#[derive(Serialize)]
pub struct Summary {
    id: i64,
    marker: String,
    created_at_ms: i64,
    claimed_at_ms: Option<i64>,
    completed_at_ms: Option<i64>,
    prompt_source_id: Option<String>,
    reply_source_id: Option<String>,
    summary: Option<String>,
    closed_at_ms: Option<i64>,
    status: String,
}

const SUMMARY_FIELDS: &str = "id,marker,created_at_ms,claimed_at_ms,completed_at_ms,prompt_source_id,reply_source_id,summary,closed_at_ms,
    CASE WHEN closed_at_ms IS NOT NULL THEN 'closed'
         WHEN completed_at_ms IS NOT NULL THEN 'completed'
         WHEN dispatch_failed THEN 'dispatch_failed'
         WHEN claimed_at_ms IS NULL THEN 'queued'
         WHEN observed_at_ms IS NOT NULL THEN 'awaiting_reply'
         WHEN claimed_at_ms <= CAST(unixepoch('subsec') * 1000 AS INTEGER) - 60000 THEN 'delivery_uncertain'
         WHEN dispatch_at_ms IS NOT NULL THEN 'awaiting_confirmation'
         ELSE 'dispatching' END";

fn summary_row(row: &Row<'_>) -> rusqlite::Result<Summary> {
    Ok(Summary {
        id: row.get(0)?,
        marker: row.get(1)?,
        created_at_ms: row.get(2)?,
        claimed_at_ms: row.get(3)?,
        completed_at_ms: row.get(4)?,
        prompt_source_id: row.get(5)?,
        reply_source_id: row.get(6)?,
        summary: row.get(7)?,
        closed_at_ms: row.get(8)?,
        status: row.get(9)?,
    })
}

pub fn queue_summary(db: &Connection, project: &str, conversation: i64) -> Result<Summary, Error> {
    db.query_row(
        &format!(
            "INSERT INTO summary_requests(conversation_id)
        SELECT c.id FROM conversations c JOIN projects p ON p.id=c.project_id
        WHERE c.id=?2 AND p.id=?1 AND p.context_enabled AND c.sync_enabled
            AND c.summary_enabled AND c.provider IN ('chatgpt', 'gemini', 'deepseek')
        ON CONFLICT(conversation_id) WHERE summary IS NULL AND closed_at_ms IS NULL DO NOTHING
        RETURNING {SUMMARY_FIELDS}"
        ),
        params![project, conversation],
        summary_row,
    )
    .optional()?
    .ok_or(Error::Invalid(
        "summary unavailable or a request is already open",
    ))
}

pub fn summaries(db: &Connection, project: &str, conversation: i64) -> Result<Vec<Summary>, Error> {
    let snapshot = db.unchecked_transaction()?;
    require_enabled(&snapshot, project)?;
    Ok(snapshot
        .prepare(&format!(
            "SELECT {SUMMARY_FIELDS} FROM summary_requests
        WHERE conversation_id IN (SELECT id FROM conversations WHERE id=?2 AND project_id=?1)
        ORDER BY id DESC LIMIT 10"
        ))?
        .query_map(params![project, conversation], summary_row)?
        .collect::<Result<_, _>>()?)
}

pub fn set_summary_access(
    db: &Connection,
    provider: Provider,
    source: &str,
    enabled: bool,
) -> Result<(), Error> {
    if db.execute(
        "UPDATE conversations SET summary_enabled=?3 WHERE provider=?2 AND source_id=?1",
        params![source, provider.as_str(), enabled],
    )? != 1
    {
        return Err(Error::Invalid("unknown conversation"));
    }
    Ok(())
}

const SUMMARY_ROUTE: &str = "SELECT c.id FROM conversations c JOIN projects p ON p.id=c.project_id
    WHERE c.provider=?2 AND c.source_id=?1 AND c.sync_enabled AND p.context_enabled";

pub fn summary_state(
    db: &Connection,
    provider: Provider,
    source: &str,
) -> Result<(bool, Vec<Summary>), Error> {
    let snapshot = db.unchecked_transaction()?;
    let enabled = snapshot
        .query_row(
            "SELECT summary_enabled FROM conversations WHERE provider=?2 AND source_id=?1",
            params![source, provider.as_str()],
            |row| row.get(0),
        )
        .optional()?
        .unwrap_or(false);
    let entries = snapshot
        .prepare(&format!(
            "SELECT {SUMMARY_FIELDS} FROM summary_requests
        WHERE conversation_id IN ({SUMMARY_ROUTE}) ORDER BY id DESC LIMIT 50"
        ))?
        .query_map(params![source, provider.as_str()], summary_row)?
        .collect::<Result<_, _>>()?;
    Ok((enabled, entries))
}

pub fn claim_summary(
    db: &Connection,
    provider: Provider,
    source: &str,
    id: i64,
) -> Result<Summary, Error> {
    db.query_row(
        &format!(
            "UPDATE summary_requests SET claimed_at_ms=CAST(unixepoch('subsec')*1000 AS INTEGER)
        WHERE id=?3 AND claimed_at_ms IS NULL AND closed_at_ms IS NULL
        AND conversation_id IN ({SUMMARY_ROUTE} AND c.summary_enabled)
        RETURNING {SUMMARY_FIELDS}"
        ),
        params![source, provider.as_str(), id],
        summary_row,
    )
    .optional()?
    .ok_or(Error::Invalid("summary cannot be claimed"))
}

pub fn complete_summary(
    db: &Connection,
    provider: Provider,
    source: &str,
    id: i64,
    prompt: &str,
    reply: &str,
    text: &str,
) -> Result<Summary, Error> {
    let text = text.trim();
    if prompt == reply
        || [prompt, reply]
            .iter()
            .any(|id| id.is_empty() || id.len() > 128 || id.chars().any(char::is_control))
        || text.is_empty()
        || text.len() > 4096
        || text.contains('\0')
    {
        return Err(Error::Invalid("invalid summary evidence"));
    }
    db.query_row(
        &format!(
            "UPDATE summary_requests SET completed_at_ms=CAST(unixepoch('subsec')*1000 AS INTEGER),
        prompt_source_id=?4,reply_source_id=?5,summary=?6
        WHERE id=?3 AND claimed_at_ms IS NOT NULL AND summary IS NULL AND closed_at_ms IS NULL
        AND conversation_id IN ({SUMMARY_ROUTE})
        RETURNING {SUMMARY_FIELDS}"
        ),
        params![source, provider.as_str(), id, prompt, reply, text],
        summary_row,
    )
    .optional()?
    .ok_or(Error::Invalid("summary cannot be completed"))
}

pub fn close_summary(
    db: &Connection,
    project: &str,
    conversation: i64,
    id: i64,
) -> Result<Summary, Error> {
    db.query_row(
        &format!(
            "UPDATE summary_requests
            SET closed_at_ms=CAST(unixepoch('subsec')*1000 AS INTEGER)
            WHERE id=?3 AND summary IS NULL AND closed_at_ms IS NULL
              AND (claimed_at_ms IS NULL OR dispatch_failed OR
                   claimed_at_ms <= CAST(unixepoch('subsec')*1000 AS INTEGER)-60000)
              AND conversation_id IN (SELECT c.id FROM conversations c JOIN projects p
                ON p.id=c.project_id WHERE p.id=?1 AND p.context_enabled AND c.id=?2)
            RETURNING {SUMMARY_FIELDS}"
        ),
        params![project, conversation, id],
        summary_row,
    )
    .optional()?
    .ok_or(Error::Invalid(
        "summary cannot be closed yet or is outside this context",
    ))
}

pub fn summary_progress(
    db: &Connection,
    provider: Provider,
    source: &str,
    id: i64,
    progress: SummaryProgress,
) -> Result<Summary, Error> {
    let update = match progress {
        SummaryProgress::Clicked => {
            "dispatch_at_ms=COALESCE(dispatch_at_ms,CAST(unixepoch('subsec')*1000 AS INTEGER))"
        }
        SummaryProgress::Observed => {
            "observed_at_ms=COALESCE(observed_at_ms,CAST(unixepoch('subsec')*1000 AS INTEGER)),dispatch_failed=0"
        }
        SummaryProgress::Failed => {
            "dispatch_failed=(dispatch_at_ms IS NULL AND observed_at_ms IS NULL)"
        }
    };
    db.query_row(
        &format!(
            "UPDATE summary_requests SET {update}
            WHERE id=?3 AND summary IS NULL AND closed_at_ms IS NULL AND claimed_at_ms IS NOT NULL
              AND conversation_id IN ({SUMMARY_ROUTE}) RETURNING {SUMMARY_FIELDS}"
        ),
        params![source, provider.as_str(), id],
        summary_row,
    )
    .optional()?
    .ok_or(Error::Invalid("summary is no longer open"))
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SummaryProgress {
    Clicked,
    Observed,
    Failed,
}
