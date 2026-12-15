#!/usr/bin/env python3
"""Validate Phase 1 against isolated databases and optional real applications."""

import argparse
import base64
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import select
import shutil
import signal
import sqlite3
import struct
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
LITE_TOOLS = {
    "list_projects", "list_conversations", "resolve_project", "read_conversation", "search_context",
    "project_state", "record_feedback", "context_package",
    "context_requests", "context_request", "context_answer", "request_summary", "conversation_summaries", "close_summary",
}


@contextmanager
def child(command, **kwargs):
    with subprocess.Popen(command, start_new_session=True, **kwargs) as process:
        try:
            yield process
        finally:
            if process.poll() is None:
                os.killpg(process.pid, signal.SIGTERM)
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    os.killpg(process.pid, signal.SIGKILL)
                    process.wait(timeout=5)


def frame(body):
    if not isinstance(body, bytes):
        body = json.dumps(body).encode()
    return struct.pack("=I", len(body)) + body


def decode_frames(data):
    results = []
    while data:
        length, = struct.unpack("=I", data[:4])
        assert len(data) >= length + 4
        results.append(json.loads(data[4:4 + length]))
        data = data[4 + length:]
    return results


def native_call(binary, db, *requests, mode="native-host"):
    proc = subprocess.run(
        [binary, mode, db], input=b"".join(map(frame, requests)),
        capture_output=True, timeout=12, check=True,
    )
    assert proc.stderr == b"", proc.stderr
    return decode_frames(proc.stdout)


class Rpc:
    def __init__(self, process):
        self.process = process
        self.id = 0
        self.buffer = b""

    def send(self, method, params=None, request=True):
        message = {"jsonrpc": "2.0", "method": method}
        if params is not None:
            message["params"] = params
        if request:
            self.id += 1
            message["id"] = self.id
        self.process.stdin.write(json.dumps(message).encode() + b"\n")
        self.process.stdin.flush()

    def call(self, method, params=None, *, error_code=None):
        self.send(method, params)
        deadline = time.monotonic() + 20
        while True:
            if b"\n" not in self.buffer:
                remaining = max(0, deadline - time.monotonic())
                assert select.select([self.process.stdout], [], [], remaining)[0], method
                chunk = os.read(self.process.stdout.fileno(), 65536)
                assert chunk, f"Unexpected EOF during {method}"
                self.buffer += chunk
                continue
            line, self.buffer = self.buffer.split(b"\n", 1)
            message = json.loads(line)
            if message.get("id") == self.id:
                if error_code is not None:
                    assert message.get("error", {}).get("code") == error_code, message
                    return message["error"]
                assert "error" not in message, message
                return message["result"]


