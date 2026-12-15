use crate::{
    context::{Error, check_project_id},
    delivery::{CURRENT, EVIDENCE_AVAILABLE},
};
use rmcp::schemars;
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CatalogRequest {
    pub project_id: Option<String>,
    pub before_conversation_id: Option<i64>,
    pub limit: Option<u32>,
}

#[derive(Serialize)]
pub struct CatalogPage {
    untrusted_reference_data: bool,
    conversations: Vec<Card>,
    next_before_conversation_id: Option<i64>,
}

#[derive(Serialize)]
struct Card {
    project_id: String,
    conversation_id: i64,
    provider: String,
    title: String,
    title_source: &'static str,
    description: Vec<Point>,
}

#[derive(Serialize)]
struct Point {
    kind: String,
    excerpt: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    note_id: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    message_id: Option<i64>,
}

pub fn list(db: &Connection, request: &CatalogRequest) -> Result<CatalogPage, Error> {
    if let Some(id) = &request.project_id {
        check_project_id(id)?;
    }
    let limit = request.limit.unwrap_or(10) as usize;
    if !(1..=20).contains(&limit) || request.before_conversation_id.is_some_and(|id| id < 1) {
        return Err(Error::Invalid("invalid catalog limit or cursor"));
    }

    let snapshot = db.unchecked_transaction()?;
    // Both discovery and descriptions use the same view of the access switch.
    let rows = snapshot
        .prepare(
            "SELECT c.project_id, c.id, c.title, c.provider FROM conversations c
             JOIN projects p ON p.id=c.project_id AND p.context_enabled=1
             WHERE (?1 IS NULL OR c.project_id=?1) AND (?2 IS NULL OR c.id<?2)
             ORDER BY c.id DESC LIMIT ?3",
        )?
        .query_map(
            params![
                request.project_id,
                request.before_conversation_id,
                limit as u32 + 1
            ],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, Option<String>>(2)?,
                    row.get::<_, String>(3)?,
                ))
            },
        )?
        .collect::<Result<Vec<_>, _>>()?;
    let next_before_conversation_id = (rows.len() > limit).then(|| rows[limit - 1].1);
    let notes_sql = format!(
        "SELECT n.id, n.kind, substr(n.text,1,300) FROM project_notes n
         WHERE n.project_id=?1 AND {CURRENT} AND ({EVIDENCE_AVAILABLE})=1
           AND n.kind IN ('requirement','constraint','fact','preference',
               'approved_decision','pending_task','in_progress_task','blocked_task','blocker','handoff')
           AND ((n.evidence_type='conversation' AND n.evidence_id=?2)
                OR (n.evidence_type IN ('message','message_version') AND EXISTS (
                    SELECT 1 FROM messages m WHERE m.id=n.evidence_id AND m.conversation_id=?2)))
         ORDER BY CASE n.kind WHEN 'requirement' THEN 0 WHEN 'constraint' THEN 1
                  WHEN 'approved_decision' THEN 2 ELSE 3 END, n.id DESC LIMIT 3"
    );
    let mut conversations = Vec::with_capacity(rows.len().min(limit));
    for (project_id, conversation_id, provider_title, provider) in rows.into_iter().take(limit) {
        let mut description = snapshot
            .prepare_cached(&notes_sql)?
            .query_map(params![project_id, conversation_id], |row| {
                Ok(Point {
                    note_id: Some(row.get(0)?),
                    kind: row.get(1)?,
                    excerpt: compact(&row.get::<_, String>(2)?, 180),
                    message_id: None,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let prompts = if provider_title.is_none() || description.len() < 3 {
            prompt_excerpts(&snapshot, conversation_id)?
        } else {
            Vec::new()
        };
        let (title, title_source) = match provider_title {
            Some(title) => (title, "provider_page"),
            None => match prompts.first() {
                Some(point) => (compact(&point.excerpt, 60), "user_excerpt"),
                None => ("Untitled conversation".into(), "placeholder"),
            },
        };
        for point in prompts {
            if description.len() < 3
                && !description
                    .iter()
                    .any(|existing| existing.excerpt == point.excerpt)
            {
                description.push(point);
            }
        }
        conversations.push(Card {
            project_id,
            conversation_id,
            title,
            title_source,
            provider,
            description,
        });
    }
    snapshot.commit()?;
    Ok(CatalogPage {
        untrusted_reference_data: true,
        conversations,
        next_before_conversation_id,
    })
}

fn prompt_excerpts(db: &Connection, conversation_id: i64) -> rusqlite::Result<Vec<Point>> {
    db.prepare_cached(
        "SELECT m.id, substr(v.content,1,300)
         FROM messages m JOIN message_versions v ON v.message_id=m.id AND v.version=m.current_version
         WHERE m.id IN (
             SELECT min(id) FROM messages WHERE conversation_id=?1 AND role='user'
             UNION
             SELECT max(id) FROM messages WHERE conversation_id=?1 AND role='user'
         ) ORDER BY m.id",
    )?
    .query_map([conversation_id], |row| Ok(Point {
        note_id: None,
        kind: "user_excerpt".into(),
        excerpt: compact(&row.get::<_, String>(1)?, 180),
        message_id: Some(row.get(0)?),
    }))?.collect()
}

fn compact(text: &str, max_chars: usize) -> String {
    let normalized = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut chars = normalized.chars();
    let mut excerpt: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        excerpt.push('…');
    }
    excerpt
}
