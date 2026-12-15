#!/usr/bin/env python3
"""Exercise production Native Messaging and MCP against synthetic inputs."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import sqlite3
import struct
import subprocess
import tempfile

from validate import ROOT, Rpc, child, codex_client, decode_frames, frame


def native(binary, db, request):
    data = subprocess.run(
        [binary, "native-lite", db], input=frame(request), capture_output=True,
        check=True, timeout=15,
    )
    result, = decode_frames(data.stdout)
    return result


def search(project, query, limit=10):
    return {"op": "search", "search": {"project_id": project, "query": query, "limit": limit}}


def message(source_id, content, role="user", **metadata):
    return {"source_id": source_id, "role": role, "content": content, **metadata}


def capture(project, source, *messages):
    return {"op": "ingest", "capture": {
        "provider": "chatgpt", "project_id": project, "source_id": source,
        "partial": True, "messages": messages,
    }}


def validate(binary, db, codex):
    with sqlite3.connect(db) as connection:
        connection.executescript((ROOT / "migrations/001-proof.sql").read_text())
        connection.execute("INSERT INTO test_context VALUES ('existing', 'preserved')")
    call = lambda request: native(binary, db, request)
    assert call({"op": "list_projects"})["projects"] == []
    health = call({"op": "health"})
    assert health["ok"] and health["protocol"] == 1 and len(health["database_id"]) == 32
    assert health == call({"op": "health"})
    with sqlite3.connect(db) as connection:
        assert connection.execute("PRAGMA user_version").fetchone() == (health["schema"],)
        assert health["schema"] >= 5
        assert connection.execute("SELECT value FROM test_context").fetchone() == ("preserved",)
    first = call({"op": "create_project", "name": "Repeated name", "description": "Fixture"})["project"]
    second = call({"op": "create_project", "name": "Repeated name"})["project"]
    p, other = first["id"], second["id"]
    assert p != other and len(p) == 32
    assert {x["id"] for x in call({"op": "list_projects"})["projects"]} == {p, other}

    fixture = json.loads(subprocess.check_output(["node", ROOT / "tests/preview.mjs"], timeout=10))
    fixture["capture"]["project_id"] = p
    saved = call(fixture)["ingestion"]
    assert saved["new_versions"] == 3 and saved["ambiguous_messages"] == 1
    assert call(fixture)["ingestion"]["new_versions"] == 0
    assert call(capture(other, "fixture-chat", message("user-1", "copy")))["ok"] is False
    hits = call(search(p, "pemulihan"))["hits"]
    assert len(hits) == 2 and all(hit["partial"] for hit in hits)
    assert hits[0]["source_url"] == "https://chatgpt.com/c/fixture-chat"
    assert all(hit["original_at_ms"] is None and hit["captured_at_ms"] > 0 for hit in hits)
    assert call(search(other, "pemulihan"))["hits"] == []
    assert call(search(p, "tambahan"))["hits"][0]["ambiguous_identity"]

    edited = capture(p, "fixture-chat", message("user-1", "Cadangan café", original_at_ms=1700000000000))
    assert call(edited)["ingestion"]["new_versions"] == 1
    assert call(edited)["ingestion"]["new_versions"] == 0
    assert call(search(p, "café"))["hits"][0]["version"] == 2
    assert call(search(p, "cafe"))["hits"][0]["original_at_ms"] == 1700000000000
    assert len(call(search(p, "pemulihan"))["hits"]) == 1
    with sqlite3.connect(db) as connection:
        assert connection.execute(
            "SELECT version, original_at_ms FROM message_versions v JOIN messages m "
            "ON m.id=v.message_id WHERE m.source_id='user-1' ORDER BY version"
        ).fetchall() == [(1, None), (2, 1700000000000)]

    # A role conflict must roll back valid messages already processed in the same request.
    invalid = capture(p, "fixture-chat", message("fresh", "rollbackmarker"), message("user-1", "conflict", "assistant"))
    assert call(invalid)["ok"] is False
    assert not call(search(p, "rollbackmarker"))["hits"]
    assert call(capture(p, "fixture-chat", message("user-1", "duplicate"), message("user-1", "different")))["ok"] is False
    reordered = capture(p, "fixture-chat", message("answer-1", "Gunakan transaksi dan uji pemulihan.", "assistant"),
                        message("user-1", "Cadangan café"))
    assert call(reordered)["ingestion"]["new_versions"] == 0
    assert call(search(p, "pemulihan"))["hits"][0]["last_position"] == 0

    alternatives = capture(p, "alternatives", message("answer-a", "jawabancabang", "assistant"))
    regenerated = capture(p, "alternatives", message("answer-b", "jawabancabang", "assistant"))
    assert call(alternatives)["ingestion"]["new_versions"] == 1
    assert call(regenerated)["ingestion"]["new_versions"] == 1
    assert {hit["source_message_id"] for hit in call(search(p, "jawabancabang"))["hits"]} == {
        "answer-a", "answer-b",
    }

    streaming = capture(p, "streaming", message("active", "Streamingmarker", "assistant",
                                                response_state="streaming"))
    unknown_state = capture(p, "streaming", message("active", "Streamingmarker", "assistant"))
    assert call(streaming)["ingestion"]["new_versions"] == 1
    assert call(streaming)["ingestion"]["new_versions"] == 0
    assert call(unknown_state)["ingestion"]["new_versions"] == 1
    assert call(unknown_state)["ingestion"]["new_versions"] == 0
    assert not call(capture(p, "invalid-stream", message("invalid", "Invalid", response_state="streaming")))["ok"]
    with sqlite3.connect(db) as connection:
        assert connection.execute(
            "SELECT version, response_state FROM message_versions JOIN messages ON message_id = id "
            "WHERE source_id='active' ORDER BY version"
        ).fetchall() == [(1, "streaming"), (2, "unknown")]

    unknown = capture(p, "uncertain", message(None, "identik"), message(None, "identik"))
    assert call(unknown)["ingestion"]["new_versions"] == 2
    assert call(unknown)["ingestion"]["new_versions"] == 0
    assert len({hit["message_id"] for hit in call(search(p, "identik"))["hits"]}) == 2
    assert call(capture(p, "uncertain", message(None, "identik")))["ingestion"]["new_versions"] == 1

    assert call(capture(p, "ranking", message("high", "satelit satelit satelit"),
                        message("low", "satelit panjang panjang panjang panjang")))["ok"]
    assert call(search(p, "satelit", 1))["hits"][0]["source_message_id"] == "high"
    assert call(capture(other, "second", message("high", "satelit satelit satelit satelit")))["ok"]
    assert len(call(search(p, "satelit"))["hits"]) == 2
    assert len(call(search(other, "satelit"))["hits"]) == 1
    assert call(search(p, '\"satelit\"'))["ok"]
    assert call(search(p, '* : \"'))["ok"] is False
    assert call(search(p, "satelit", 26))["ok"] is False
    assert call(b"{malformed")["ok"] is False
    assert call(capture(p, "oversized", message("large", "x" * 16385)))["ok"] is False
    oversize = subprocess.run([binary, "native-lite", db], input=struct.pack("=I", 1048577),
                              capture_output=True, timeout=10)
    assert oversize.returncode and not oversize.stdout and oversize.stderr

    with ThreadPoolExecutor(max_workers=8) as pool:
        shared = capture(p, "parallel", message("shared", "serempak"))
        requests = [shared, search(p, "serempak")] * 8
        results = list(pool.map(call, requests))
        assert all(result["ok"] for result in results)
        assert sum(result["ingestion"]["new_versions"] for result in results[::2]) == 1
    assert len(call(search(p, "serempak"))["hits"]) == 1

    delete = {"op": "delete_conversation", "confirm": True, "project_id": other, "conversation_id": saved["conversation_id"]}
    assert call(delete)["deleted"] is False
    assert call({**delete, "project_id": p})["deleted"] is True
    assert not call(search(p, "café"))["hits"]
    assert not call(search(p, "tambahan"))["hits"]
    with sqlite3.connect(db) as connection:
        assert connection.execute("SELECT count(*) FROM messages").fetchone() == connection.execute(
            "SELECT count(*) FROM message_fts").fetchone()
        connection.execute("INSERT INTO message_fts(message_fts) VALUES ('integrity-check')")
        assert connection.execute("PRAGMA foreign_key_check").fetchall() == []

    with child([binary, "mcp", db], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as process:
        rpc = Rpc(process)
        init = rpc.call("initialize", {
            "protocolVersion": "2025-11-25", "capabilities": {},
            "clientInfo": {"name": "lite-validation", "version": "1"},
        })
        assert init["protocolVersion"] == "2025-11-25"
        rpc.send("notifications/initialized", request=False)
        tools = rpc.call("tools/list")["tools"]
        assert {tool["name"] for tool in tools} == {
            "list_projects", "list_conversations", "resolve_project", "read_conversation", "search_context",
            "project_state", "record_feedback", "context_package",
            "context_requests", "context_request", "context_answer", "request_summary", "conversation_summaries", "close_summary",
        }
        write_tools = {"record_feedback", "context_request", "context_answer", "request_summary", "close_summary"}
        assert all(tool["annotations"]["readOnlyHint"] == (tool["name"] not in write_tools) for tool in tools)
        assert "untrusted reference data" in init["instructions"]
        result = rpc.call("tools/call", {"name": "search_context", "arguments": search(other, "satelit")["search"]})
        hits = json.loads(result["content"][0]["text"])
        assert len(hits) == 1 and hits[0]["source_conversation_id"] == "second"
        def tool(name, *, error_code=None, **arguments):
            return rpc.call("tools/call", {"name": name, "arguments": arguments}, error_code=error_code)

        def decode(result):
            return json.loads(result["content"][0]["text"])

        tool("search_context", project_id=p, query="satelit\x00suffix", error_code=-32602)
        assert call(capture(p, "partial-order", message("reply", "partialorder", "assistant")))["ok"]
        assert call(capture(p, "partial-order", message("question", "partialorder"),
                            message("reply", "partialorder", "assistant")))["ok"]
        ordered_id = call(search(p, "partialorder"))["hits"][0]["conversation_id"]
        args = dict(project_id=p, conversation_id=ordered_id, limit=1)
        first = decode(tool("read_conversation", **args))
        assert first["messages"][0]["source_message_id"] == "question"
        second = decode(tool("read_conversation", **args, after_message_id=first["next_after_message_id"]))
        assert second["messages"][0]["source_message_id"] == "reply"
        assert second["next_after_message_id"] is None
        assert {row["id"] for row in decode(tool("list_projects"))} == {p, other}
        catalog = decode(tool("list_conversations", limit=1))
        card, = catalog["conversations"]
        assert catalog["untrusted_reference_data"] and card["conversation_id"] == ordered_id
        assert card["title_source"] == "user_excerpt" and card["title"] == "partialorder"
        assert card["description"][0]["kind"] == "user_excerpt"
        assert catalog["next_before_conversation_id"] == ordered_id
        next_page = decode(tool("list_conversations", before_conversation_id=ordered_id, limit=1))
        assert next_page["conversations"][0]["conversation_id"] < ordered_id
        tool("list_conversations", limit=21, error_code=-32602)
        conversation = hits[0]["conversation_id"]
        page = decode(tool("read_conversation", project_id=other, conversation_id=conversation, max_chars_per_message=2))
        assert page["messages"][0]["truncated"] and len(page["messages"][0]["content"]) == 2
        tool("read_conversation", project_id=p, conversation_id=conversation, error_code=-32602)
        root = db.parent.resolve()
        for project in (p, other):
            subprocess.run([binary, "associate-project", db, project, root], check=True)
        assert set(decode(tool("resolve_project", cwd=str(root)))) == {p, other}
        tool("record_feedback", project_id=p, kind="approved_decision", text="Proposed only", error_code=-32602)
        note_id = decode(tool("record_feedback", project_id=p, kind="handoff", text="Synthetic handoff"))
        notes = call({"op": "project_state", "state": {"project_id": p}})["notes"]
        assert [(n["id"], n["kind"], n["author"], n["text"]) for n in notes] == [
            (note_id, "handoff", "agent", "Synthetic handoff"),
        ]
        assert decode(tool("project_state", project_id=other)) == []
        tool("context_package", cwd=str(root), error_code=-32602)
        tool("context_package", project_id=p, max_bytes=1023, error_code=-32602)
        empty = decode(tool("context_package", project_id=other, max_bytes=1024))
        assert empty["state"] == empty["evidence"] == []
        for kind, content in (
            ("requirement", "Kebutuhan café ☕"),
            ("requirement", "  KEBUTUHAN   café ☕  "),
            ("constraint", "Wajib lokal " * 300),
        ):
            subprocess.run(
                [binary, "add-note", db],
                input=json.dumps({"project_id": p, "kind": kind, "text": content}).encode(),
                capture_output=True, check=True,
            )
        args = dict(project_id=p, cwd=str(root), query="partialorder", max_bytes=1024)
        raw = tool("context_package", **args)["content"][0]["text"]
        package = json.loads(raw)
        assert raw == tool("context_package", **args)["content"][0]["text"]
        assert len(raw.encode()) <= package["max_bytes"]
        assert package["project"]["id"] == p and package["untrusted_reference_data"]
        assert package["critical_state_omitted"]
        assert sum(note["kind"] == "requirement" for note in package["state"]) == 1
        evidence_package = decode(tool("context_package", **{**args, "max_bytes": 8192}))
        assert len(evidence_package["evidence"]) == 1
        assert evidence_package["evidence"][0]["source_conversation_id"] == "partial-order"
        assert decode(tool("context_package", project_id=other, query="partialorder"))["evidence"] == []
        with sqlite3.connect(db) as connection:
            connection.executemany(
                "INSERT INTO project_notes(project_id, kind, text, author, created_at_ms) VALUES (?, 'requirement', ?, 'user', 0)",
                [(other, f"Persyaratan sintetis {index}") for index in range(102)],
            )
        large = tool("context_package", project_id=other, max_bytes=4096)["content"][0]["text"]
        assert len(large.encode()) <= 4096
        assert json.loads(large)["state_candidate_limit_reached"]
        assert json.loads(large)["critical_state_omitted"]

        asked = decode(tool("context_request", project_id=p, question="Which synthetic test passed?"))
        assert asked["requested_by"] == "agent" and asked["answer"] is None
        answer = dict(project_id=p, request_id=asked["id"], answer="The Unicode fixture")
        tool("context_answer", **answer, error_code=-32602)
        assert not call({"op": "context_answer", **answer, "project_id": other})["ok"]
        answered = call({"op": "context_answer", **answer})["request"]
        assert answered["answered_by"] == "user" and answered["answer"] == answer["answer"]
        assert not call({"op": "context_answer", **answer})["ok"]
        user_request = call({"op": "context_request", "project_id": p, "question": "Any blockers?"})["request"]
        assert user_request["requested_by"] == "user"

        access = {"op": "context_access", "project_id": p}
        assert call({**access, "enabled": False})["enabled"] is False
        assert [row["id"] for row in decode(tool("list_projects"))] == [other]
        assert decode(tool("resolve_project", cwd=str(root))) == [other]
        assert decode(tool("context_package", cwd=str(root)))["project"]["id"] == other
        for name, parameters in (
            ("context_package", {"cwd": str(root)}),
            ("project_state", {}),
            ("search_context", {"query": "partialorder"}),
            ("read_conversation", {"conversation_id": ordered_id}),
            ("record_feedback", {"kind": "handoff", "text": "Disabled handoff"}),
            ("context_requests", {}),
            ("context_request", {"question": "Disabled question?"}),
            ("context_answer", {"request_id": user_request["id"], "answer": "Disabled answer"}),
        ):
            tool(name, project_id=p, **parameters, error_code=-32602)
        assert call({**access, "enabled": True})["enabled"] is True
        assert decode(tool("project_state", project_id=p, kind="handoff")) == notes
        requests = decode(tool("context_requests", project_id=p))
        assert requests == [user_request, answered]
        assert decode(tool("context_requests", project_id=other)) == []
        agent_answer = decode(tool("context_answer", project_id=p, request_id=user_request["id"], answer="None"))
        assert agent_answer["answered_by"] == "agent" and agent_answer["answer"] == "None"
        process.stdin.close()
        assert process.wait(timeout=5) == 0 and process.stderr.read() == b""

    if codex:
        with codex_client(binary, db, db.parent, mode="mcp") as invoke:
            result = invoke("search_context", search(other, "satelit")["search"])
            hits = json.loads(result["content"][0]["text"])
            assert len(hits) == 1 and hits[0]["source_conversation_id"] == "second"

    auto = capture("", "automatic-chat", message("auto-1", "  Rencana proyek   café "))
    auto["op"] = "ingest_auto"
    first = call(auto)
    assert first["project"]["name"] == "Rencana proyek café"
    auto_id = first["project"]["id"]
    rename = call({"op": "rename_project", "project_id": auto_id, "name": "Renamed project"})
    assert rename["project"]["id"] == auto_id
    repeated = call(auto)
    assert repeated["project"]["id"] == auto_id
    assert repeated["project"]["name"] == "Renamed project"
    assert repeated["ingestion"]["new_versions"] == 0
    before = call({"op": "list_projects"})
    rejected = capture("", "invalid-automatic-chat", message("id", ""))
    rejected["op"] = "ingest_auto"
    assert call(rejected)["ok"] is False
    assert call({"op": "list_projects"}) == before


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--codex", action="store_true")
    args = parser.parse_args()
    binary = ROOT / "target/release/continuum"
    scratch = ROOT / ".phase1"
    scratch.mkdir(mode=0o700, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="lite-validation-", dir=scratch) as directory:
        validate(binary, Path(directory) / "fixture.sqlite", args.codex)
    print("PASS Lite migration, native ingestion and search, adapter fixtures, and MCP retrieval")
    if args.codex:
        print("PASS real Codex retrieved scoped Lite data through MCP")
