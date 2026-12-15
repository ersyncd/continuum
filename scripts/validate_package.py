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
    installer.HOST = f"local.continuum.smoke.{uuid4().hex}"

    with patch.dict(os.environ, {
        "HOME": str(work / "home"), "LOCALAPPDATA": str(work / "local data"),
        "XDG_DATA_HOME": str(work / "data"), "XDG_CONFIG_HOME": str(work / "config"),
        "CONTINUUM_DB": str(work / "unintended.sqlite"),
    }):
        data, runtime, registration = installer.paths()
        assert data.is_relative_to(work) and registration.is_relative_to(work)
        if not installer.WINDOWS:
            subprocess.run([bundle / "install.sh"], check=True)
        binary = runtime / installer.BINARY_NAME
        db = data / "context.sqlite"

        def setup(*args):
            with patch.object(sys, "argv", ["install.py", *args]), contextlib.redirect_stdout(io.StringIO()) as output:
                installer.main()
            return output.getvalue()

        def database_id(report):
            return re.search(r"Database ID: ([0-9a-f]{32})", report)[1]

        try:
            for attempt in range(2):
                setup("install", "--binary", str(bundle / "bin" / installer.BINARY_NAME))
                report = setup("doctor")
                extension_id = installer.unpacked_extension_id(runtime / "extension")
                assert json.loads(registration.read_text())["allowed_origins"] == [f"chrome-extension://{extension_id}/"]
                config = tomllib.loads(setup("codex-config"))["mcp_servers"]["continuum"]
                assert config == {"command": str(binary), "args": ["mcp", str(db)]}
                request = b'{"op":"health"}'
                reply = subprocess.check_output([binary, "native-lite", db], input=struct.pack("=I", len(request)) + request)
                assert json.loads(reply[4:])["database_id"] == database_id(report)
                if attempt == 0:
                    original_id = database_id(report)
            assert database_id(report) == original_id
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


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="continuum-bundle-") as temp:
        verify(Path(sys.argv[1]).resolve(), Path(temp))
    print("PASS archive checksum, launcher setup, registration, database identity, upgrade, and uninstall")
