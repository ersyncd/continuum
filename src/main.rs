mod catalog;
mod context;
mod continuity;
mod delivery;
mod library;
#[cfg(unix)]
mod lifecycle;
mod mcp;
mod native;
mod package;
mod retrieval;
mod store;

use std::{env, error::Error, io, io::Read, path::PathBuf, process::ExitCode};

fn browser_database() -> io::Result<Option<PathBuf>> {
    #[cfg(windows)]
    {
        let binary = env::current_exe()?;
        if let Some(runtime) = binary.parent() {
            match std::fs::read(runtime.join(".continuum-install")) {
                Ok(marker) if marker == b"continuum-windows-v1\n" => {
                    return runtime
                        .parent()
                        .map(|data| Some(data.join("context.sqlite")))
                        .ok_or_else(|| io::Error::other("missing installation data directory"));
                }
                Ok(_) => return Err(io::Error::other("invalid installation marker")),
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                Err(error) => return Err(error),
            }
        }
    }
    Ok(env::var_os("CONTINUUM_DB").map(PathBuf::from))
}

fn run() -> Result<(), Box<dyn Error>> {
    let mut args = env::args_os().skip(1);
    let mode = args
        .next()
        .ok_or("usage: continuum <mcp|mcp-proof|native-lite|native-host|sqlite-info|check|backup|restore|export|delete-project|delete-conversation|delete-message-history> DATABASE")?;
    // Brave invokes the executable with its extension origin as the first argument.
    if mode
        .to_str()
        .is_some_and(|arg| arg.starts_with("chrome-extension://"))
    {
        if let Some(path) = browser_database()? {
            return Ok(native::serve_lite(
                &mut store::open(&path)?,
                io::stdin().lock(),
                io::stdout().lock(),
            )?);
        }
        let path = env::var_os("CONTINUUM_PHASE1_DB").ok_or("CONTINUUM_PHASE1_DB is required")?;
        return Ok(native::serve(
            &store::open(&PathBuf::from(path))?,
            io::stdin().lock(),
            io::stdout().lock(),
        )?);
    }
    let path = PathBuf::from(args.next().ok_or("database path is required")?);
    match mode.to_str() {
        Some("associate-project") => {
            let args = args.collect::<Vec<_>>();
            let [project, root] = args.as_slice() else {
                return Err(
                    "usage: continuum associate-project DATABASE PROJECT_ID ABSOLUTE_ROOT".into(),
                );
            };
            delivery::associate(
                &store::open(&path)?,
                project.to_str().ok_or("invalid project ID")?,
                root.to_str().ok_or("directory path must be UTF-8")?,
            )?;
            return Ok(());
        }
        Some("add-note") => {
            if args.next().is_some() {
                return Err("usage: continuum add-note DATABASE < NOTE.json".into());
            }
            let mut input = Vec::new();
            io::stdin().take(32 * 1024 + 1).read_to_end(&mut input)?;
            if input.len() > 32 * 1024 {
                return Err("note payload too large".into());
            }
            let input = serde_json::from_slice(&input)?;
            println!("{}", delivery::submit(&store::open(&path)?, &input, true)?);
            return Ok(());
        }
        _ => {}
    }
    #[cfg(unix)]
    if let Some(
        command @ ("check"
        | "backup"
        | "restore"
        | "export"
        | "delete-project"
        | "delete-conversation"
        | "delete-message-history"),
    ) = mode.to_str()
    {
        return lifecycle::command(command, &path, &args.collect::<Vec<_>>());
    }
    if args.next().is_some() {
        return Err("unexpected argument".into());
    }

    match mode.to_str() {
        Some("mcp") => mcp::serve(path, false),
        Some("mcp-proof") => mcp::serve(path, true),
        Some("native-lite") => Ok(native::serve_lite(
            &mut store::open(&path)?,
            io::stdin().lock(),
            io::stdout().lock(),
        )?),
        Some("native-host") => Ok(native::serve(
            &store::open(&path)?,
            io::stdin().lock(),
            io::stdout().lock(),
        )?),
        Some("sqlite-info") => {
            let db = store::open(&path)?;
            let version: String = db.query_row("SELECT sqlite_version()", [], |row| row.get(0))?;
            let journal: String = db.query_row("PRAGMA journal_mode", [], |row| row.get(0))?;
            let timeout: i64 = db.query_row("PRAGMA busy_timeout", [], |row| row.get(0))?;
            println!(
                "SQLite {version}, journal={journal}, busy_timeout_ms={timeout}, FTS5 available"
            );
            Ok(())
        }
        _ => Err("unknown command".into()),
    }
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("continuum: {error}");
            ExitCode::FAILURE
        }
    }
}
