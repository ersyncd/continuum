use crate::{context::check_project_id, library, store};
use rusqlite::{
    Connection, OpenFlags,
    backup::{Backup, StepResult},
    params,
};
#[cfg(unix)]
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
use std::{
    error::Error,
    ffi::OsStr,
    fs::{self, DirBuilder, File, OpenOptions},
    io::{BufWriter, Write},
    path::{Path, PathBuf},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

type Result<T> = std::result::Result<T, Box<dyn Error>>;

struct Staging(PathBuf);

impl Staging {
    fn new(destination: &Path) -> Result<Self> {
        let parent = destination
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .unwrap_or(Path::new("."));
        let stamp = SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos();
        let dir = parent.join(format!(".continuum-{}-{stamp}", std::process::id()));
        let mut builder = DirBuilder::new();
        #[cfg(unix)]
        builder.mode(0o700);
        builder.create(&dir)?;
        Ok(Self(dir))
    }
}

impl Drop for Staging {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn open_source(path: &Path) -> Result<Connection> {
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    db.busy_timeout(Duration::from_secs(5))?;
    db.execute_batch("PRAGMA trusted_schema = OFF; BEGIN;")?;
    let version = store::schema_version(&db)?;
    if !(2..=store::SCHEMA_VERSION).contains(&version) {
        return Err("unsupported Continuum database schema".into());
    }
    let reference = Connection::open_in_memory()?;
    reference.execute_batch(include_str!("../migrations/001-proof.sql"))?;
    reference.execute_batch(include_str!("../migrations/002-lite.sql"))?;
    if version >= 3 {
        reference.execute_batch(include_str!("../migrations/003-delivery.sql"))?;
    }
    if version >= 4 {
        reference.execute_batch(include_str!("../migrations/004-memory.sql"))?;
    }
    if version >= 5 {
        reference.execute_batch(include_str!("../migrations/005-capture.sql"))?;
    }
    if version >= 6 {
        reference.execute_batch(include_str!("../migrations/006-history-search.sql"))?;
    }
    if version >= 7 {
        reference.execute_batch(include_str!("../migrations/007-continuity.sql"))?;
    }
    if version >= 8 {
        reference.execute_batch(include_str!("../migrations/008-catalog.sql"))?;
    }
    if version >= 9 {
        reference.execute_batch(include_str!("../migrations/009-summaries.sql"))?;
    }
    if version >= 10 {
        reference.execute_batch(include_str!("../migrations/010-summary-recovery.sql"))?;
    }
    if schema(&db)? != schema(&reference)? {
        return Err("database objects differ from the Continuum schema".into());
    }
    Ok(db)
}

type SchemaObject = (String, String, Option<String>);

fn schema(db: &Connection) -> rusqlite::Result<Vec<SchemaObject>> {
    db.prepare("SELECT type, name, sql FROM sqlite_schema ORDER BY type, name")?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?
        .collect()
}

fn verify(db: &mut Connection) -> Result<()> {
    let tx = db.transaction()?;
    let mut integrity = tx.prepare("PRAGMA integrity_check")?;
    let mut rows = integrity.query([])?;
    if rows
        .next()?
        .map(|row| row.get::<_, String>(0))
        .transpose()?
        .as_deref()
        != Some("ok")
        || rows.next()?.is_some()
    {
        return Err("SQLite integrity check failed".into());
    }
    drop(rows);
    drop(integrity);
    if tx.prepare("PRAGMA foreign_key_check")?.exists([])? {
        return Err("foreign key check failed".into());
    }
    tx.execute(
        "INSERT INTO message_fts(message_fts) VALUES ('integrity-check')",
        [],
    )?;
    let mismatch: bool = tx.query_row(
        "SELECT EXISTS (
            SELECT 1 FROM messages m JOIN conversations c ON c.id = m.conversation_id
            LEFT JOIN message_versions v ON m.id = v.message_id AND m.current_version = v.version
            LEFT JOIN message_fts f ON f.rowid = m.id
            WHERE v.version IS NULL OR f.project IS NOT c.project_id OR f.content IS NOT v.content
        ) OR EXISTS (
            SELECT 1 FROM message_fts f LEFT JOIN messages m ON m.id = f.rowid WHERE m.id IS NULL
        )",
        [],
        |row| row.get(0),
    )?;
    if mismatch {
        return Err("current messages and FTS5 entries disagree".into());
    }
    if store::schema_version(&tx)? >= 4
        && tx
            .prepare(
                "SELECT 1 FROM project_notes n JOIN project_notes older
         ON older.id=n.target_id OR older.id=n.supersedes_id
         WHERE older.project_id<>n.project_id OR older.id>=n.id",
            )?
            .exists([])?
    {
        return Err("invalid structured memory relationship".into());
    }
    if store::schema_version(&tx)? >= 6 && !crate::retrieval::verify_history_search(&tx)? {
        return Err("historical message versions and FTS5 entries disagree".into());
    }
    tx.rollback()?;
    Ok(())
}

fn create_private_file(path: &Path) -> std::io::Result<File> {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    options.mode(0o600);
    options.open(path)
}

fn snapshot(source: &Path, output: &Path) -> Result<()> {
    let from = open_source(source)?;
    create_private_file(output)?;
    let mut to = Connection::open(output)?;
    {
        let backup = Backup::new(&from, &mut to)?;
        let deadline = Instant::now() + Duration::from_secs(5);
        loop {
            match backup.step(256)? {
                StepResult::Done => break,
                StepResult::More => {}
                _ if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(20)),
                _ => return Err("SQLite backup remained busy".into()),
            }
        }
    }
    drop(from);
    to.execute_batch("PRAGMA trusted_schema = OFF;")?;
    to.query_row("PRAGMA journal_mode=DELETE", [], |row| {
        row.get::<_, String>(0)
    })?;
    verify(&mut to)?;
    to.close().map_err(|(_, error)| error)?;
    Ok(())
}