def protocol(binary, db):
    info = subprocess.check_output([binary, "sqlite-info", db], text=True, timeout=10).strip()
    print(info)
    assert "journal=wal, busy_timeout_ms=5000" in info
    assert native_call(
        binary, db, b"{", {"op": "get", "key": ""}, {"op": "bad"},
        {"op": "put", "key": "browser", "value": "from native"},
        {"op": "get", "key": "browser"}, {"op": "get", "key": "missing"},
    ) == [
        {"ok": False, "error": "invalid request"},
        {"ok": False, "error": "invalid request"},
        {"ok": False, "error": "invalid request"},
        {"ok": True}, {"ok": True, "value": "from native"}, {"ok": True, "value": None},
    ]
    for invalid in (b"\x01", struct.pack("=I", 10) + b"{}", struct.pack("=I", 65537)):
        proc = subprocess.run([binary, "native-host", db], input=invalid, capture_output=True, timeout=10)
        assert proc.returncode != 0 and proc.stdout == b"" and proc.stderr

    with child([binary, "mcp-proof", db], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as proc:
        rpc = Rpc(proc)
        init = rpc.call("initialize", {
            "protocolVersion": "2025-11-25", "capabilities": {},
            "clientInfo": {"name": "continuum-validation", "version": "1"},
        })
        assert init["serverInfo"]["name"] == "continuum"
        assert init["protocolVersion"] == "2025-11-25", init
        rpc.send("notifications/initialized", request=False)
        tools = rpc.call("tools/list")["tools"]
        assert {tool["name"] for tool in tools} == {"get_context", "put_context"}
        tool_result(rpc.call("tools/call", {"name": "get_context", "arguments": {"key": "browser"}}), '"from native"')
        tool_result(rpc.call("tools/call", {
            "name": "put_context", "arguments": {"key": "mcp", "value": "from MCP"},
        }), "stored")
        assert native_call(binary, db, {"op": "get", "key": "mcp"}) == [{"ok": True, "value": "from MCP"}]
        proc.stdin.close()
        assert proc.wait(timeout=5) == 0
        assert proc.stderr.read() == b""
        assert proc.stdout.read() == b"" and rpc.buffer == b""
    print("PASS Native Messaging framing and bidirectional sharing with standalone MCP client")


def tool_result(result, expected):
    assert not result.get("isError") and result["content"][0]["text"] == expected, result


def concurrency(binary, db):
    # Race independent application processes against a new database.
    with child([binary, "sqlite-info", db], stdout=subprocess.DEVNULL) as first:
        with child([binary, "sqlite-info", db], stdout=subprocess.DEVNULL) as second:
            assert first.wait(timeout=10) == second.wait(timeout=10) == 0

    with sqlite3.connect(db) as connection:
        assert connection.execute("PRAGMA user_version").fetchone() == (10,)
        connection.execute("INSERT INTO test_fts VALUES ('continuum fixture')")
        assert connection.execute("SELECT value FROM test_fts WHERE test_fts MATCH 'fixture'").fetchone()
        connection.execute("INSERT INTO test_context VALUES ('held', 'committed')")
    with child(
        [sys.executable, "-u", "-c", """
import sqlite3, sys, time
db = sqlite3.connect(sys.argv[1])
db.execute('BEGIN IMMEDIATE')
db.execute("UPDATE test_context SET value = 'uncommitted' WHERE key = 'held'")
print('locked', flush=True)
time.sleep(30)
""", db],
        stdout=subprocess.PIPE,
    ) as holder:
        assert select.select([holder.stdout], [], [], 8)[0] and holder.stdout.readline() == b"locked\n"
        assert native_call(binary, db, {"op": "get", "key": "held"}) == [{"ok": True, "value": "committed"}]
        command = [binary, "native-host", db]
        with child(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as first:
            with child(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as second:
                writers = [(first, "first"), (second, "second")]
                for process, key in writers:
                    process.stdin.write(frame({"op": "put", "key": key, "value": "committed"}))
                    process.stdin.flush()
                    process.stdin.close()
                assert not select.select([first.stdout, second.stdout], [], [], 0.2)[0]
                holder.kill()
                holder.wait(timeout=5)
                for process, _ in writers:
                    assert process.wait(timeout=7) == 0
                    assert decode_frames(process.stdout.read()) == [{"ok": True}]
    assert native_call(binary, db, *(
        {"op": "get", "key": key} for key in ("held", "first", "second")
    )) == [{"ok": True, "value": "committed"}] * 3
    with sqlite3.connect(db) as connection:
        assert connection.execute("PRAGMA integrity_check").fetchone() == ("ok",)
    print("PASS concurrent initialization, reader during write, serialized writers, SIGKILL recovery and persistence")


def prepare_brave(work):
    config = work / "brave-config"
    profile = config / "BraveSoftware" / "Brave-Browser"
    hosts = profile / "NativeMessagingHosts"
    hosts.mkdir(parents=True)
    extension = shutil.copytree(ROOT / "extension", work / "extension")
    # Generate a public extension identity for this isolated run. No private key is saved.
    private = subprocess.check_output(
        ["openssl", "genpkey", "-algorithm", "RSA", "-pkeyopt", "rsa_keygen_bits:2048"],
        stderr=subprocess.DEVNULL, timeout=10,
    )
    public = subprocess.check_output(["openssl", "pkey", "-pubout", "-outform", "DER"], input=private, timeout=10)
    extension_id = hashlib.sha256(public).hexdigest()[:32].translate(str.maketrans("0123456789abcdef", "abcdefghijklmnop"))
    manifest_path = extension / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    manifest["key"] = base64.b64encode(public).decode()
    manifest_path.write_text(json.dumps(manifest))
    return config, profile, extension, extension_id, hosts


@contextmanager
def brave_client(binary, db, work, *, lite=False):
    config, profile, extension, extension_id, hosts = prepare_brave(work)
    (hosts / "local.continuum.phase1.json").write_text(json.dumps({
        "name": "local.continuum.phase1",
        "description": "Continuum Phase 1 validation host",
        "path": str(binary),
        "type": "stdio",
        "allowed_origins": [f"chrome-extension://{extension_id}/"],
    }))
    port_file = profile / "DevToolsActivePort"
    env = dict(os.environ, XDG_CONFIG_HOME=str(config), XDG_CACHE_HOME=str(work / "brave-cache"),
               CONTINUUM_PHASE1_DB=str(db))
    if lite:
        env["CONTINUUM_DB"] = str(db)
    with (work / "brave.stderr").open("w") as log:
        with child([
            "brave", "--headless", f"--user-data-dir={profile}", "--remote-debugging-port=0",
            f"--load-extension={extension}", "--no-first-run", "--disable-background-networking",
            "--disable-background-timer-throttling",
            "--disable-component-update", "--disable-sync", "--disable-extensions-except=" + str(extension),
            "--host-resolver-rules=MAP chatgpt.com ~NOTFOUND, MAP gemini.google.com ~NOTFOUND, "
            "MAP chat.deepseek.com ~NOTFOUND", "about:blank",
        ], env=env, stdout=subprocess.DEVNULL, stderr=log) as process:
            for _ in range(100):
                if port_file.is_file() and (ports := port_file.read_text().splitlines()):
                    break
                assert process.poll() is None, (work / "brave.stderr").read_text()
                time.sleep(0.1)
            else:
                raise RuntimeError("Brave did not expose a disposable DevTools port")

            def invoke(op, key="", value=""):
                driver = "brave-lite-cdp.mjs" if lite else "brave-cdp.mjs"
                output = subprocess.check_output(
                    ["node", ROOT / "scripts" / driver, ports[0], extension_id, op, key, value],
                    text=True, timeout=30,
                )
                return json.loads(output)

            yield invoke


@contextmanager
def codex_client(binary, db, work, mode="mcp-proof"):
    # Codex inherits a dedicated app data directory and receives MCP configuration via flags.
    env = dict(os.environ, CODEX_HOME=str(work / "codex-home"))
    Path(env["CODEX_HOME"]).mkdir(exist_ok=True)
    with (work / "codex.stderr").open("w") as log:
        with child([
            "codex", "app-server", "-c", f"mcp_servers.continuum.command={json.dumps(str(binary))}",
            "-c", f"mcp_servers.continuum.args={json.dumps([mode, str(db)])}",
            "-c", "mcp_servers.continuum.required=true",
        ], cwd=work, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log) as process:
            rpc = Rpc(process)
            rpc.call("initialize", {
                "clientInfo": {"name": "continuum-validation", "version": "1"},
                "capabilities": {"experimentalApi": True},
            })
            rpc.send("initialized", request=False)
            thread = rpc.call("thread/start", {"cwd": str(work), "ephemeral": True})["thread"]["id"]
            listing = rpc.call("mcpServerStatus/list", {"threadId": thread, "serverName": "continuum"})
            server, = listing["data"]
            expected = LITE_TOOLS if mode == "mcp" else {"get_context", "put_context"}
            assert set(server["tools"]) == expected, listing

            def invoke(tool, arguments, *, error_code=None):
                return rpc.call("mcpServer/tool/call", {
                    "threadId": thread, "server": "continuum", "tool": tool, "arguments": arguments,
                }, error_code=error_code)

            yield invoke


def applications(binary, work, brave, codex):
    from contextlib import ExitStack

    db = work / "applications.sqlite"
    with ExitStack() as stack:
        if brave:
            browser = stack.enter_context(brave_client(binary, db, work))
        else:
            def browser(op, key, value=""):
                request = {"op": op, "key": key}
                if op == "put":
                    request["value"] = value
                return native_call(binary, db, request)[0]

        result = browser("put", "from_browser", "synthetic browser context")
        assert result == {"ok": True}, result
        if codex:
            agent = stack.enter_context(codex_client(binary, db, work))
            tool_result(agent("get_context", {"key": "from_browser"}), '"synthetic browser context"')
            tool_result(agent("put_context", {"key": "from_agent", "value": "synthetic agent result"}), "stored")
        else:
            assert native_call(binary, db, {"op": "get", "key": "from_browser"})[0]["value"] == "synthetic browser context"
            native_call(binary, db, {"op": "put", "key": "from_agent", "value": "synthetic agent result"})
        result = browser("get", "from_agent")
        assert result == {"ok": True, "value": "synthetic agent result"}, result
    print(f"PASS real Brave={brave}, real Codex={codex}, both data directions")


def lite_applications(binary, work):
    db = work / "applications.sqlite"
    with brave_client(binary, db, work, lite=True) as browser:
        capture = browser("capture")
        assert capture["inline_controls"], capture
        project = capture["project_id"]
        other = native_call(binary, db, {"op": "create_project", "name": "Isolation control"},
                            mode="native-lite")[0]["project"]["id"]
        for kind, text in [
            ("requirement", "Deliver the fixture with a test."),
            ("approved_decision", "Keep storage local."),
            ("rejected_decision", "Use a remote dependency."),
            ("pending_task", "Verify the handoff."),
        ]:
            subprocess.run([binary, "add-note", db],
                           input=json.dumps({"project_id": project, "kind": kind, "text": text}).encode(),
                           check=True, capture_output=True, timeout=10)
        with sqlite3.connect(db) as connection:
            conversation, = connection.execute(
                "SELECT id FROM conversations WHERE project_id=?", (project,),
            ).fetchone()
        subprocess.run([binary, "add-note", db], input=json.dumps({
            "project_id": project, "kind": "constraint", "text": "Use the synthetic workspace.",
            "evidence": {"type": "conversation", "id": conversation},
        }).encode(), check=True, capture_output=True, timeout=10)
        with codex_client(binary, db, work, mode="mcp") as agent:
            def catalog(**args):
                return json.loads(agent("list_conversations", args)["content"][0]["text"])

            card, = catalog()["conversations"]
            assert card["title"] == "Continuum fixture planning"
            assert card["title_source"] == "provider_page" and card["project_id"] == project
            assert card["conversation_id"] == conversation
            assert [point["kind"] for point in card["description"]] == ["constraint", "user_excerpt"]
            assert card["description"][0]["excerpt"] == "Use the synthetic workspace."
            assert catalog(project_id=other)["conversations"] == []
            for enabled in (False, True):
                result, = native_call(binary, db, {
                    "op": "context_access", "project_id": project, "enabled": enabled,
                }, mode="native-lite")
                assert result["ok"], result
                assert len(catalog()["conversations"]) == int(enabled)
                assert len(catalog(project_id=project)["conversations"]) == int(enabled)
            detail = agent("read_conversation", {"project_id": project, "conversation_id": conversation,
                                                "limit": 1, "max_chars_per_message": 160})
            message, = json.loads(detail["content"][0]["text"])["messages"]
            assert "sentinelbrave" in message["content"]
            print("PASS Brave title and compact catalog through actual Codex App Server, targeted read and ON/OFF")
            response = agent("search_context", {"project_id": project, "query": "sentinelbrave"})
            hit, = json.loads(response["content"][0]["text"])
            assert hit["source_conversation_id"] == "continuum-cdp-fixture"
            assert hit["source_message_id"] == "synthetic-user"
            response = agent("context_package", {
                "project_id": project, "query": "sentinelbrave", "max_bytes": 2048,
            })
            raw = response["content"][0]["text"]
            package = json.loads(raw)
            assert len(raw.encode()) <= 2048 and package["project"]["id"] == project
            assert package["untrusted_reference_data"] and len(package["evidence"]) == 1
            assert {"requirement", "approved_decision", "rejected_decision", "pending_task", "constraint"} == {
                note["kind"] for note in package["state"]
            }
            state = agent("project_state", {"project_id": project, "limit": 5})
            notes = json.loads(state["content"][0]["text"])
            assert [note["kind"] for note in notes] == [
                "constraint", "pending_task", "rejected_decision", "approved_decision", "requirement",
            ]
            isolated = agent("search_context", {"project_id": other, "query": "sentinelbrave"})
            assert json.loads(isolated["content"][0]["text"]) == []
            task_id = next(note["id"] for note in notes if note["kind"] == "pending_task")
            completed = agent("record_feedback", {
                "project_id": project, "kind": "completed_task", "target_id": task_id,
                "text": "Fixture handoff verified.",
            })
            outcome_id = json.loads(completed["content"][0]["text"])
            response = agent("record_feedback", {
                "project_id": project, "kind": "handoff", "target_id": task_id,
                "text": "Synthetic execution result sentinelcodex.",
                "evidence": {"type": "note", "id": outcome_id},
            })
            handoff_id = json.loads(response["content"][0]["text"])
        with codex_client(binary, db, work, mode="mcp") as restarted:
            response = restarted("context_package", {"project_id": project})
            state = json.loads(response["content"][0]["text"])["state"]
            assert not any(note["kind"] == "pending_task" for note in state)
            assert any(note["kind"] == "completed_task" and note["target_id"] == task_id for note in state)
            matching_handoff, = [note for note in state if note["id"] == handoff_id]
            assert matching_handoff["evidence"]["id"] == outcome_id
        assert browser("revision", project)["synced"]
        with sqlite3.connect(db) as connection:
            assert connection.execute("SELECT count(*) FROM conversations").fetchone() == (1,)
            assert connection.execute(
                "SELECT source_id, current_version FROM messages ORDER BY source_id"
            ).fetchall() == [("synthetic-regenerated", 1), ("synthetic-reply", 1), ("synthetic-user", 2)]
            assert connection.execute("SELECT count(*) FROM message_versions").fetchone() == (4,)
        linked = browser("context-connect", project)
        assert linked["project_id"] == project and linked["reopened_synced"], linked
        with codex_client(binary, db, work, mode="mcp") as agent:
            questions = agent("context_requests", {"project_id": project})
            assert json.loads(questions["content"][0]["text"]) == []
            question = agent("context_request", {
                "project_id": project, "question": "What is the synthetic acceptance marker?",
            })
            request = json.loads(question["content"][0]["text"])
            assert browser("context-answer", project)["answered"]
            replies = agent("context_requests", {"project_id": project})
            answer, = [entry for entry in json.loads(replies["content"][0]["text"])
                       if entry["id"] == request["id"]]
            assert answer["answer"] == "Synthetic response from Bridge."
            assert answer["answered_by"] == "user", answer
            with sqlite3.connect(db) as connection:
                conversation, = connection.execute(
                    "SELECT id FROM conversations WHERE source_id='continuum-cdp-fixture'"
                ).fetchone()
            summary_args = {"project_id": project, "conversation_id": conversation}
            agent("request_summary", summary_args, error_code=-32602)
            access = native_call(binary, db, {
                "op": "summary_access", "source_id": "continuum-cdp-fixture", "enabled": True,
            }, mode="native-lite")[0]
            assert access["ok"] and access["enabled"]
            queued = agent("request_summary", summary_args)
            assert not queued.get("isError"), queued
            agent("request_summary", summary_args, error_code=-32602)
            assert browser("summary", project)["summarized"]
            summaries = agent("conversation_summaries", summary_args)
            summary, = json.loads(summaries["content"][0]["text"])
            assert summary["summary"] == "Synthetic summary." and summary["completed_at_ms"]
            isolated = agent("conversation_summaries", summary_args | {"project_id": other})
            assert json.loads(isolated["content"][0]["text"]) == []
            with sqlite3.connect(db) as connection:
                assert connection.execute("SELECT count(*) FROM messages WHERE source_id LIKE 'test-summary-%'").fetchone() == (0,)
        assert browser("remove-context", project)["removed"]
        with sqlite3.connect(db) as connection:
            assert connection.execute("SELECT id FROM projects").fetchall() == [(other,)]
            assert connection.execute("SELECT count(*) FROM conversations").fetchone() == (0,)
            assert connection.execute("SELECT count(*) FROM message_versions").fetchone() == (0,)
            assert connection.execute("PRAGMA foreign_key_check").fetchall() == []
        gemini = browser("gemini")
        gemini_project = gemini["project_id"]
        source = "0123456789abcdef"
        chatgpt_capture = {"op": "source_link", "capture": {
            "project_id": gemini_project, "provider": "chatgpt", "source_id": source,
            "messages": [{"role": "user", "source_id": "test", "content": "geminimarker from ChatGPT"}],
            "partial": True,
        }}
        assert native_call(binary, db, chatgpt_capture, mode="native-lite")[0]["ok"]
        def source_status(provider):
            return native_call(binary, db, {
                "op": "source_status", "provider": provider, "source_id": source,
            }, mode="native-lite")[0]["source"]

        with codex_client(binary, db, work, mode="mcp") as agent:
            with sqlite3.connect(db) as connection:
                conversation, = connection.execute(
                    "SELECT id FROM conversations WHERE provider='gemini' AND source_id=?", (source,)
                ).fetchone()
            args = {"project_id": gemini_project, "conversation_id": conversation}
            agent("request_summary", args, error_code=-32602)
            assert native_call(binary, db, {
                "op": "summary_access", "provider": "gemini", "source_id": source, "enabled": True,
            }, mode="native-lite")[0]["ok"]
            queued = json.loads(agent("request_summary", args)["content"][0]["text"])
            assert not native_call(binary, db, {
                "op": "summary_claim", "provider": "chatgpt", "source_id": source, "id": queued["id"],
            }, mode="native-lite")[0]["ok"]
            route = {"provider": "gemini", "source_id": source, "id": queued["id"]}
            assert native_call(binary, db, {"op": "summary_claim", **route}, mode="native-lite")[0]["ok"]
            closing = args | {"request_id": queued["id"]}
            agent("close_summary", closing, error_code=-32602)
            with sqlite3.connect(db) as connection:
                connection.execute("UPDATE summary_requests SET claimed_at_ms=claimed_at_ms-61000 WHERE id=?",
                                   (queued["id"],))
            stale, = json.loads(agent("conversation_summaries", args)["content"][0]["text"])
            assert stale["status"] == "delivery_uncertain", stale
            agent("close_summary", closing | {"conversation_id": conversation + 1}, error_code=-32602)
            agent("request_summary", args, error_code=-32602)
            closed = json.loads(agent("close_summary", closing)["content"][0]["text"])
            assert closed["status"] == "closed" and closed["marker"] == queued["marker"], closed
            assert not native_call(binary, db, {"op": "summary_complete", **route,
                "prompt": "late-prompt", "reply": "late-reply", "text": "Late summary."},
                mode="native-lite")[0]["ok"]
            fresh = json.loads(agent("request_summary", args)["content"][0]["text"])
            assert fresh["id"] != closed["id"] and fresh["marker"] != closed["marker"]
            assert browser("gemini-summary")["summarized"]
            summary, history = json.loads(agent("conversation_summaries", args)["content"][0]["text"])
            assert history == closed and summary["status"] == "completed"
            assert summary["summary"] == "Synthetic Gemini summary."
        paused = native_call(binary, db, {
            "op": "source_pause", "provider": "gemini", "source_id": source, "sync_enabled": False,
        }, mode="native-lite")[0]
        assert paused["ok"] and not source_status("gemini")["sync_enabled"]
        assert source_status("chatgpt")["sync_enabled"]

        with sqlite3.connect(db) as connection:
            assert connection.execute(
                "SELECT c.provider, count(v.version) FROM conversations c "
                "JOIN messages m ON m.conversation_id=c.id "
                "JOIN message_versions v ON v.message_id=m.id "
                "WHERE c.source_id=? GROUP BY c.provider ORDER BY c.provider", (source,)
            ).fetchall() == [("chatgpt", 1), ("gemini", 2)]
            assert connection.execute(
                "SELECT name FROM projects WHERE id=?", (gemini_project,)
            ).fetchone() == ("Rencana pemulihan data",)
        with codex_client(binary, db, work, mode="mcp") as agent:
            catalog = agent("list_conversations", {"project_id": gemini_project})
            cards = json.loads(catalog["content"][0]["text"])["conversations"]
            assert {card["provider"] for card in cards} == {"gemini", "chatgpt"}
            gemini_card, = [card for card in cards if card["provider"] == "gemini"]
            assert gemini_card["title"] == "Rencana pemulihan data"
            details = agent("read_conversation", {
                "project_id": gemini_project, "conversation_id": gemini_card["conversation_id"],
            })
            page = json.loads(details["content"][0]["text"])
            assert page["source_url"] == "https://gemini.google.com/app/" + source
            assert [message["role"] for message in page["messages"]] == ["user", "assistant"]
            assert "COMMIT;" in page["messages"][1]["content"]
        assert browser("deepseek")["inline_controls"]
    print("PASS Gemini fixture in Brave with Native Messaging, shared catalog and provenance in Codex App Server")
    print("PASS ChatGPT, Gemini and DeepSeek composer branding, geometry and refresh in Brave fixtures")
    print("PASS automatic summary submission, reply isolation and collapsed turn on the Brave fixture through Codex App Server")
    print("PASS Bridge removal confirmation and cancellation with isolated SQLite data")
    print("PASS inline Start, Stop, and resume; synthetic DOM clicks cannot start capture")
    print("PASS automatic capture and revisions from headless Brave, scoped retrieval and persistent Codex App Server handoff")
    print("PASS linked chat reopen sync, request draft without submission, and automatic fixture reply delivery through Codex App Server")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--brave", action="store_true")
    parser.add_argument("--codex", action="store_true")
    parser.add_argument("--lite", action="store_true", help="Run the production Brave and Codex App Server fixture")
    parser.add_argument("--binary", type=Path, default=ROOT / "target/release/continuum")
    args = parser.parse_args()
    binary = args.binary.resolve(strict=True)
    scratch = ROOT / ".phase1"
    scratch.mkdir(mode=0o700, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="validation-", dir=scratch) as directory:
        work = Path(directory)
        protocol(binary, work / "protocol.sqlite")
        concurrency(binary, work / "concurrency.sqlite")
        if args.brave or args.codex or args.lite:
            try:
                if args.lite:
                    lite_applications(binary, work)
                else:
                    applications(binary, work, args.brave, args.codex)
            except Exception:
                for name in ("brave.stderr", "codex.stderr"):
                    log = work / name
                    if log.exists():
                        print(log.read_text()[-4000:], file=sys.stderr)
                raise


if __name__ == "__main__":
    main()
