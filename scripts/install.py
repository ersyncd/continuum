#!/usr/bin/env python3
"""Manage a Continuum installation for the current user."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import stat
import struct
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
HOST = "local.continuum.phase1"
WINDOWS = sys.platform == "win32"
BINARY_NAME = "continuum.exe" if WINDOWS else "continuum"
PLATFORM_NAME = {"win32": "windows", "darwin": "macos"}.get(sys.platform, "linux")
INSTALL_MARKER = f"continuum-{PLATFORM_NAME}-v1\n".encode()
BRAVE_DIRECTORY = "BraveSoftware/Brave-Browser"
EXTENSION_FILES = (
    "bridge.css", "bridge.html", "bridge.js", "bridge-overlay.js", "bridge-panel.html",
    "chat-controls.js", "contexts.js", "manifest.json",
    "continuum.svg", "continuum-16.png", "continuum-32.png", "continuum-128.png",
    "providers/chatgpt/adapter.js", "providers/deepseek/adapter.js", "providers/gemini/adapter.js",
    "platforms.js", "summary-preflight.css", "summary-preflight.js", "summary.js",
    "sync-entry.js", "sync-worker.js",
)


PROVIDER_DIRECTORIES = ("providers", "providers/chatgpt", "providers/deepseek", "providers/gemini")
LEGACY_EXTENSION_FILES = ("chatgpt.js", "gemini.js")


def xdg(key, fallback):
    path = Path(os.environ.get(key, ""))
    return path if path.is_absolute() else Path.home() / fallback


def write(path, content, mode=0o600):
    fd, name = tempfile.mkstemp(dir=path.parent)
    staged = Path(name)
    try:
        with os.fdopen(fd, "wb") as temporary:
            if not WINDOWS:
                os.fchmod(temporary.fileno(), mode)
            temporary.write(content)
            temporary.flush()
            os.fsync(temporary.fileno())
        staged.replace(path)
    finally:
        staged.unlink(missing_ok=True)


def paths():
    if WINDOWS:
        data = xdg("LOCALAPPDATA", "AppData/Local") / "Continuum"
        runtime = data / "app"
        return data, runtime, runtime / f"{HOST}.json"
    if sys.platform == "darwin":
        config = Path.home() / "Library/Application Support"
        data = config / "Continuum"
    else:
        data = xdg("XDG_DATA_HOME", ".local/share") / "continuum"
        config = xdg("XDG_CONFIG_HOME", ".config")
    runtime = data / "app"
    return data, runtime, config / BRAVE_DIRECTORY / "NativeMessagingHosts" / f"{HOST}.json"


def private_directory(path):
    path.mkdir(parents=True, mode=0o700, exist_ok=True)
    info = path.lstat()
    if not stat.S_ISDIR(info.st_mode):
        raise ValueError(f"Expected an installation directory: {path}")
    if WINDOWS:
        if info.st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
            raise ValueError(f"Refusing a reparse point at {path}")
    elif info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise ValueError(f"Expected a user-owned private directory: {path}")


def registry_key():
    return rf"SOFTWARE\BraveSoftware\Brave-Browser\NativeMessagingHosts\{HOST}"


def registered_on_windows(path, operation=None):
    import winreg

    key = registry_key()
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key) as entry:
            previous = winreg.QueryValueEx(entry, "")
    except FileNotFoundError:
        previous = None
    if previous is not None and previous != (str(path), winreg.REG_SZ):
        raise ValueError(f"Refusing to replace or remove an existing registration at HKCU\\{key}")
    if operation == "install":
        with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, key, 0, winreg.KEY_SET_VALUE) as entry:
            winreg.SetValueEx(entry, "", 0, winreg.REG_SZ, str(path))
    elif operation == "uninstall" and previous is not None:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key, 0, winreg.KEY_SET_VALUE) as entry:
            winreg.DeleteValue(entry, "")
    return previous is not None


def manifest(host, extension_id):
    return {
        "name": HOST,
        "description": "Continuum Lite host",
        "path": str(host),
        "type": "stdio",
        "allowed_origins": [f"chrome-extension://{extension_id}/"],
    }


def id_type(value):
    if not re.fullmatch(r"[a-p]{32}", value):
        raise argparse.ArgumentTypeError("expected a Chromium extension ID (32 letters a–p)")
    return value


def ensure_owned_manifest(path, host):
    if path.is_symlink():
        raise ValueError(f"Refusing a symlink at {path}")
    if path.exists():
        installed = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(installed, dict) or installed.get("path") != str(host) or installed.get("name") != HOST:
            raise ValueError(f"Refusing to replace or remove an existing manifest at {path}")
        return installed
    return None


def registered_origin(entry):
    if entry is not None and entry.get("type") == "stdio":
        origins = entry.get("allowed_origins")
        if isinstance(origins, list) and len(origins) == 1 and isinstance(origins[0], str):
            match = re.fullmatch(r"chrome-extension://([a-p]{32})/", origins[0])
            if match:
                return origins[0], match[1]
    raise ValueError("Invalid or missing Native Messaging registration. Run the installer to repair it.")


def unpacked_extension_id(extension):
    # Chromium hashes the native absolute path and maps the first 16 digest bytes to a–p.
    path = str(extension.resolve(strict=True))
    if WINDOWS:
        if re.match(r"^[a-z]:", path):
            path = path[0].upper() + path[1:]
        native_path = path.encode("utf-16-le", errors="surrogatepass")
    else:
        native_path = os.fsencode(path)
    return hashlib.sha256(native_path).hexdigest()[:32].translate(
        str.maketrans("0123456789abcdef", "abcdefghijklmnop"),
    )


def configuration(binary, db):
    command = json.dumps(str(binary), ensure_ascii=False)
    arguments = json.dumps(["mcp", str(db)], ensure_ascii=False)
    return f"[mcp_servers.continuum]\ncommand = {command}\nargs = {arguments}"


def link_agent(agent, binary, db):
    if not os.access(binary, os.X_OK) or not db.is_file():
        raise ValueError("Install Continuum before linking a coding agent")
    executable = shutil.which(agent)
    if not executable:
        raise ValueError(f"{agent} is not on PATH")
    if WINDOWS and Path(executable).suffix.lower() != ".exe":
        raise ValueError(f"{agent} resolves to a shell wrapper. Use the manual MCP setup in docs/site/agents.html.")
    command = [executable, "mcp", "add", "continuum"]
    if agent == "opencode":
        command.append("--global")
    subprocess.run([*command, "--", binary, "mcp", db], check=True)
    print(f"Open a fresh {agent} session and ask it to list enabled Continuum contexts.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="operation", required=True)
    install = sub.add_parser("install")
    install.add_argument("--binary", type=Path, default=ROOT / "target/release" / BINARY_NAME)
    install.add_argument("--extension-id", type=id_type)
    install.add_argument("--managed-extension", action="store_true", help="Register the installed Bridge folder")
    install.add_argument("--restore-from", type=Path, metavar="BACKUP",
                         help="Restore a Continuum backup on the first install")
    doctor = sub.add_parser("doctor")
    doctor.add_argument("--extension-id", type=id_type)
    agent = sub.add_parser("agent", help="Register Continuum in the selected agent's user configuration")
    agent.add_argument("name", choices=("codex", "grok", "opencode"))
    sub.add_parser("codex-config")
    sub.add_parser("uninstall")
    args = parser.parse_args()
    data, runtime, registration = paths()
    db, binary, extension = data / "context.sqlite", runtime / BINARY_NAME, runtime / "extension"
    host = binary if WINDOWS else runtime / "native-host"

    launcher = f"#!/bin/sh\nexport CONTINUUM_DB={shlex.quote(str(db))}\nexec {shlex.quote(str(binary))} \"$@\"\n"
    marker = runtime / ".continuum-install"
    if args.operation in {"install", "uninstall", "doctor", "agent"} and (runtime.exists() or runtime.is_symlink()):
        private_directory(data)
        private_directory(runtime)
        if any(runtime.iterdir()) and (
            marker.is_symlink() or not marker.is_file() or marker.read_bytes() != INSTALL_MARKER
        ):
            raise ValueError(f"Refusing to manage an unrecognized installation at {runtime}")

    if args.operation == "install":
        if args.extension_id and args.managed_extension:
            raise ValueError("Choose either --managed-extension or --extension-id")
        if args.restore_from is not None and any(
            os.path.lexists(data / f"context.sqlite{suffix}") for suffix in ("", "-wal", "-shm", "-journal")
        ):
            raise ValueError("Cannot restore into an existing installation database or SQLite sidecar")
        previous = ensure_owned_manifest(registration, host)
        if WINDOWS:
            registered_on_windows(registration)
        extension_id = args.extension_id
        if previous is not None and not (extension_id or args.managed_extension):
            _, extension_id = registered_origin(previous)
        release = args.binary.read_bytes()
        if not release or not os.access(args.binary, os.X_OK):
            raise ValueError("Build the release binary first or pass an executable with --binary")
        assets = {name: (ROOT / "extension" / name).read_bytes() for name in EXTENSION_FILES}
        private_directory(data)
        if args.restore_from is not None:
            subprocess.run([args.binary.resolve(), "restore", args.restore_from, db], check=True)
        private_directory(runtime)
        write(marker, INSTALL_MARKER)
        private_directory(extension)
        managed_id = unpacked_extension_id(extension)
        extension_id = extension_id or managed_id
        for directory in PROVIDER_DIRECTORIES:
            private_directory(extension / directory)
        write(binary, release, 0o700)
        if not WINDOWS:
            write(host, launcher.encode(), 0o700)
        for name, content in assets.items():
            write(extension / name, content)
        for name in LEGACY_EXTENSION_FILES:
            (extension / name).unlink(missing_ok=True)
        subprocess.run([binary, "sqlite-info", db], check=True, **({} if WINDOWS else {"umask": 0o077}))
        registration.parent.mkdir(parents=True, exist_ok=True)
        write(registration, json.dumps(manifest(host, extension_id), indent=2).encode() + b"\n")
        if WINDOWS:
            registered_on_windows(registration, "install")
        print(f"Load unpacked extension from {extension}")
        if extension_id == managed_id:
            print("This Bridge folder is registered. No extension ID is needed.")
        else:
            print("A custom Bridge registration was kept or requested. Use its existing folder "
                  "or rerun install --managed-extension to register the installed folder.")
    elif args.operation == "uninstall":
        ensure_owned_manifest(registration, host)
        for directory in [data, runtime, extension]:
            if directory.exists() or directory.is_symlink():
                private_directory(directory)
        for name in PROVIDER_DIRECTORIES:
            directory = extension / name
            if directory.exists() or directory.is_symlink():
                private_directory(directory)
        if WINDOWS:
            registered_on_windows(registration)
        binary.unlink(missing_ok=True)
        if WINDOWS:
            registered_on_windows(registration, "uninstall")
        else:
            host.unlink(missing_ok=True)
        registration.unlink(missing_ok=True)
        for name in (*EXTENSION_FILES, *LEGACY_EXTENSION_FILES):
            (extension / name).unlink(missing_ok=True)
        for name in reversed(PROVIDER_DIRECTORIES):
            directory = extension / name
            if directory.is_dir() and not any(directory.iterdir()):
                directory.rmdir()
        if extension.is_dir() and not any(extension.iterdir()):
            extension.rmdir()
        if runtime.is_dir() and not any(path != marker for path in runtime.iterdir()):
            marker.unlink(missing_ok=True)
            runtime.rmdir()
        print(f"Database retained at {db}. Remove the unpacked extension from Brave if loaded.")
    elif args.operation == "codex-config":
        print(configuration(binary, db))
    elif args.operation == "agent":
        link_agent(args.name, binary, db)
    else:
        for label, path in (("Binary", binary), ("Database", db), ("Brave extension", extension), ("Brave registration", registration)):
            print(f"{label}: {path}")
        if WINDOWS:
            print(f"Brave registry key: HKCU\\{registry_key()}")
            if not registered_on_windows(registration):
                raise ValueError("Missing Brave Native Messaging registry entry")
        for directory in [data, runtime, extension]:
            if not directory.is_dir():
                raise ValueError(f"Missing installation directory: {directory}")
            private_directory(directory)
        if not db.is_file():
            raise ValueError(f"Missing Continuum database: {db}")
        if not os.access(binary, os.X_OK) or not os.access(host, os.X_OK):
            raise ValueError("An installed executable is missing or inaccessible")
        origin, extension_id = registered_origin(ensure_owned_manifest(registration, host))
        if args.extension_id and extension_id != args.extension_id:
            raise ValueError(f"Registered extension ID {extension_id} does not match {args.extension_id}")
        if host.is_symlink() or (not WINDOWS and host.read_bytes() != launcher.encode()):
            raise ValueError("Native Messaging launcher differs from the generated binary and database configuration")
        subprocess.run([binary, "check", db], check=True)
        request = b'{"op":"health"}'
        try:
            output = subprocess.run(
                [host, origin, *(["--parent-window=0"] if WINDOWS else [])],
                input=struct.pack("=I", len(request)) + request,
                capture_output=True, timeout=10, check=True,
            ).stdout
            size, = struct.unpack("=I", output[:4])
            response = json.loads(output[4:])
            if (size != len(output) - 4 or response.get("ok") is not True
                    or response.get("protocol") != 1
                    or not re.fullmatch(r"[0-9a-f]{32}", response.get("database_id", ""))):
                raise ValueError("Unexpected Native Messaging response")
        except (subprocess.SubprocessError, struct.error, ValueError, AttributeError, TypeError):
            raise ValueError("Native Messaging launcher failed its framed health check") from None
        print(f"Database ID: {response['database_id']}")
        print(f"Native Messaging launcher responded for {extension_id}; use the toolbar to verify Brave connectivity.")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        raise SystemExit(f"continuum install: {error}") from None