fn ensure_unused(destination: &Path) -> Result<()> {
    for suffix in ["", "-wal", "-shm", "-journal"] {
        let mut candidate = destination.as_os_str().to_owned();
        candidate.push(suffix);
        match fs::symlink_metadata(candidate) {
            Ok(_) => return Err("destination or SQLite sidecar already exists".into()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.into()),
        }
    }
    Ok(())
}

fn publish(staged: &Path, destination: &Path) -> Result<()> {
    OpenOptions::new().write(true).open(staged)?.sync_all()?;
    fs::hard_link(staged, destination)?;
    #[cfg(unix)]
    {
        let parent = destination
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .unwrap_or(Path::new("."));
        File::open(parent)?.sync_all()?;
    }
    Ok(())
}

fn export(source: &Path, destination: &Path) -> Result<()> {
    let db = open_source(source)?;
    let mut file = BufWriter::new(create_private_file(destination)?);
    writeln!(file, r#"{{"type":"continuum_export","version":1}}"#)?;
    let schema_version = store::schema_version(&db)?;
    if schema_version >= 3 {
        let notes = if schema_version >= 4 {
            format!("SELECT json_object('type','note','id',id,'project_id',project_id,'kind',kind,'text',text,
             'author',author,'created_at_ms',created_at_ms,'target_id',target_id,'supersedes_id',supersedes_id,
             'evidence_type',evidence_type,'evidence_id',evidence_id,'evidence_version',evidence_version,
             'evidence_reference',evidence_reference,'evidence_available',json(CASE ({}) WHEN 1 THEN 'true'
                WHEN 0 THEN 'false' ELSE 'null' END)) FROM project_notes n ORDER BY id", crate::delivery::EVIDENCE_AVAILABLE)
        } else {
            "SELECT json_object('type','note','id',id,'project_id',project_id,'kind',kind,'text',text,
             'author',author,'created_at_ms',created_at_ms) FROM project_notes ORDER BY id".to_owned()
        };
        for sql in [
            "SELECT json_object('type','repository','project_id',project_id,'root',root) FROM project_repositories ORDER BY project_id,root",
            &notes,
        ] {
            for row in db
                .prepare(sql)?
                .query_map([], |row| row.get::<_, String>(0))?
            {
                writeln!(file, "{}", row?)?;
            }
        }
    }
    let response_state = if schema_version >= 5 {
        ",'response_state',response_state"
    } else {
        ""
    };
    let versions = format!(
        "SELECT json_object('type','version','message_id',message_id,'version',version,'content',content,
         'captured_at_ms',captured_at_ms,'original_at_ms',original_at_ms,'capture_position',capture_position,
         'partial',json(CASE partial WHEN 1 THEN 'true' ELSE 'false' END){response_state})
         FROM message_versions ORDER BY message_id,version"
    );

    let (project_access, source_sync) = if schema_version >= 7 {
        (
            ",'enabled',json(iif(context_enabled,'true','false'))",
            ",'sync_enabled',json(iif(sync_enabled,'true','false'))",
        )
    } else {
        ("", "")
    };
    let projects = format!(
        "SELECT json_object('type','project','id',id,'name',name,'description',description{project_access}) FROM projects ORDER BY id"
    );
    let source_title = if schema_version >= 8 {
        ",'title',title"
    } else {
        ""
    };
    let summary_access = if schema_version >= 9 {
        ",'summary_enabled',summary_enabled"
    } else {
        ""
    };
    let conversations = format!(
        "SELECT json_object('type','conversation','id',id,'project_id',project_id,'provider',provider,'source_id',source_id{source_sync}{source_title}{summary_access}) FROM conversations ORDER BY id"
    );
    let mut queries = vec![
        projects.as_str(),
        conversations.as_str(),
        "SELECT json_object('type','message','id',id,'conversation_id',conversation_id,'source_id',source_id,'role',role,'current_version',current_version,'last_position',last_position) FROM messages ORDER BY id",
        &versions,
    ];
    if schema_version >= 7 {
        queries.push("SELECT json_object('type','context_request','id',id,'project_id',project_id,'question',question,'requested_by',requested_by,'created_at_ms',created_at_ms,'answer',answer,'answered_by',answered_by,'answered_at_ms',answered_at_ms) FROM context_requests ORDER BY id");
    }
    if schema_version >= 10 {
        queries.push("SELECT json_object('type','summary_request','id',id,'conversation_id',conversation_id,'marker',marker,'created_at_ms',created_at_ms,'claimed_at_ms',claimed_at_ms,'completed_at_ms',completed_at_ms,'prompt_source_id',prompt_source_id,'reply_source_id',reply_source_id,'summary',summary,'closed_at_ms',closed_at_ms,'dispatch_at_ms',dispatch_at_ms,'observed_at_ms',observed_at_ms,'dispatch_failed',dispatch_failed) FROM summary_requests ORDER BY id");
    } else if schema_version >= 9 {
        queries.push("SELECT json_object('type','summary_request','id',id,'conversation_id',conversation_id,'marker',marker,'created_at_ms',created_at_ms,'claimed_at_ms',claimed_at_ms,'completed_at_ms',completed_at_ms,'prompt_source_id',prompt_source_id,'reply_source_id',reply_source_id,'summary',summary) FROM summary_requests ORDER BY id");
    }
    for sql in queries {
        let mut statement = db.prepare(sql)?;
        let mut rows = statement.query([])?;
        while let Some(row) = rows.next()? {
            let line: String = row.get(0)?;
            writeln!(file, "{line}")?;
        }
    }
    file.flush()?;
    Ok(())
}

