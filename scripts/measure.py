#!/usr/bin/env python3
"""Measure a release build using warm file cache and an isolated synthetic DB."""

import argparse
import json
from pathlib import Path
import statistics
import struct
import subprocess
import tempfile
import time

from validate import ROOT, Rpc, child, frame


def rss(pid, field):
    for line in Path(f"/proc/{pid}/status").read_text().splitlines():
        name, _, value = line.partition(":")
        if name == field:
            return int(value.split()[0])
    raise RuntimeError(f"{field} missing for {pid}")


def native_exchange(process, request):
    process.stdin.write(frame(request))
    process.stdin.flush()
    size, = struct.unpack("=I", process.stdout.read(4))
    result = json.loads(process.stdout.read(size))
    assert result["ok"], result
    return result


def summarize(values):
    ordered = sorted(values)
    return {
        "p50_ms": round(statistics.median(values), 3),
        "p95_ms": round(ordered[(95 * len(values) + 99) // 100 - 1], 3),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--binary", type=Path, default=ROOT / "target/release/continuum")
    args = parser.parse_args()
    binary = args.binary.resolve(strict=True)
    scratch = ROOT / ".phase1"
    scratch.mkdir(mode=0o700, exist_ok=True)
    startup = []
    writes = []
    reads = []
    with tempfile.TemporaryDirectory(dir=scratch, prefix="measure-") as directory:
        db = Path(directory) / "measure.sqlite"
        subprocess.run([binary, "sqlite-info", db], check=True, timeout=10)
        for _ in range(30):
            start = time.perf_counter_ns()
            subprocess.run([binary, "sqlite-info", db], stdout=subprocess.DEVNULL, check=True, timeout=10)
            startup.append((time.perf_counter_ns() - start) / 1e6)

        with child([binary, "native-host", db], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as process:
            for index in range(500):
                key = str(index)
                for op, samples in (("put", writes), ("get", reads)):
                    request = {"op": op, "key": key}
                    if op == "put":
                        request["value"] = "synthetic benchmark payload " * 16
                    start = time.perf_counter_ns()
                    native_exchange(process, request)
                    samples.append((time.perf_counter_ns() - start) / 1e6)
            native_peak = rss(process.pid, "VmHWM")

        with child([binary, "mcp-proof", db], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as process:
            rpc = Rpc(process)
            rpc.call("initialize", {
                "protocolVersion": "2025-11-25", "capabilities": {},
                "clientInfo": {"name": "continuum-measure", "version": "1"},
            })
            rpc.send("notifications/initialized", request=False)
            rpc.call("tools/list")
            time.sleep(1)
            idle = rss(process.pid, "VmRSS")
            for index in range(100):
                rpc.call("tools/call", {"name": "get_context", "arguments": {"key": str(index)}})
            mcp_peak = rss(process.pid, "VmHWM")

    print(json.dumps({
        "binary_bytes": binary.stat().st_size,
        "startup_and_sqlite_info_30_runs": summarize(startup),
        "native_put_round_trip_500_runs": summarize(writes),
        "native_get_round_trip_500_runs": summarize(reads),
        "native_active_peak_rss_kib": native_peak,
        "mcp_idle_rss_kib_after_1s": idle,
        "mcp_peak_rss_kib_after_100_calls": mcp_peak,
    }, indent=2))


if __name__ == "__main__":
    main()
