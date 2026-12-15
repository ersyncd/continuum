use crate::{
    context::{Capture, Error, Ingestion, Project, Provider, check_project_id, source_id_valid},
    continuity,
};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::Serialize;
use sha2::{Digest, Sha256};

pub fn create_project(
    db: &Connection,
    name: &str,
    description: Option<&str>,
) -> Result<Project, Error> {
    let name = name.trim();
    validate_project_name(name)?;
    if description.is_some_and(|text| text.len() > 1024 || text.contains('\0')) {
        return Err(Error::Invalid("invalid project name or description"));
    }
    Ok(db.query_row(
        "INSERT INTO projects (name, description) VALUES (?1, ?2) RETURNING id, name, description",
        params![name, description],
        project_row,
    )?)
}

pub fn rename_project(db: &Connection, id: &str, name: &str) -> Result<Project, Error> {
    check_project_id(id)?;
    let name = name.trim();
    validate_project_name(name)?;
    db.query_row(
        "UPDATE projects SET name = ?2 WHERE id = ?1 RETURNING id, name, description",
        params![id, name],
        project_row,
    )
    .optional()?
    .ok_or(Error::Invalid("unknown project"))
}

pub fn delete_project(db: &Connection, id: &str) -> Result<bool, Error> {
    check_project_id(id)?;
    let tx = rusqlite::Transaction::new_unchecked(db, TransactionBehavior::Immediate)?;
    tx.execute("DELETE FROM conversations WHERE project_id = ?1", [id])?;
    let deleted = tx.execute("DELETE FROM projects WHERE id = ?1", [id])? != 0;
    tx.commit()?;
    Ok(deleted)
}

fn validate_project_name(name: &str) -> Result<(), Error> {
    if name.is_empty() || name.len() > 160 || name.chars().any(char::is_control) {
        return Err(Error::Invalid("invalid project name"));
    }
    Ok(())
}

pub fn list_projects(db: &Connection, after: Option<&str>) -> Result<Vec<Project>, Error> {
    if let Some(id) = after {
        check_project_id(id)?;
    }
    let mut statement = db
        .prepare("SELECT id, name, description FROM projects WHERE id > ?1 ORDER BY id LIMIT 50")?;
    Ok(statement
        .query_map([after.unwrap_or("")], project_row)?
        .collect::<Result<_, _>>()?)
}

fn project_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Project> {
    Ok(Project {
        id: row.get(0)?,
        name: row.get(1)?,
        description: row.get(2)?,
    })
}

pub fn project_exists(db: &Connection, id: &str) -> Result<(), Error> {
    check_project_id(id)?;
    if db
        .query_row("SELECT 1 FROM projects WHERE id = ?1", [id], |_| Ok(()))
        .optional()?
        .is_none()
    {
        return Err(Error::Invalid("unknown project"));
    }
    Ok(())
}

type CurrentMessage = (i64, String, i64, String, Option<i64>, i64, String, bool);

pub fn ingest(db: &mut Connection, capture: &Capture) -> Result<Ingestion, Error> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let outcome = ingest_capture(&tx, capture)?;
    tx.commit()?;
    Ok(outcome)
}

pub fn ingest_auto(
    db: &mut Connection,
    mut capture: Capture,
) -> Result<(Ingestion, Project), Error> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    capture.project_id = automatic_destination(&tx, &capture)?;
    let outcome = ingest_capture(&tx, &capture)?;
    let project = tx.query_row(
        "SELECT id, name, description FROM projects WHERE id = ?1",
        [&capture.project_id],
        project_row,
    )?;
    tx.commit()?;
    Ok((outcome, project))
}

fn automatic_destination(tx: &Connection, capture: &Capture) -> Result<String, Error> {
    let existing = tx
        .query_row(
            "SELECT project_id FROM conversations WHERE provider = ?1 AND source_id = ?2",
            params![capture.provider.as_str(), capture.source_id],
            |row| row.get(0),
        )
        .optional()?;
    Ok(match existing {
        Some(id) => id,
        None => {
            let prompt = capture
                .messages
                .iter()
                .find(|message| message.role.as_str() == "user");
            let name: String = capture
                .title
                .as_deref()
                .map(|title| title.chars().take(40).collect())
                .or_else(|| {
                    if capture.provider.as_str() == "gemini" {
                        return Some("Gemini conversation".to_owned());
                    }
                    prompt.map(|message| {
                        message
                            .content
                            .split_whitespace()
                            .collect::<Vec<_>>()
                            .join(" ")
                            .chars()
                            .filter(|ch| !ch.is_control())
                            .take(40)
                            .collect()
                    })
                })
                .unwrap_or_default();
            create_project(
                tx,
                if name.trim().is_empty() {
                    "ChatGPT conversation"
                } else {
                    &name
                },
                None,
            )?
            .id
        }
    })
}

