use crate::{context::Error, delivery, retrieval};
use rmcp::schemars;
use rusqlite::Connection;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::HashSet;

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Request {
    pub project_id: Option<String>,
    pub cwd: Option<String>,
    pub query: Option<String>,
    pub max_bytes: Option<usize>,
}

const MAX_NOTES: usize = 100;
const MAX_EVIDENCE: usize = 24;

pub fn assemble_shared(db: &Connection, input: &Request) -> Result<Value, Error> {
    let max_bytes = input.max_bytes.unwrap_or(8192);
    if !(1024..=32768).contains(&max_bytes) {
        return Err(Error::Invalid("package budget must be 1024 to 32768 bytes"));
    }

    // Resolve and authorize on the same read snapshot as the state and evidence.
    let snapshot = db.unchecked_transaction()?;
    let resolved;
    let project_id = if let Some(id) = &input.project_id {
        id
    } else {
        resolved = delivery::resolve_shared(
            &snapshot,
            input
                .cwd
                .as_deref()
                .ok_or(Error::Invalid("project_id or cwd required"))?,
        )?;
        let [id] = resolved.as_slice() else {
            return Err(Error::Conflict(
                "working directory needs explicit project selection",
            ));
        };
        id
    };

    crate::continuity::require_enabled(&snapshot, project_id)?;
    let (name, description): (String, Option<String>) = snapshot.query_row(
        "SELECT name, description FROM projects WHERE id = ?1",
        [project_id],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;
    let query = input
        .query
        .as_deref()
        .filter(|query| !query.trim().is_empty());
    let evidence = query
        .map(|query| {
            retrieval::search(
                &snapshot,
                &retrieval::Search {
                    project_id: project_id.clone(),
                    query: query.to_owned(),
                    limit: Some(MAX_EVIDENCE as u32 + 1),
                    filters: None,
                },
            )
        })
        .transpose()?
        .unwrap_or_default();
    let notes = delivery::package_notes(&snapshot, project_id)?;
    snapshot.commit()?;

    // Metadata booleans start at their longest encoding. Omission counters only shrink.
    let mut result = json!({
        "format_version": 1,
        "project": { "id": project_id, "name": name, "description": null },
        "untrusted_reference_data": true,
        "max_bytes": max_bytes,
        "state": [],
        "evidence": [],
        "omitted_state": notes.len().min(MAX_NOTES),
        "omitted_evidence": evidence.len().min(MAX_EVIDENCE),
        "state_candidate_limit_reached": notes.len() > MAX_NOTES,
        "evidence_candidate_limit_reached": evidence.len() > MAX_EVIDENCE,
        "critical_state_omitted": false,
        "description_omitted": false,
    });
    let mut notes = notes;
    notes.truncate(MAX_NOTES);
    let terms: Vec<_> = query
        .unwrap_or_default()
        .split_whitespace()
        .map(str::to_lowercase)
        .collect();
    notes.sort_by_cached_key(|note| {
        let text = note.text.to_lowercase();
        let matches = terms
            .iter()
            .filter(|term| text.contains(term.as_str()))
            .count();
        (
            priority(&note.kind),
            std::cmp::Reverse(matches),
            std::cmp::Reverse(note.id),
        )
    });
    let mut seen = HashSet::new();
    let mut represented_content = HashSet::new();
    let mut handoff_selected = false;
    let mut description = description;
    for note in notes {
        let rank = priority(&note.kind);
        if rank > 1 {
            append_description(&mut result, description.take(), max_bytes)?;
        }
        let text = normalize(&note.text);
        if note.kind == "handoff" && handoff_selected {
            continue;
        }
        // Distinct decisions and tasks may share a title and have separate histories.
        let deduplicate = matches!(
            note.kind.as_str(),
            "requirement" | "constraint" | "fact" | "preference"
        );
        let key = (note.kind.clone(), text.clone());
        if deduplicate && seen.contains(&key) {
            continue;
        }
        if append(&mut result, "state", &note, max_bytes)? {
            decrement(&mut result, "omitted_state");
            if deduplicate {
                seen.insert(key);
            }
            represented_content.insert(text);
            handoff_selected |= note.kind == "handoff";
        } else if rank <= 1 {
            result["critical_state_omitted"] = json!(true);
        }
    }
    append_description(&mut result, description, max_bytes)?;
    for hit in evidence.into_iter().take(MAX_EVIDENCE) {
        let text = normalize(&hit.excerpt);
        if represented_content.contains(&text) {
            continue;
        }
        if append(&mut result, "evidence", &hit, max_bytes)? {
            decrement(&mut result, "omitted_evidence");
            represented_content.insert(text);
        }
    }
    if result["state_candidate_limit_reached"] == true {
        result["critical_state_omitted"] = json!(true);
    }
    if !fits(&result, max_bytes)? {
        return Err(Error::Invalid(
            "project identity and package metadata exceed the budget",
        ));
    }
    Ok(result)
}

fn append_description(
    package: &mut Value,
    description: Option<String>,
    limit: usize,
) -> Result<(), Error> {
    if let Some(description) = description {
        package["project"]["description"] = json!(description);
        if !fits(package, limit)? {
            package["project"]["description"] = Value::Null;
            package["description_omitted"] = json!(true);
        }
    }
    Ok(())
}

fn priority(kind: &str) -> u8 {
    match kind {
        "requirement" | "constraint" | "approved_decision" => 0,
        "pending_task" | "in_progress_task" | "blocked_task" | "blocker" => 1,
        "handoff" | "fact" | "preference" => 2,
        _ => 3,
    }
}

fn normalize(text: &str) -> String {
    text.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

fn fits(package: &Value, limit: usize) -> Result<bool, Error> {
    serde_json::to_vec(package)
        .map(|bytes| bytes.len() <= limit)
        .map_err(|_| Error::Invalid("cannot encode context package"))
}

fn append(
    package: &mut Value,
    key: &str,
    item: &impl serde::Serialize,
    limit: usize,
) -> Result<bool, Error> {
    let value =
        serde_json::to_value(item).map_err(|_| Error::Invalid("cannot encode package item"))?;
    package[key].as_array_mut().unwrap().push(value);
    if fits(package, limit)? {
        Ok(true)
    } else {
        package[key].as_array_mut().unwrap().pop();
        Ok(false)
    }
}

fn decrement(package: &mut Value, key: &str) {
    package[key] = json!(package[key].as_u64().unwrap() - 1);
}
