use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use std::{path::Path, time::Duration};

pub const SCHEMA_VERSION: i64 = 10;

pub fn open(path: &Path) -> rusqlite::Result<Connection> {
    let mut db = Connection::open(path)?;
    db.busy_timeout(Duration::from_secs(5))?;
    db.execute_batch("PRAGMA foreign_keys = ON;")?;
    let mut journal: String = db.query_row("PRAGMA journal_mode", [], |row| row.get(0))?;
    // SQLite may return BUSY immediately when two connections first enable WAL.
    let deadline = std::time::Instant::now() + Duration::from_secs(5);
    while journal != "wal" {
        match db.query_row("PRAGMA journal_mode=WAL", [], |row| row.get(0)) {
            Ok(mode) => journal = mode,
            Err(rusqlite::Error::SqliteFailure(error, _))
                if error.code == rusqlite::ErrorCode::DatabaseBusy
                    && std::time::Instant::now() < deadline =>
            {
                std::thread::sleep(Duration::from_millis(20));
            }
            Err(error) => return Err(error),
        }
        if std::time::Instant::now() >= deadline && journal != "wal" {
            return Err(rusqlite::Error::InvalidQuery);
        }
    }

    if schema_version(&db)? != SCHEMA_VERSION {
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let version = schema_version(&tx)?;
        if version == 0 {
            tx.execute_batch(include_str!("../migrations/001-proof.sql"))?;
        }
        if !(0..=SCHEMA_VERSION).contains(&version) {
            return Err(rusqlite::Error::InvalidQuery);
        }
        if version < 2 {
            tx.execute_batch(include_str!("../migrations/002-lite.sql"))?;
        }
        if version < 3 {
            tx.execute_batch(include_str!("../migrations/003-delivery.sql"))?;
        }
        if version < 4 {
            tx.execute_batch(include_str!("../migrations/004-memory.sql"))?;
        }
        if version < 5 {
            tx.execute_batch(include_str!("../migrations/005-capture.sql"))?;
        }
        if version < 6 {
            tx.execute_batch(include_str!("../migrations/006-history-search.sql"))?;
        }
        if version < 7 {
            tx.execute_batch(include_str!("../migrations/007-continuity.sql"))?;
        }
        if version < 8 {
            tx.execute_batch(include_str!("../migrations/008-catalog.sql"))?;
        }
        if version < 9 {
            tx.execute_batch(include_str!("../migrations/009-summaries.sql"))?;
        }
        if version < 10 {
            tx.execute_batch(include_str!("../migrations/010-summary-recovery.sql"))?;
        }
        tx.commit()?;
    }
    Ok(db)
}

pub fn schema_version(db: &Connection) -> rusqlite::Result<i64> {
    db.query_row("PRAGMA user_version", [], |row| row.get(0))
}

pub fn get(db: &Connection, key: &str) -> rusqlite::Result<Option<String>> {
    db.query_row(
        "SELECT value FROM test_context WHERE key = ?1",
        [key],
        |row| row.get(0),
    )
    .optional()
}

pub fn put(db: &Connection, key: &str, value: &str) -> rusqlite::Result<()> {
    db.execute(
        "INSERT INTO test_context VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

pub fn valid(key: &str, value: &str) -> bool {
    !key.is_empty() && key.len() <= 128 && value.len() <= 16 * 1024
}