#[derive(Serialize)]
pub struct Source {
    project_id: String,
    name: String,
    enabled: bool,
    sync_enabled: bool,
}

pub fn source_status(
    db: &Connection,
    provider: Provider,
    source_id: &str,
) -> Result<Option<Source>, Error> {
    if !source_id_valid(source_id) {
        return Err(Error::Invalid("invalid source ID"));
    }
    Ok(db
        .query_row(
            "SELECT p.id,p.name,p.context_enabled,c.sync_enabled FROM conversations c
         JOIN projects p ON p.id = c.project_id WHERE c.provider = ?1 AND c.source_id = ?2",
            params![provider.as_str(), source_id],
            |row| {
                Ok(Source {
                    project_id: row.get(0)?,
                    name: row.get(1)?,
                    enabled: row.get(2)?,
                    sync_enabled: row.get(3)?,
                })
            },
        )
        .optional()?)
}

pub fn source_pause(
    db: &mut Connection,
    provider: Provider,
    source_id: &str,
    enabled: bool,
) -> Result<Source, Error> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let source =
        source_status(&tx, provider, source_id)?.ok_or(Error::Invalid("source is not linked"))?;
    if enabled {
        continuity::require_enabled(&tx, &source.project_id)?;
    }
    tx.execute(
        "UPDATE conversations SET sync_enabled = ?3 WHERE provider = ?1 AND source_id = ?2",
        params![provider.as_str(), source_id, enabled],
    )?;
    tx.commit()?;
    Ok(Source {
        sync_enabled: enabled,
        ..source
    })
}

pub fn source_link(
    db: &mut Connection,
    mut capture: Capture,
) -> Result<(Source, Ingestion), Error> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    if capture.project_id.is_empty() {
        capture.project_id = automatic_destination(&tx, &capture)?;
    }
    continuity::require_enabled(&tx, &capture.project_id)?;
    let ingestion = ingest_capture(&tx, &capture)?;
    tx.execute(
        "UPDATE conversations SET sync_enabled = 1 WHERE id = ?1",
        [ingestion.conversation_id],
    )?;
    let source = source_status(&tx, capture.provider, &capture.source_id)?
        .ok_or(Error::Invalid("source is not linked"))?;
    tx.commit()?;
    Ok((source, ingestion))
}

pub fn source_sync(db: &mut Connection, mut capture: Capture) -> Result<Ingestion, Error> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let source = source_status(&tx, capture.provider, &capture.source_id)?
        .filter(|source| source.enabled && source.sync_enabled)
        .ok_or(Error::Invalid("source sync unavailable"))?;
    capture.project_id = source.project_id;
    let ingestion = ingest_capture(&tx, &capture)?;
    tx.commit()?;
    Ok(ingestion)
}

