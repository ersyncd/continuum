#!/usr/bin/env python3
"""Benchmark project-scoped FTS5 over isolated synthetic datasets on Linux."""

import json
from pathlib import Path
import sqlite3
import subprocess
import tempfile
import time

from measure import native_exchange, rss, summarize
from validate import ROOT, child, frame
from validate_lite import capture, message, search

QUERIES = ("transaksi", "pemulihan indeks", "langka", "tidakditemukan")


def timed_exchange(process, request):
    start = time.perf_counter_ns()
    result = native_exchange(process, request)
    return result, (time.perf_counter_ns() - start) / 1e6


def measure(binary, db, count):
    command = [binary, "native-lite", db]
    batches = []
    warm = []
    fresh = []
    package_timings = []
    package_sizes = []
    repeat_timings = []
    with child(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as process:
        projects = [
            native_exchange(process, {"op": "create_project", "name": f"Project {index}"})["project"]["id"]
            for index in range(10)
        ]
        time.sleep(1)
        idle = rss(process.pid, "VmRSS")
        for batch in range(count // 100):
            messages = [
                message(
                    f"message-{index}",
                    f"Catatan {batch}-{index}. Panduan transaksi dan pemulihan indeks. "
                    f"Synthetic database context for repeatable local retrieval. "
                    f"{'langka' if index == 0 else 'rutin'}",
                )
                for index in range(100)
            ]
            _, elapsed = timed_exchange(process, capture(projects[batch % 10], f"source-{batch}", *messages))
            batches.append(elapsed)
        for index in range(200):
            _, elapsed = timed_exchange(process, search(projects[index % 10], QUERIES[index % 4], 10))
            warm.append(elapsed)
        for index in range(40):
            request = {"op": "context_package", "package": {
                "project_id": projects[index % 10], "query": QUERIES[index % 4],
                "max_bytes": 8192,
            }}
            reply, elapsed = timed_exchange(process, request)
            assert reply["ok"], reply
            size = len(json.dumps(reply["package"], ensure_ascii=False, separators=(",", ":")).encode())
            assert size <= 8192
            package_timings.append(elapsed)
            package_sizes.append(size)
        for _ in range(30):
            reply, elapsed = timed_exchange(process, capture(projects[(count // 100 - 1) % 10], f"source-{count // 100 - 1}", *messages))
            assert reply["ok"], reply
            repeat_timings.append(elapsed)
        peak = rss(process.pid, "VmHWM")
    with sqlite3.connect(db) as connection:
        connection.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        try:
            fts_bytes = connection.execute(
                "SELECT sum(pgsize) FROM dbstat WHERE name LIKE 'message_fts_%'"
            ).fetchone()[0]
        except sqlite3.OperationalError:
            fts_bytes = None
    for index in range(40):
        start = time.perf_counter_ns()
        result = subprocess.run(
            command, input=frame(search(projects[index % 10], QUERIES[index % 4], 10)),
            capture_output=True, check=True, timeout=10,
        )
        assert json.loads(result.stdout[4:])["ok"], result.stdout
        fresh.append((time.perf_counter_ns() - start) / 1e6)
    return {
        "messages": count,
        "database_bytes": db.stat().st_size,
        "fts_shadow_bytes": fts_bytes,
        "ingest_total_ms": round(sum(batches), 3),
        "ingest_per_100_messages": summarize(batches),
        "warm_search_200": summarize(warm),
        "fresh_process_search_40_warm_file_cache": summarize(fresh),
        "context_package_40": summarize(package_timings),
        "max_context_package_bytes": max(package_sizes),
        "repeat_capture_per_100_messages_30": summarize(repeat_timings),
        "native_idle_rss_kib": idle,
        "native_peak_rss_kib": peak,
    }


if __name__ == "__main__":
    binary = (ROOT / "target/release/continuum").resolve(strict=True)
    scratch = ROOT / ".phase1"
    scratch.mkdir(mode=0o700, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=scratch, prefix="measure-lite-") as temp:
        results = [measure(binary, Path(temp) / f"{count}.sqlite", count) for count in (1000, 10000, 100000)]
    print(json.dumps({"binary_bytes": binary.stat().st_size, "datasets": results}, indent=2))
