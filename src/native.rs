use crate::{
    context::{Capture, Error, Ingestion, Project, Provider},
    continuity::{self, Context, ContextRequest},
    delivery::{self, Note, State},
    library::{self, Source},
    package,
    retrieval::{self, Hit, Search},
    store,
};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::io::{self, Read, Write};

const MAX_FRAME: usize = 64 * 1024;

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
enum Request {
    Get { key: String },
    Put { key: String, value: String },
}

pub fn serve(db: &Connection, mut input: impl Read, mut output: impl Write) -> io::Result<()> {
    frames(&mut input, &mut output, MAX_FRAME, |body| handle(db, body))
}

pub fn serve_lite(db: &mut Connection, input: impl Read, output: impl Write) -> io::Result<()> {
    frames(input, output, 1024 * 1024, |body| handle_lite(db, body))
}

fn frames<T: Serialize>(
    mut input: impl Read,
    mut output: impl Write,
    max_frame: usize,
    mut handle: impl FnMut(&[u8]) -> T,
) -> io::Result<()> {
    loop {
        let mut header = [0; 4];
        if input.read(&mut header[..1])? == 0 {
            return Ok(());
        }
        input.read_exact(&mut header[1..])?;
        let length = u32::from_ne_bytes(header) as usize;
        if length > max_frame {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "frame exceeds message size limit",
            ));
        }
        let mut body = vec![0; length];
        input.read_exact(&mut body)?;
        let response = handle(&body);
        let bytes = serde_json::to_vec(&response)?;
        output.write_all(&(bytes.len() as u32).to_ne_bytes())?;
        output.write_all(&bytes)?;
        output.flush()?;
    }
}