fn ingest_capture(tx: &Connection, capture: &Capture) -> Result<Ingestion, Error> {
    capture.validate()?;
    project_exists(tx, &capture.project_id)?;
    let provider = capture.provider.as_str();
    let existing: Option<(i64, String)> = tx
        .query_row(
            "SELECT id, project_id FROM conversations WHERE provider = ?1 AND source_id = ?2",
            params![provider, capture.source_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let conversation_id = match existing {
        Some((id, project_id)) if project_id == capture.project_id => id,
        Some(_) => return Err(Error::Conflict("conversation belongs to another project")),
        None => tx.query_row(
            "INSERT INTO conversations (project_id, provider, source_id) VALUES (?1, ?2, ?3) RETURNING id",
            params![capture.project_id, provider, capture.source_id], |row| row.get(0),
        )?,
    };

    if let Some(title) = &capture.title {
        if provider == "gemini" {
            let name: String = title.trim().chars().take(40).collect();
            tx.execute(
                "UPDATE projects SET name = ?1 WHERE id = ?2 AND name = 'Gemini conversation'
                 AND EXISTS (SELECT 1 FROM conversations WHERE id = ?3 AND title IS NULL)
                 AND NOT EXISTS (SELECT 1 FROM conversations WHERE project_id = ?2 AND id <> ?3)",
                params![name, capture.project_id, conversation_id],
            )?;
        }
        tx.execute(
            "UPDATE conversations SET title = ?1 WHERE id = ?2 AND title IS NOT ?1",
            params![title.trim(), conversation_id],
        )?;
    }

    let mut outcome = Ingestion {
        conversation_id,
        seen: capture.messages.len(),
        new_versions: 0,
        ambiguous_messages: 0,
    };
    let snapshot = if capture
        .messages
        .iter()
        .any(|message| message.source_id.is_none())
    {
        let bytes = serde_json::to_vec(&capture.messages)
            .map_err(|_| Error::Invalid("cannot encode capture"))?;
        Sha256::digest(bytes)
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect()
    } else {
        String::new()
    };
    let captured_at_ms: i64 = tx.query_row(
        "SELECT CAST(unixepoch('subsec') * 1000 AS INTEGER)",
        [],
        |row| row.get(0),
    )?;
    for (position, message) in capture.messages.iter().enumerate() {
        let position = position as i64;
        let identity = match &message.source_id {
            Some(id) => format!("source:{id}"),
            None => {
                outcome.ambiguous_messages += 1;
                format!("snapshot:{snapshot}:{position}")
            }
        };
        let state: Option<CurrentMessage> = tx.prepare_cached(
            "SELECT m.id, m.role, m.current_version, v.content, v.original_at_ms, m.last_position,
                    v.response_state, v.partial
             FROM messages m JOIN message_versions v ON v.message_id = m.id AND v.version = m.current_version
             WHERE m.conversation_id = ?1 AND m.identity = ?2",
        )?.query_row(params![conversation_id, identity], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?, row.get(5)?, row.get(6)?, row.get(7)?))
        }).optional()?;
        let (id, version, original_at_ms) = match state {
            Some((_, role, ..)) if role != message.role.as_str() => {
                return Err(Error::Conflict("source message ID has conflicting roles"));
            }
            Some((id, _, version, content, old_time, last_position, response_state, partial)) => {
                let original_at_ms = message.original_at_ms.or(old_time);
                if content == message.content
                    && old_time == original_at_ms
                    && response_state == message.response_state.as_str()
                    && partial == capture.partial
                {
                    if position != last_position {
                        tx.prepare_cached("UPDATE messages SET last_position = ?1 WHERE id = ?2")?
                            .execute(params![position, id])?;
                    }
                    continue;
                }
                (id, version + 1, original_at_ms)
            }
            None => {
                let id = tx.prepare_cached(
                    "INSERT INTO messages (conversation_id, identity, source_id, role, last_position)
                     VALUES (?1, ?2, ?3, ?4, ?5) RETURNING id",
                )?.query_row(params![conversation_id, identity, message.source_id, message.role.as_str(), position], |row| row.get(0))?;
                (id, 1, message.original_at_ms)
            }
        };
        tx.prepare_cached(
            "INSERT INTO message_versions (message_id, version, content, captured_at_ms,
             original_at_ms, capture_position, partial, response_state)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        )?
        .execute(params![
            id,
            version,
            message.content,
            captured_at_ms,
            original_at_ms,
            position,
            capture.partial,
            message.response_state.as_str()
        ])?;
        tx.prepare_cached(
            "UPDATE messages SET current_version = ?1, last_position = ?2 WHERE id = ?3",
        )?
        .execute(params![version, position, id])?;
        outcome.new_versions += 1;
    }
    Ok(outcome)
}

pub fn delete_conversation(
    db: &Connection,
    project_id: &str,
    conversation_id: i64,
) -> Result<bool, Error> {
    check_project_id(project_id)?;
    if conversation_id < 1 {
        return Err(Error::Invalid("invalid conversation ID"));
    }
    Ok(db.execute(
        "DELETE FROM conversations WHERE id = ?1 AND project_id = ?2",
        params![conversation_id, project_id],
    )? != 0)
}
