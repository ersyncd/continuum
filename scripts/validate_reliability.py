#!/usr/bin/env python3
"""Validate installation and the local data lifecycle with disposable files."""

import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import tomllib

from validate import ROOT, Rpc, child, decode_frames, frame
from validate_lite import capture, message, native, search

BINARY = ROOT / "target/release/continuum"


def run(command, *arguments, ok=True, **kwargs):
    result = subprocess.run([command, *arguments], capture_output=True, timeout=20, **kwargs)
    assert (result.returncode == 0) == ok, result.stderr.decode(errors="replace")
    return result


def summary_upgrade(work):
    database = work / "schema-nine.sqlite"
    with sqlite3.connect(database) as connection:
        for migration in sorted((ROOT / "migrations").glob("00*.sql")):
            connection.executescript(migration.read_text())
        project, = connection.execute("INSERT INTO projects(name) VALUES ('Recovery') RETURNING id").fetchone()
        conversation, = connection.execute(
            "INSERT INTO conversations(project_id,provider,source_id) VALUES (?,'gemini','recovery') RETURNING id",
            (project,),
        ).fetchone()
        connection.execute(
            "INSERT INTO summary_requests(conversation_id,claimed_at_ms) VALUES (?,1)", (conversation,),
        )
        original = connection.execute("SELECT id,marker,claimed_at_ms FROM summary_requests").fetchone()
    run(BINARY, "sqlite-info", database)
    with sqlite3.connect(database) as connection:
        assert connection.execute("PRAGMA user_version").fetchone() == (10,)
        assert connection.execute(
            "SELECT id,marker,claimed_at_ms,closed_at_ms FROM summary_requests"
        ).fetchone() == (*original, None)
    run(BINARY, "check", database)


def legacy_restore(work):
    source, recovered = work / "legacy.sqlite", work / "legacy-recovered.sqlite"
    with sqlite3.connect(source) as connection:
        for filename in ("001-proof.sql", "002-lite.sql", "003-delivery.sql"):
            connection.executescript((ROOT / "migrations" / filename).read_text())
        project, = connection.execute(
            "INSERT INTO projects(name) VALUES ('Legacy') RETURNING id"
        ).fetchone()
        note_id, = connection.execute(
            "INSERT INTO project_notes (project_id,kind,text,author,created_at_ms) "
            "VALUES (?,'approved_decision','Legacy decision','user',123) RETURNING id",
            (project,),
        ).fetchone()
        conversation_id, = connection.execute(
            "INSERT INTO conversations(project_id,provider,source_id) "
            "VALUES (?,'chatgpt','legacy-fixture') RETURNING id", (project,),
        ).fetchone()
        message_id, = connection.execute(
            "INSERT INTO messages(conversation_id,identity,source_id,role,last_position) "
            "VALUES (?,'legacy-identity','legacy-provider-id','user',0) RETURNING id",
            (conversation_id,),
        ).fetchone()
        connection.executemany(
            "INSERT INTO message_versions(message_id,version,content,captured_at_ms,capture_position,partial) "
            "VALUES (?,?,?,456,0,1)",
            [(message_id, 1, "legacyawal"), (message_id, 2, "legacycurrent")],
        )
        connection.execute("UPDATE messages SET current_version=2 WHERE id=?", (message_id,))
    run(BINARY, "restore", source, recovered)
    with sqlite3.connect(recovered) as connection:
        assert connection.execute("PRAGMA user_version").fetchone() == (3,)
    projects = native(BINARY, recovered, {"op": "list_projects"})["projects"]
    assert [entry["id"] for entry in projects] == [project]
    with sqlite3.connect(recovered) as connection:
        assert connection.execute("PRAGMA user_version").fetchone() == (10,)
        assert connection.execute(
            "SELECT id,text,author,created_at_ms,target_id,supersedes_id,evidence_type FROM project_notes"
        ).fetchall() == [(note_id, "Legacy decision", "user", 123, None, None, None)]
        assert connection.execute(
            "SELECT version,content,captured_at_ms,response_state FROM message_versions "
            "WHERE message_id=? ORDER BY version", (message_id,),
        ).fetchall() == [(1, "legacyawal", 456, "unknown"), (2, "legacycurrent", 456, "unknown")]
        assert connection.execute("SELECT content FROM history_fts").fetchall() == [("legacyawal",)]
        assert connection.execute("SELECT content FROM message_fts").fetchall() == [("legacycurrent",)]
    run(BINARY, "check", recovered)