pub fn command(mode: &str, source: &Path, tail: &[std::ffi::OsString]) -> Result<()> {
    match (mode, tail) {
        ("check", []) => {
            // FTS5 integrity-check uses INSERT syntax. Run it on a disposable snapshot.
            let anchor = std::env::temp_dir().join("continuum-check");
            let stage = Staging::new(&anchor)?;
            snapshot(source, &stage.0.join("database"))?;
            println!("SQLite, foreign keys, and FTS5 integrity verified");
        }
        ("backup" | "restore" | "export", [destination]) => {
            let destination = Path::new(destination);
            ensure_unused(destination)?;
            let stage = Staging::new(destination)?;
            let staged = stage.0.join("output");
            if mode == "export" {
                export(source, &staged)?;
            } else {
                snapshot(source, &staged)?;
            }
            ensure_unused(destination)?;
            publish(&staged, destination)?;
        }
        ("delete-project", [project, confirm])
        | ("delete-conversation" | "delete-message-history", [project, _, confirm])
            if confirm == OsStr::new("--confirm") =>
        {
            let project = project.to_str().ok_or("invalid project ID")?;
            check_project_id(project)?;
            drop(open_source(source)?);
            let db = store::open(source)?;
            let deleted = match mode {
                "delete-project" => usize::from(library::delete_project(&db, project)?),
                "delete-conversation" => usize::from(library::delete_conversation(
                    &db, project, positive_id(&tail[1])?,
                )?),
                _ => db.execute(
                    "DELETE FROM message_versions
                     WHERE message_id = ?1 AND EXISTS (
                        SELECT 1 FROM messages m JOIN conversations c ON m.conversation_id = c.id
                        WHERE m.id = ?1 AND c.project_id = ?2 AND m.current_version <> message_versions.version
                     )",
                    params![positive_id(&tail[1])?, project],
                )?,
            };
            println!("Deleted {deleted} row(s) at the selected scope");
        }
        _ => return Err("expected check DB; backup|restore|export SOURCE NEW_DESTINATION; delete-project DB PROJECT --confirm; or delete-conversation|delete-message-history DB PROJECT ID --confirm".into()),
    }
    Ok(())
}

fn positive_id(value: &OsStr) -> Result<i64> {
    let id: i64 = value.to_str().ok_or("invalid ID")?.parse()?;
    if id < 1 {
        return Err("ID must be positive".into());
    }
    Ok(id)
}
