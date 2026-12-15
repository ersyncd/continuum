use crate::{
    context::{Error, source_id_valid},
    library::project_exists,
};
use rmcp::schemars;
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Search {
    pub project_id: String,
    pub query: String,
    pub limit: Option<u32>,
    pub filters: Option<SearchFilters>,
}

#[derive(Default, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SearchFilters {
    pub provider: Option<String>,
    pub conversation_id: Option<i64>,
    pub role: Option<SearchRole>,
    /// Inclusive local capture timestamp, in Unix milliseconds.
    pub captured_from_ms: Option<i64>,
    /// Inclusive local capture timestamp, in Unix milliseconds.
    pub captured_to_ms: Option<i64>,
    pub scope: Option<SearchScope>,
}

#[derive(Clone, Copy, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum SearchRole {
    User,
    Assistant,
}

#[derive(Clone, Copy, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum SearchScope {
    Current,
    Historical,
}

#[derive(Serialize)]
pub struct Hit {
    message_id: i64,
    conversation_id: i64,
    provider: String,
    source_conversation_id: String,
    source_message_id: Option<String>,
    source_url: Option<String>,
    role: String,
    version: i64,
    capture_position: i64,
    last_position: i64,
    captured_at_ms: i64,
    original_at_ms: Option<i64>,
    partial: bool,
    response_state: String,
    current: bool,
    ambiguous_identity: bool,
    pub excerpt: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Conversation {
    pub project_id: String,
    pub conversation_id: i64,
    pub after_message_id: Option<i64>,
    pub limit: Option<u32>,
    pub max_chars_per_message: Option<u32>,
}

#[derive(Serialize)]
pub struct CurrentMessage {
    message_id: i64,
    source_message_id: Option<String>,
    role: String,
    version: i64,
    last_position: i64,
    captured_at_ms: i64,
    original_at_ms: Option<i64>,
    partial: bool,
    response_state: String,
    ambiguous_identity: bool,
    truncated: bool,
    content: String,
}

#[derive(Serialize)]
pub struct ConversationPage {
    source_conversation_id: String,
    provider: String,
    source_url: Option<String>,
    messages: Vec<CurrentMessage>,
    next_after_message_id: Option<i64>,
}

pub fn conversation(db: &Connection, request: &Conversation) -> Result<ConversationPage, Error> {
    let limit = request.limit.unwrap_or(10);
    let chars = request.max_chars_per_message.unwrap_or(1000);
    let after = request.after_message_id.unwrap_or_default();
    if !(1..=25).contains(&limit)
        || !(1..=2000).contains(&chars)
        || request.conversation_id <= 0
        || after < 0
    {
        return Err(Error::Invalid(
            "invalid conversation ID, cursor, or context budget",
        ));
    }
    project_exists(db, &request.project_id)?;
    let mut query = db.prepare_cached(
        "SELECT c.provider, c.source_id, m.id, m.source_id, m.role, v.version,
                m.last_position, v.captured_at_ms, v.original_at_ms, v.partial,
                substr(v.content, 1, ?5), length(v.content) > ?5, v.response_state
         FROM conversations c
         LEFT JOIN messages cursor ON cursor.conversation_id = c.id AND cursor.id = ?3
         LEFT JOIN messages m ON m.conversation_id = c.id
            AND (?3 = 0 OR (m.last_position, m.id) > (cursor.last_position, cursor.id))
         LEFT JOIN message_versions v ON v.message_id = m.id AND v.version = m.current_version
         WHERE c.project_id = ?1 AND c.id = ?2 AND (?3 = 0 OR cursor.id IS NOT NULL)
         ORDER BY m.last_position, m.id LIMIT ?4",
    )?;
    let mut rows = query.query(params![
        request.project_id,
        request.conversation_id,
        after,
        limit + 1,
        chars
    ])?;
    let mut row = rows.next()?.ok_or(Error::Invalid(
        "conversation or cursor not found in project",
    ))?;
    let provider: String = row.get(0)?;
    let source_conversation_id: String = row.get(1)?;
    let mut messages = Vec::new();
    let mut next_after_message_id = None;
    while let Some(message_id) = row.get::<_, Option<i64>>(2)? {
        if messages.len() == limit as usize {
            next_after_message_id = messages
                .last()
                .map(|message: &CurrentMessage| message.message_id);
            break;
        }
        messages.push(CurrentMessage {
            message_id,
            ambiguous_identity: row.get::<_, Option<String>>(3)?.is_none(),
            source_message_id: row.get(3)?,
            role: row.get(4)?,
            version: row.get(5)?,
            last_position: row.get(6)?,
            captured_at_ms: row.get(7)?,
            original_at_ms: row.get(8)?,
            partial: row.get(9)?,
            response_state: row.get(12)?,
            content: row.get(10)?,
            truncated: row.get(11)?,
        });
        let Some(next) = rows.next()? else { break };
        row = next;
    }
    Ok(ConversationPage {
        source_url: crate::context::source_url(&provider, &source_conversation_id),
        provider,
        source_conversation_id,
        messages,
        next_after_message_id,
    })
}

pub fn search(db: &Connection, request: &Search) -> Result<Vec<Hit>, Error> {
    let limit = request.limit.unwrap_or(10);
    if !(1..=25).contains(&limit) || request.query.len() > 256 {
        return Err(Error::Invalid(
            "search limit or query length is out of range",
        ));
    }
    if request.query.contains('\0') {
        return Err(Error::Invalid("search query contains a NUL character"));
    }
    let terms: Vec<_> = request.query.split_whitespace().collect();
    if terms.is_empty() || terms.len() > 16 || !request.query.chars().any(char::is_alphanumeric) {
        return Err(Error::Invalid(
            "search needs 1 to 16 terms with letters or digits",
        ));
    }
    let defaults = SearchFilters::default();
    let filters = request.filters.as_ref().unwrap_or(&defaults);
    if filters
        .provider
        .as_deref()
        .is_some_and(|provider| !source_id_valid(provider))
        || filters.conversation_id.is_some_and(|id| id <= 0)
        || filters.captured_from_ms.is_some_and(|time| time < 0)
        || filters.captured_to_ms.is_some_and(|time| time < 0)
        || matches!(
            (filters.captured_from_ms, filters.captured_to_ms),
            (Some(from), Some(to)) if from > to
        )
    {
        return Err(Error::Invalid("invalid search filter"));
    }
    project_exists(db, &request.project_id)?;
    let literals: Vec<_> = terms
        .iter()
        .filter(|term| term.chars().any(char::is_alphanumeric))
        .map(|term| format!("\"{}\"", term.replace('"', "\"\"")))
        .collect();
    let expression = format!(
        "project:\"{}\" AND content:({})",
        request.project_id,
        literals.join(" AND ")
    );
    let (table, joins) = match filters.scope.unwrap_or(SearchScope::Current) {
        SearchScope::Current => (
            "message_fts",
            "JOIN messages m ON m.id = message_fts.rowid
             JOIN message_versions v ON v.message_id = m.id AND v.version = m.current_version",
        ),
        SearchScope::Historical => (
            "history_fts",
            "JOIN history_search_rows h ON h.id = history_fts.rowid
             JOIN messages m ON m.id = h.message_id
             JOIN message_versions v ON v.message_id = h.message_id AND v.version = h.version",
        ),
    };
    let mut query = db.prepare_cached(&format!(
        "SELECT m.id, c.id, c.provider, c.source_id, m.source_id, m.role, v.version,
            v.capture_position, m.last_position, v.captured_at_ms, v.original_at_ms, v.partial,
            snippet({table}, 1, '', '', '…', 24), v.response_state, v.version = m.current_version
         FROM {table} {joins}
         JOIN conversations c ON c.id = m.conversation_id
         WHERE {table} MATCH ?1 AND c.project_id = ?2
           AND (?4 IS NULL OR c.provider = ?4)
           AND (?5 IS NULL OR c.id = ?5)
           AND (?6 IS NULL OR m.role = ?6)
           AND (?7 IS NULL OR v.captured_at_ms >= ?7)
           AND (?8 IS NULL OR v.captured_at_ms <= ?8)
         ORDER BY bm25({table}, 0, 1), m.id, v.version LIMIT ?3",
    ))?;
    let role = filters.role.map(|role| match role {
        SearchRole::User => "user",
        SearchRole::Assistant => "assistant",
    });
    Ok(query
        .query_map(
            params![
                expression,
                request.project_id,
                limit,
                filters.provider,
                filters.conversation_id,
                role,
                filters.captured_from_ms,
                filters.captured_to_ms
            ],
            |row| {
                let provider: String = row.get(2)?;
                let source_conversation_id: String = row.get(3)?;
                let source_message_id: Option<String> = row.get(4)?;
                Ok(Hit {
                    message_id: row.get(0)?,
                    conversation_id: row.get(1)?,
                    source_url: crate::context::source_url(&provider, &source_conversation_id),
                    provider,
                    source_conversation_id,
                    ambiguous_identity: source_message_id.is_none(),
                    source_message_id,
                    role: row.get(5)?,
                    version: row.get(6)?,
                    capture_position: row.get(7)?,
                    last_position: row.get(8)?,
                    captured_at_ms: row.get(9)?,
                    original_at_ms: row.get(10)?,
                    partial: row.get(11)?,
                    response_state: row.get(13)?,
                    current: row.get(14)?,
                    excerpt: row.get::<_, String>(12)?.chars().take(800).collect(),
                })
            },
        )?
        .collect::<Result<_, _>>()?)
}

pub fn verify_history_search(db: &Connection) -> rusqlite::Result<bool> {
    db.execute(
        "INSERT INTO history_fts(history_fts) VALUES ('integrity-check')",
        [],
    )?;
    db.query_row(
        "SELECT NOT EXISTS (
            SELECT 1 FROM message_versions v JOIN messages m ON m.id = v.message_id
            JOIN conversations c ON c.id = m.conversation_id
            LEFT JOIN history_search_rows h ON h.message_id = v.message_id AND h.version = v.version
            LEFT JOIN history_fts f ON f.rowid = h.id
            WHERE (v.version <> m.current_version AND
                   (f.project IS NOT c.project_id OR f.content IS NOT v.content))
                  OR (v.version = m.current_version AND h.id IS NOT NULL)
         ) AND NOT EXISTS (
            SELECT 1 FROM history_fts f LEFT JOIN history_search_rows h ON h.id = f.rowid
            WHERE h.id IS NULL
         )",
        [],
        |row| row.get(0),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const PROJECT: &str = "11111111111111111111111111111111";
    const OTHER: &str = "22222222222222222222222222222222";

    fn fixture() -> Connection {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("PRAGMA foreign_keys = ON").unwrap();
        db.execute_batch(include_str!("../migrations/002-lite.sql"))
            .unwrap();
        db.execute_batch(include_str!("../migrations/005-capture.sql"))
            .unwrap();
        db.execute(
            "INSERT INTO projects(id, name) VALUES (?1, 'Main'), (?2, 'Other')",
            params![PROJECT, OTHER],
        )
        .unwrap();
        db.execute(
            "INSERT INTO conversations(id, project_id, provider, source_id) VALUES
                (1, ?1, 'chatgpt', 'original'), (2, ?1, 'chatgpt', 'second'),
                (3, ?2, 'chatgpt', 'isolated')",
            params![PROJECT, OTHER],
        )
        .unwrap();
        db.execute_batch(
            "INSERT INTO messages(id, conversation_id, identity, role, last_position) VALUES
                (1, 1, 'a', 'assistant', 0), (2, 1, 'b', 'user', 1),
                (3, 2, 'a', 'assistant', 0), (4, 3, 'a', 'assistant', 0);
             INSERT INTO message_versions VALUES
                (1, 1, 'jaringan cadangan', 10, NULL, 0, 1, 'streaming'),
                (1, 2, 'jaringan utama', 20, NULL, 0, 1, 'unknown'),
                (2, 1, 'jaringan enkripsi', 20, NULL, 1, 1, 'unknown'),
                (3, 1, 'jaringan pengujian', 20, NULL, 0, 1, 'unknown'),
                (4, 1, 'jaringan rahasia', 10, NULL, 0, 1, 'unknown'),
                (4, 2, 'jaringan pribadi', 20, NULL, 0, 1, 'unknown');
             UPDATE messages SET current_version = CASE WHEN id IN (1, 4) THEN 2 ELSE 1 END;",
        )
        .unwrap();
        db.execute_batch(include_str!("../migrations/006-history-search.sql"))
            .unwrap();
        db
    }

    fn request(filters: SearchFilters) -> Search {
        Search {
            project_id: PROJECT.to_owned(),
            query: "jaringan".to_owned(),
            limit: Some(10),
            filters: Some(filters),
        }
    }

    #[test]
    fn filters_compose_with_project_scope_and_validate_ranges() {
        let db = fixture();
        let mut search_request = request(SearchFilters {
            provider: Some("chatgpt".to_owned()),
            conversation_id: Some(1),
            role: Some(SearchRole::Assistant),
            captured_from_ms: Some(20),
            captured_to_ms: Some(20),
            scope: None,
        });
        let hits = search(&db, &search_request).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].message_id, 1);
        assert!(hits[0].current);
        let filters = search_request.filters.as_mut().unwrap();
        filters.conversation_id = Some(3);
        assert!(search(&db, &search_request).unwrap().is_empty());
        let filters = search_request.filters.as_mut().unwrap();
        filters.conversation_id = Some(1);
        filters.provider = Some("other".to_owned());
        assert!(search(&db, &search_request).unwrap().is_empty());
        search_request.filters.as_mut().unwrap().captured_to_ms = Some(19);
        assert!(matches!(
            search(&db, &search_request),
            Err(Error::Invalid(_))
        ));
    }

    #[test]
    fn historical_search_backfills_and_tracks_revisions_and_deletion() {
        let db = fixture();
        let historical = request(SearchFilters {
            scope: Some(SearchScope::Historical),
            ..Default::default()
        });
        let hits = search(&db, &historical).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].conversation_id, 1);
        assert_eq!(hits[0].version, 1);
        assert_eq!(hits[0].response_state, "streaming");
        assert!(!hits[0].current);
        db.execute_batch(
            "INSERT INTO message_versions VALUES (1, 3, 'jaringan terkini', 30, NULL, 0, 1, 'unknown');
             UPDATE messages SET current_version = 3 WHERE id = 1;"
        ).unwrap();
        let versions: Vec<_> = search(&db, &historical)
            .unwrap()
            .iter()
            .map(|hit| hit.version)
            .collect();
        assert_eq!(versions, vec![1, 2]);
        db.execute(
            "DELETE FROM message_versions WHERE message_id = 1 AND version = 1",
            [],
        )
        .unwrap();
        assert_eq!(search(&db, &historical).unwrap()[0].version, 2);
        db.execute("DELETE FROM conversations WHERE id = 1", [])
            .unwrap();
        assert!(search(&db, &historical).unwrap().is_empty());
        assert!(verify_history_search(&db).unwrap());
    }
}