fn handle(db: &Connection, body: &[u8]) -> Value {
    let result = match serde_json::from_slice(body) {
        Ok(Request::Get { key }) if store::valid(&key, "") => {
            store::get(db, &key).map(|value| json!({"ok": true, "value": value}))
        }
        Ok(Request::Put { key, value }) if store::valid(&key, &value) => {
            store::put(db, &key, &value).map(|()| json!({"ok": true}))
        }
        _ => return json!({"ok": false, "error": "invalid request"}),
    };
    result.unwrap_or_else(|error| {
        eprintln!(
            "Native Messaging storage error: {}",
            error
                .sqlite_error_code()
                .map_or_else(|| "unknown".into(), |code| format!("{code:?}"))
        );
        json!({"ok": false, "error": "storage operation failed"})
    })
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
enum LiteRequest {
    Health,
    ContextAccess {
        project_id: String,
        enabled: bool,
    },
    AccessStatus {
        project_id: String,
    },
    SourceStatus {
        #[serde(default)]
        provider: Provider,
        source_id: String,
    },
    SourcePause {
        #[serde(default)]
        provider: Provider,
        source_id: String,
        sync_enabled: bool,
    },
    SourceLink {
        capture: Capture,
    },
    SourceSync {
        capture: Capture,
    },
    SummaryAccess {
        #[serde(default)]
        provider: Provider,
        source_id: String,
        enabled: bool,
    },
    SummaryState {
        #[serde(default)]
        provider: Provider,
        source_id: String,
    },
    SummaryClaim {
        #[serde(default)]
        provider: Provider,
        source_id: String,
        id: i64,
    },
    SummaryProgress {
        provider: Provider,
        source_id: String,
        id: i64,
        progress: continuity::SummaryProgress,
    },
    SummaryClose {
        provider: Provider,
        source_id: String,
        id: i64,
    },
    SummaryComplete {
        #[serde(default)]
        provider: Provider,
        source_id: String,
        id: i64,
        prompt: String,
        reply: String,
        text: String,
    },
    ContextRequests {
        project_id: String,
    },
    ContextRequest {
        project_id: String,
        question: String,
    },
    ContextAnswer {
        project_id: String,
        request_id: i64,
        answer: String,
    },
    ContextPackage {
        package: package::Request,
    },
    ProjectState {
        state: State,
    },
    CreateProject {
        name: String,
        description: Option<String>,
    },
    RenameProject {
        project_id: String,
        name: String,
    },
    DeleteProject {
        project_id: String,
        confirm: bool,
    },
    IngestAuto {
        capture: Capture,
    },
    ListProjects {
        after: Option<String>,
        #[serde(default)]
        include_access: bool,
    },
    Ingest {
        capture: Capture,
    },
    Search {
        search: Search,
    },
    DeleteConversation {
        project_id: String,
        conversation_id: i64,
        confirm: bool,
    },
}

#[derive(Serialize)]
#[serde(untagged)]
enum LiteResponse {
    Summaries {
        ok: bool,
        enabled: bool,
        entries: Vec<continuity::Summary>,
    },
    Summary {
        ok: bool,
        entry: continuity::Summary,
    },
    Access {
        ok: bool,
        enabled: bool,
    },
    Source {
        ok: bool,
        source: Option<Source>,
    },
    Linked {
        ok: bool,
        source: Source,
        ingestion: Ingestion,
    },
    Contexts {
        ok: bool,
        projects: Vec<Context>,
    },
    Requests {
        ok: bool,
        requests: Vec<ContextRequest>,
    },
    Request {
        ok: bool,
        request: ContextRequest,
    },
    Health {
        ok: bool,
        version: &'static str,
        protocol: u32,
        schema: i64,
        database_id: String,
    },
    Package {
        ok: bool,
        package: Value,
    },
    Notes {
        ok: bool,
        notes: Vec<Note>,
    },
    Project {
        ok: bool,
        project: Project,
    },
    Projects {
        ok: bool,
        projects: Vec<Project>,
    },
    AutoIngested {
        ok: bool,
        ingestion: Ingestion,
        project: Project,
    },
    Ingested {
        ok: bool,
        ingestion: Ingestion,
    },
    Matches {
        ok: bool,
        hits: Vec<Hit>,
    },
    Deleted {
        ok: bool,
        deleted: bool,
    },
    Failure {
        ok: bool,
        error: String,
    },
}

fn shared_read<T>(
    db: &Connection,
    project_id: &str,
    read: impl FnOnce(&Connection) -> Result<T, Error>,
) -> Result<T, Error> {
    let tx = db.unchecked_transaction()?;
    continuity::require_enabled(&tx, project_id)?;
    read(&tx)
}

fn handle_lite(db: &mut Connection, body: &[u8]) -> LiteResponse {
    match serde_json::from_slice(body) {
        Ok(LiteRequest::Health) => health(db),
        Ok(LiteRequest::AccessStatus { project_id }) => continuity::access_status(db, &project_id)
            .map(|enabled| LiteResponse::Access { ok: true, enabled }),
        Ok(LiteRequest::ContextAccess {
            project_id,
            enabled,
        }) => continuity::set_access(db, &project_id, enabled)
            .map(|()| LiteResponse::Access { ok: true, enabled }),
        Ok(LiteRequest::SourceStatus {
            provider,
            source_id,
        }) => library::source_status(db, provider, &source_id)
            .map(|source| LiteResponse::Source { ok: true, source }),
        Ok(LiteRequest::SourcePause {
            provider,
            source_id,
            sync_enabled,
        }) => library::source_pause(db, provider, &source_id, sync_enabled).map(|source| {
            LiteResponse::Source {
                ok: true,
                source: Some(source),
            }
        }),
        Ok(LiteRequest::SourceLink { capture }) => {
            library::source_link(db, capture).map(|(source, ingestion)| LiteResponse::Linked {
                ok: true,
                source,
                ingestion,
            })
        }
        Ok(LiteRequest::SourceSync { capture }) => {
            library::source_sync(db, capture).map(|ingestion| LiteResponse::Ingested {
                ok: true,
                ingestion,
            })
        }
        Ok(LiteRequest::SummaryAccess {
            provider,
            source_id,
            enabled,
        }) => continuity::set_summary_access(db, provider, &source_id, enabled)
            .map(|()| LiteResponse::Access { ok: true, enabled }),
        Ok(LiteRequest::SummaryState {
            provider,
            source_id,
        }) => continuity::summary_state(db, provider, &source_id).map(|(enabled, entries)| {
            LiteResponse::Summaries {
                ok: true,
                enabled,
                entries,
            }
        }),
        Ok(LiteRequest::SummaryClaim {
            provider,
            source_id,
            id,
        }) => continuity::claim_summary(db, provider, &source_id, id)
            .map(|entry| LiteResponse::Summary { ok: true, entry }),
        Ok(LiteRequest::SummaryProgress {
            provider,
            source_id,
            id,
            progress,
        }) => continuity::summary_progress(db, provider, &source_id, id, progress)
            .map(|entry| LiteResponse::Summary { ok: true, entry }),
        Ok(LiteRequest::SummaryClose {
            provider,
            source_id,
            id,
        }) => db
            .query_row(
                "SELECT project_id,id FROM conversations WHERE provider=?1 AND source_id=?2",
                rusqlite::params![provider.as_str(), source_id],
                |row| Ok((row.get::<_, String>(0)?, row.get(1)?)),
            )
            .map_err(Into::into)
            .and_then(|(project, conversation)| {
                continuity::close_summary(db, &project, conversation, id)
            })
            .map(|entry| LiteResponse::Summary { ok: true, entry }),
        Ok(LiteRequest::SummaryComplete {
            provider,
            source_id,
            id,
            prompt,
            reply,
            text,
        }) => continuity::complete_summary(db, provider, &source_id, id, &prompt, &reply, &text)
            .map(|entry| LiteResponse::Summary { ok: true, entry }),
        Ok(LiteRequest::ContextRequests { project_id }) => continuity::requests(db, &project_id)
            .map(|requests| LiteResponse::Requests { ok: true, requests }),
        Ok(LiteRequest::ContextRequest {
            project_id,
            question,
        }) => continuity::request(db, &project_id, &question, "user")
            .map(|request| LiteResponse::Request { ok: true, request }),
        Ok(LiteRequest::ContextAnswer {
            project_id,
            request_id,
            answer,
        }) => continuity::answer(db, &project_id, request_id, &answer, "user")
            .map(|request| LiteResponse::Request { ok: true, request }),
        Ok(LiteRequest::ContextPackage { package: request }) => {
            package::assemble_shared(db, &request)
                .map(|package| LiteResponse::Package { ok: true, package })
        }
        Ok(LiteRequest::ProjectState { state }) => {
            shared_read(db, &state.project_id, |tx| delivery::state(tx, &state))
                .map(|notes| LiteResponse::Notes { ok: true, notes })
        }
        Ok(LiteRequest::CreateProject { name, description }) => {
            library::create_project(db, &name, description.as_deref())
                .map(|project| LiteResponse::Project { ok: true, project })
        }
        Ok(LiteRequest::RenameProject { project_id, name }) => {
            library::rename_project(db, &project_id, &name)
                .map(|project| LiteResponse::Project { ok: true, project })
        }
        Ok(LiteRequest::DeleteProject {
            project_id,
            confirm: true,
        }) => library::delete_project(db, &project_id)
            .map(|deleted| LiteResponse::Deleted { ok: true, deleted }),
        Ok(LiteRequest::DeleteProject { .. }) => {
            Err(Error::Invalid("deletion requires confirmation"))
        }
        Ok(LiteRequest::IngestAuto { capture }) => {
            library::ingest_auto(db, capture).map(|(ingestion, project)| {
                LiteResponse::AutoIngested {
                    ok: true,
                    ingestion,
                    project,
                }
            })
        }
        Ok(LiteRequest::ListProjects {
            after,
            include_access: true,
        }) => continuity::list(db, after.as_deref())
            .map(|projects| LiteResponse::Contexts { ok: true, projects }),
        Ok(LiteRequest::ListProjects {
            after,
            include_access: false,
        }) => library::list_projects(db, after.as_deref())
            .map(|projects| LiteResponse::Projects { ok: true, projects }),
        Ok(LiteRequest::Ingest { capture }) => {
            library::ingest(db, &capture).map(|ingestion| LiteResponse::Ingested {
                ok: true,
                ingestion,
            })
        }
        Ok(LiteRequest::Search { search }) => {
            shared_read(db, &search.project_id, |tx| retrieval::search(tx, &search))
                .map(|hits| LiteResponse::Matches { ok: true, hits })
        }
        Ok(LiteRequest::DeleteConversation {
            project_id,
            conversation_id,
            confirm: true,
        }) => library::delete_conversation(db, &project_id, conversation_id)
            .map(|deleted| LiteResponse::Deleted { ok: true, deleted }),
        Ok(LiteRequest::DeleteConversation { .. }) => {
            Err(Error::Invalid("deletion requires confirmation"))
        }
        Err(_) => Err(Error::Invalid("invalid request")),
    }
    .unwrap_or_else(|error| {
        if let Error::Storage(ref cause) = error {
            eprintln!(
                "Lite storage operation failed: {:?}",
                cause.sqlite_error_code()
            );
        }
        LiteResponse::Failure {
            ok: false,
            error: error.to_string(),
        }
    })
}

fn health(db: &Connection) -> Result<LiteResponse, Error> {
    let database_id: String = db.query_row(
        "SELECT id FROM database_identity WHERE singleton = 1",
        [],
        |row| row.get(0),
    )?;
    Ok(LiteResponse::Health {
        ok: true,
        version: env!("CARGO_PKG_VERSION"),
        protocol: 1,
        schema: store::schema_version(db)?,
        database_id,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn oversized_header_is_rejected_before_reading_a_body() {
        let db = Connection::open_in_memory().unwrap();
        let input = ((MAX_FRAME + 1) as u32).to_ne_bytes();
        let mut output = Vec::new();
        let error = serve(&db, &input[..], &mut output).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::InvalidData);
        assert!(output.is_empty());
    }

    #[test]
    fn malformed_frame_at_size_limit_returns_one_error_response() {
        let db = Connection::open_in_memory().unwrap();
        let mut input = (MAX_FRAME as u32).to_ne_bytes().to_vec();
        input.resize(4 + MAX_FRAME, b'x');
        let mut output = Vec::new();
        serve(&db, &input[..], &mut output).unwrap();

        let length = u32::from_ne_bytes(output[..4].try_into().unwrap()) as usize;
        assert_eq!(output.len(), 4 + length);
        assert_eq!(
            serde_json::from_slice::<Value>(&output[4..]).unwrap(),
            json!({"ok": false, "error": "invalid request"})
        );
    }
}