def lifecycle(work):
    work.mkdir()
    db, backup, restored, exported = [work / name for name in ("db", "backup", "restored", "export.jsonl")]
    project, other = [
        native(BINARY, db, {"op": "create_project", "name": name})["project"]["id"]
        for name in ("Original", "Other")
    ]
    run(BINARY, "associate-project", db, project, work.resolve())
    note = {"project_id": project, "kind": "approved_decision", "text": "Synthetic decision"}
    note_id = json.loads(run(BINARY, "add-note", db, input=json.dumps(note).encode()).stdout)
    with sqlite3.connect(db) as writer:
        writer.execute("SELECT count(*) FROM projects").fetchone()
        for value in ("revisionawal", "revisionlatest"):
            saved = native(BINARY, db, capture(project, "source", message("stable", value)))["ingestion"]
        native(BINARY, db, capture(other, "othersource", message("stable", "othermarker")))
        hit, = native(BINARY, db, search(project, "revisionlatest"))["hits"]
        mid = str(hit["message_id"])
        evidence_note = {
            "project_id": project, "kind": "fact", "text": "Historical evidence",
            "evidence": {"type": "message_version", "id": int(mid), "version": 1},
        }
        evidence_note_id = json.loads(run(BINARY, "add-note", db, input=json.dumps(evidence_note).encode()).stdout)
        writer.execute("BEGIN IMMEDIATE")
        writer.execute("UPDATE projects SET name='uncommitted' WHERE id=?", (project,))
        assert Path(str(db) + "-wal").stat().st_size > 0
        run(BINARY, "backup", db, backup)
        run(BINARY, "check", db)
        writer.rollback()
    run(BINARY, "restore", backup, restored)
    run(BINARY, "check", restored)
    run(BINARY, "backup", db, backup, ok=False)
    run(BINARY, "restore", backup, db, ok=False)
    unsafe = work / "unsafe"
    Path(str(unsafe) + "-wal").touch()
    run(BINARY, "restore", backup, unsafe, ok=False)
    assert not unsafe.exists()
    assert not list(work.glob(".continuum-*"))
    for file in (backup, restored):
        assert file.stat().st_mode & 0o777 == 0o600
        with sqlite3.connect(file) as snapshot:
            assert snapshot.execute("SELECT name FROM projects WHERE id=?", (project,)).fetchone() == ("Original",)
            assert snapshot.execute("SELECT count(*) FROM message_versions").fetchone() == (3,)
            assert snapshot.execute("SELECT id, kind, author FROM project_notes").fetchall() == [
                (note_id, "approved_decision", "user"), (evidence_note_id, "fact", "user"),
            ]
            assert snapshot.execute(
                "SELECT evidence_type,evidence_id,evidence_version FROM project_notes WHERE id=?", (evidence_note_id,)
            ).fetchone() == ("message_version", int(mid), 1)
    assert native(BINARY, restored, search(project, "revisionlatest"))["hits"]
    run(BINARY, "export", db, exported)
    assert exported.stat().st_mode & 0o777 == 0o600
    records = [json.loads(line) for line in exported.read_text().splitlines()]
    assert any(row["type"] == "note" and row["project_id"] == project for row in records)
    evidence = next(row for row in records if row["type"] == "note" and row["id"] == evidence_note_id)
    assert evidence["evidence_available"] is True and evidence["evidence_version"] == 1
    assert any(row["type"] == "repository" and row["project_id"] == project for row in records)
    assert {r["content"] for r in records if r["type"] == "version"} == {
        "revisionawal", "revisionlatest", "othermarker",
    }
    run(BINARY, "export", db, exported, ok=False)

    broken = work / "broken"
    broken.write_bytes(b"Not SQLite")
    run(BINARY, "restore", broken, work / "rejected", ok=False)
    assert not (work / "rejected").exists()
    inconsistent = work / "bad-index"
    run(BINARY, "restore", backup, inconsistent)
    with sqlite3.connect(inconsistent) as connection:
        connection.execute("DELETE FROM message_fts WHERE rowid=?", (mid,))
    run(BINARY, "check", inconsistent, ok=False)
    run(BINARY, "restore", inconsistent, work / "rejected-index", ok=False)
    with sqlite3.connect(inconsistent) as connection:
        connection.execute("CREATE TABLE unrelated(data)")
    run(BINARY, "restore", inconsistent, work / "rejected-schema", ok=False)

    run(BINARY, "delete-message-history", db, project, mid, ok=False)
    run(BINARY, "delete-message-history", db, other, mid, "--confirm")
    with sqlite3.connect(db) as connection:
        assert connection.execute("SELECT count(*) FROM message_versions WHERE message_id=?", (mid,)).fetchone() == (2,)
    run(BINARY, "delete-message-history", db, project, mid, "--confirm")
    with sqlite3.connect(db) as connection:
        assert connection.execute("SELECT version FROM message_versions WHERE message_id=?", (mid,)).fetchall() == [(2,)]
    assert native(BINARY, db, search(project, "revisionlatest"))["hits"]
    post_delete_export = work / "post-delete.jsonl"
    run(BINARY, "export", db, post_delete_export)
    evidence, = [
        row for row in map(json.loads, post_delete_export.read_text().splitlines())
        if row["type"] == "note" and row["id"] == evidence_note_id
    ]
    assert evidence["evidence_available"] is False and evidence["evidence_version"] == 1
    cid = str(saved["conversation_id"])
    assert not native(BINARY, db, {"op": "delete_conversation", "project_id": project, "conversation_id": int(cid), "confirm": False})["ok"]
    run(BINARY, "delete-conversation", db, project, cid, ok=False)
    run(BINARY, "delete-conversation", db, project, cid, "--confirm")
    assert not native(BINARY, db, search(project, "revisionlatest"))["hits"]
    native(BINARY, db, capture(project, "nextsource", message("stable", "projectmarker")))
    run(BINARY, "delete-project", db, project, ok=False)
    run(BINARY, "delete-project", db, project, "--confirm")
    with sqlite3.connect(db) as connection:
        assert connection.execute("SELECT count(*) FROM project_notes").fetchone() == (0,)
        assert connection.execute("SELECT count(*) FROM project_repositories").fetchone() == (0,)
    assert not native(BINARY, db, search(project, "projectmarker"))["ok"]
    assert native(BINARY, db, search(other, "othermarker"))["hits"]
    run(BINARY, "check", db)


