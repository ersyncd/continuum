#!/usr/bin/env python3
"""Exercise a prebuilt bundle with disposable application data and registration."""

import contextlib
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import tomllib
from unittest.mock import patch
from uuid import uuid4


def native(host, origin, request):
    body = json.dumps(request).encode()
    result = subprocess.run(
        [host, origin], input=struct.pack("=I", len(body)) + body,
        capture_output=True, timeout=10, check=True,
    )
    assert not result.stderr, result.stderr
    (length,) = struct.unpack("=I", result.stdout[:4])
    assert length == len(result.stdout) - 4
    reply = json.loads(result.stdout[4:])
    assert reply["ok"], reply
    return reply


def read_agent_project(config, project, enabled):
    with subprocess.Popen(
        [config["command"], *config["args"]], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
        stderr=subprocess.PIPE, text=True,
    ) as process:
        try:
            def send(message):
                process.stdin.write(json.dumps({"jsonrpc": "2.0", **message}) + "\n")
                process.stdin.flush()

            send({"id": 1, "method": "initialize", "params": {
                "protocolVersion": "2025-06-18", "capabilities": {},
                "clientInfo": {"name": "continuum-package-smoke", "version": "1"},
            }})
            assert json.loads(process.stdout.readline())["result"]["serverInfo"]["name"] == "continuum"
            send({"method": "notifications/initialized"})
            send({"id": 2, "method": "tools/call", "params": {"name": "list_projects", "arguments": {}}})
            result = json.loads(process.stdout.readline())["result"]
            assert not result.get("isError"), result
            listed = json.loads(result["content"][0]["text"])
            assert listed == ([project] if enabled else []), listed
            process.stdin.close()
            assert process.wait(timeout=10) == 0
            assert not process.stderr.read()
        finally:
            if process.poll() is None:
                process.kill()


def verify(archive, work):
    with archive.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    assert archive.with_name(f"{archive.name}.sha256").read_text().split() == [digest, archive.name]
    unpacked = work / "unpacked bundle"
    if archive.name.endswith(".tar.gz"):
        shutil.unpack_archive(archive, unpacked, filter="data")
    else:
        shutil.unpack_archive(archive, unpacked)
    (bundle,) = unpacked.iterdir()
    spec = importlib.util.spec_from_file_location("bundled_installer", bundle / "scripts/install.py")
    installer = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(installer)
    with patch.dict(os.environ, {
        "HOME": str(work / "home"), "LOCALAPPDATA": str(work / "local data"),
        "XDG_DATA_HOME": str(work / "data"), "XDG_CONFIG_HOME": str(work / "config"),
        "CONTINUUM_DB": str(work / "unintended.sqlite"),
    }):
        def setup(*args):
            with patch.object(sys, "argv", ["install.py", *args]), contextlib.redirect_stdout(io.StringIO()) as output:
                installer.main()
            return output.getvalue()

        def database_id(report):
            return re.search(r"Database ID: ([0-9a-f]{32})", report)[1]

        if installer.WINDOWS:
            powershell = shutil.which("pwsh") or shutil.which("powershell")
            wrapper = [powershell, "-NoProfile", "-File", bundle / "install.ps1"]
        else:
            wrapper = [bundle / "install.sh"]
        printed_config = subprocess.check_output([*wrapper, "codex-config"], timeout=30)
        assert tomllib.loads(printed_config.decode())["mcp_servers"]["continuum"]["args"][0] == "mcp"

        # Windows' production registry is only used on a disposable Actions runner.
        if installer.WINDOWS and os.environ.get("GITHUB_ACTIONS") != "true":
            installer.HOST = f"local.continuum.smoke.{uuid4().hex}"
        data, runtime, registration = installer.paths()
        assert data.is_relative_to(work) and registration.is_relative_to(work)
        binary = runtime / installer.BINARY_NAME
        db = data / "context.sqlite"
        setup_args = ["install", "--binary", str(bundle / "bin" / installer.BINARY_NAME)]
        try:
            if installer.HOST == "local.continuum.phase1":
                subprocess.run(wrapper, timeout=30, check=True)
            else:
                setup(*setup_args)
            original_id = database_id(setup("doctor"))
            origin = f"chrome-extension://{installer.unpacked_extension_id(runtime / 'extension')}/"
            entry = json.loads(registration.read_text())
            assert entry["allowed_origins"] == [origin]
            host = entry["path"]
            assert native(host, origin, {"op": "health"})["database_id"] == original_id
            config = tomllib.loads(setup("codex-config"))["mcp_servers"]["continuum"]
            assert config == {"command": str(binary), "args": ["mcp", str(db)]}
            project = native(host, origin, {"op": "create_project", "name": "Bundle smoke"})["project"]
            read_agent_project(config, project, enabled=True)
            native(host, origin, {"op": "context_access", "project_id": project["id"], "enabled": False})
            read_agent_project(config, project, enabled=False)
            native(host, origin, {"op": "context_access", "project_id": project["id"], "enabled": True})
            backup, export = work / "migration backup.sqlite", work / "export.jsonl"
            subprocess.run([binary, "backup", db, backup], timeout=10, check=True)
            subprocess.run([binary, "export", db, export], timeout=10, check=True)
            assert any(json.loads(line).get("id") == project["id"] for line in export.read_text().splitlines())
            try:
                setup(*setup_args, "--restore-from", str(backup))
            except ValueError as error:
                assert "existing installation database" in str(error)
            else:
                raise AssertionError("setup overwrote an existing database")
            setup(*setup_args)
            assert database_id(setup("doctor")) == original_id
            read_agent_project(config, project, enabled=True)
            assert not (work / "unintended.sqlite").exists()
        finally:
            setup("uninstall")
            if installer.WINDOWS:
                import winreg

                assert not installer.registered_on_windows(registration)
                # The installer preserves unrelated registry values. This test owns its unique key.
                try:
                    winreg.DeleteKey(winreg.HKEY_CURRENT_USER, installer.registry_key())
                except FileNotFoundError:
                    pass
        setup("uninstall")
        assert db.is_file() and not binary.exists() and not registration.exists()
        with patch.dict(os.environ, {
            "HOME": str(work / "migrated home"), "LOCALAPPDATA": str(work / "migrated local data"),
            "XDG_DATA_HOME": str(work / "migrated data"), "XDG_CONFIG_HOME": str(work / "migrated config"),
        }):
            try:
                setup(*setup_args, "--restore-from", str(backup))
                assert database_id(setup("doctor")) == original_id
                migrated = tomllib.loads(setup("codex-config"))["mcp_servers"]["continuum"]
                assert migrated["args"][1] != str(db)
                read_agent_project(migrated, project, enabled=True)
            finally:
                setup("uninstall")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="continuum-bundle-") as temp:
        verify(Path(sys.argv[1]).resolve(), Path(temp))
    print("PASS archive, setup, registered host, MCP isolation, restart, upgrade, backup, export, restore, and uninstall")