def installation(work):
    env = dict(os.environ, HOME=str(work), XDG_DATA_HOME=str(work / "data with spaces"), XDG_CONFIG_HOME=str(work / "config"))
    setup = lambda *args, **kw: run(sys.executable, ROOT / "scripts/install.py", *args, env=env, **kw)
    setup("install")
    installed_extension = work / "data with spaces/continuum/app/extension"
    for adapter in (ROOT / "extension/providers").glob("*/adapter.js"):
        installed_adapter = installed_extension / adapter.relative_to(ROOT / "extension")
        assert installed_adapter.read_bytes() == adapter.read_bytes()
    managed = setup("doctor").stdout
    setup("install", "--extension-id", "invalid", ok=False)
    registration = work / "config/BraveSoftware/Brave-Browser/NativeMessagingHosts/local.continuum.phase1.json"
    extension_id = "a" * 32
    managed_origin, = json.loads(registration.read_text())["allowed_origins"]
    assert managed_origin != f"chrome-extension://{extension_id}/"
    assert b"Database ID:" in managed
    registration.write_text('{"name":"foreign","path":"/usr/bin/false"}')
    setup("install", ok=False)
    setup("install", "--extension-id", extension_id, ok=False)
    setup("uninstall", ok=False)
    assert json.loads(registration.read_text())["name"] == "foreign"
    registration.unlink()
    for _ in range(2):
        setup("install", "--extension-id", extension_id)
        setup("doctor")
        setup("doctor", "--extension-id", extension_id)
        mismatch = setup("doctor", "--extension-id", "b" * 32, ok=False)
        assert b"does not match" in mismatch.stderr
    setup("install", "--managed-extension")
    assert json.loads(registration.read_text())["allowed_origins"] == [managed_origin]
    setup("install", "--extension-id", extension_id)
    entry = json.loads(registration.read_text())
    origin, = entry["allowed_origins"]
    result = run(entry["path"], origin, input=frame({"op": "create_project", "name": "Persistent"}))
    record, = decode_frames(result.stdout)
    assert record["ok"]
    db = work / "data with spaces/continuum/context.sqlite"
    project = record["project"]["id"]
    result = run(entry["path"], origin, input=frame(capture(
        project, "install-source", message("message", "installationmarker"),
    )))
    assert decode_frames(result.stdout)[0]["ok"]
    config = tomllib.loads(setup("codex-config").stdout.decode())["mcp_servers"]["continuum"]
    assert config["args"] == ["mcp", str(db)]

    # Start a fresh MCP process before and after an upgrade, using the generated configuration.
    for _ in range(2):
        setup("install")
        assert json.loads(registration.read_text()) == entry
        command = [config["command"], *config["args"]]
        with child(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as process:
            rpc = Rpc(process)
            rpc.call("initialize", {
                "protocolVersion": "2025-11-25", "capabilities": {},
                "clientInfo": {"name": "installation-validation", "version": "1"},
            })
            rpc.send("notifications/initialized", request=False)
            response = rpc.call("tools/call", {
                "name": "search_context", "arguments": search(project, "installationmarker")["search"],
            })
            hit, = json.loads(response["content"][0]["text"])
            assert hit["source_conversation_id"] == "install-source"
            process.stdin.close()
            assert process.wait(timeout=5) == 0 and process.stderr.read() == b""
    result = run(entry["path"], origin, input=frame({"op": "list_projects"}))
    record, = decode_frames(result.stdout)
    assert [project["name"] for project in record["projects"]] == ["Persistent"]
    setup("uninstall")
    setup("uninstall")
    assert not installed_extension.exists()
    assert db.exists() and not registration.exists() and not Path(entry["path"]).exists()
    assert native(BINARY, db, {"op": "list_projects"})["projects"][0]["name"] == "Persistent"


def continuity(work):
    db, restored, exported = [work / name for name in ("continuity", "restored-sharing", "sharing.jsonl")]

    def call(op, **fields):
        return native(BINARY, db, {"op": op, **fields})

    def payload(text, project=""):
        return capture(project, "linked-fixture", message("stable", text))["capture"]

    assert call("source_status", source_id="linked-fixture")["source"] is None
    assert not call("source_sync", capture=payload("unlinked"))["ok"]
    linked = call("source_link", capture=payload("Autonamed context"))
    project = linked["source"]["project_id"]
    assert linked["source"]["name"] == "Autonamed context"
    assert linked["source"]["enabled"] and linked["source"]["sync_enabled"]
    other = call("create_project", name="Other")["project"]["id"]
    assert not call("source_link", capture=payload("wrong project", other))["ok"]
    assert call("source_sync", capture=payload("Autonamed context", other))["ok"]

    assert call("source_pause", source_id="linked-fixture", sync_enabled=False)["ok"]
    assert not call("source_sync", capture=payload("paused"))["ok"]
    assert call("source_pause", source_id="linked-fixture", sync_enabled=True)["ok"]
    assert call("source_sync", capture=payload("latestmarker"))["ok"]
    assert call("context_request", project_id=project, question="Synthetic question?")["ok"]
    assert call("context_access", project_id=project, enabled=False)["ok"]
    assert not call("source_sync", capture=payload("disabled"))["ok"]
    assert not call("context_requests", project_id=project)["ok"]
    assert not native(BINARY, db, search(project, "latestmarker"))["ok"]
    with sqlite3.connect(db) as connection:
        assert connection.execute("SELECT project_id FROM conversations").fetchall() == [(project,)]
        assert connection.execute(
            "SELECT content FROM message_versions ORDER BY version"
        ).fetchall() == [("Autonamed context",), ("latestmarker",)]

    run(BINARY, "backup", db, restored)
    run(BINARY, "check", restored)
    run(BINARY, "export", restored, exported)
    rows = [json.loads(line) for line in exported.read_text().splitlines()]
    assert any(row["type"] == "project" and row["id"] == project and row["enabled"] is False for row in rows)
    assert any(row["type"] == "conversation" and row["sync_enabled"] is True for row in rows)
    assert any(row["type"] == "context_request" and row["question"] == "Synthetic question?" for row in rows)
    assert not native(BINARY, restored, search(project, "latestmarker"))["ok"]
    assert call("context_access", project_id=project, enabled=True)["ok"]
    assert len(native(BINARY, db, search(project, "latestmarker"))["hits"]) == 1


if __name__ == "__main__":
    scratch = ROOT / ".phase1"
    scratch.mkdir(mode=0o700, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=scratch, prefix="reliability-") as temp:
        legacy_restore(Path(temp))
        summary_upgrade(Path(temp))
        lifecycle(Path(temp) / "lifecycle")
        installation(Path(temp) / "install")
        continuity(Path(temp))
    print("PASS isolated WAL backup, restore, export, deletion, FTS5, continuity, and per-user installation")
