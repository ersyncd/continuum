#!/usr/bin/env python3
"""Build a precompiled Continuum archive on its target platform."""

import hashlib
from pathlib import Path
import platform
import subprocess
import tarfile
import tempfile
import tomllib
import zipfile

from install import BINARY_NAME, EXTENSION_FILES

ROOT = Path(__file__).resolve().parents[1]
TARGETS = {
    ("Linux", "x86_64"): ("linux", "x86_64-unknown-linux-gnu"),
    ("Darwin", "arm64"): ("macos", "aarch64-apple-darwin"),
    ("Darwin", "x86_64"): ("macos", "x86_64-apple-darwin"),
    ("Windows", "x86_64"): ("windows", "x86_64-pc-windows-msvc"),
}


def bundle_files(binary, windows):
    yield binary, f"bin/{BINARY_NAME}", 0o755
    if windows:
        yield ROOT / "scripts/install-bundle.ps1", "install.ps1", 0o644
    else:
        yield ROOT / "scripts/install-bundle.sh", "install.sh", 0o755
    yield ROOT / "scripts/install.py", "scripts/install.py", 0o644
    for name in EXTENSION_FILES:
        yield ROOT / "extension" / name, f"extension/{name}", 0o644
    for page in sorted((ROOT / "docs/site").iterdir()):
        if page.suffix in {".html", ".css", ".js", ".md", ".txt"}:
            yield page, f"docs/site/{page.name}", 0o644


def main(expected_system=None):
    system = platform.system()
    cpu = platform.machine().lower()
    cpu = "x86_64" if cpu == "amd64" else cpu
    if expected_system and system != expected_system:
        raise SystemExit(f"Run this packaging command on {expected_system}")
    if (system, cpu) not in TARGETS:
        raise SystemExit(f"No package target for {system} {cpu}")
    name, target = TARGETS[system, cpu]
    windows = system == "Windows"
    build = ROOT / "target"
    subprocess.run(
        ["cargo", "build", "--locked", "--release", "--target", target, "--target-dir", build],
        cwd=ROOT, check=True,
    )
    version = tomllib.loads((ROOT / "Cargo.toml").read_text())["package"]["version"]
    dist = build / "dist"
    dist.mkdir(exist_ok=True)
    bundle = f"continuum-{name}-{cpu}"
    archive_suffix = "zip" if windows else "tar.gz"
    output = dist / f"continuum-{version}-{name}-{cpu}.{archive_suffix}"
    with tempfile.TemporaryDirectory(dir=dist) as staging:
        staged = Path(staging) / output.name
        files = bundle_files(build / target / "release" / BINARY_NAME, windows)
        if windows:
            with zipfile.ZipFile(staged, "w", compression=zipfile.ZIP_DEFLATED) as archive:
                for source, destination, _ in files:
                    archive.write(source, f"{bundle}/{destination}")
        else:
            with tarfile.open(staged, "w:gz", dereference=True) as archive:
                for source, destination, mode in files:
                    info = archive.gettarinfo(source, arcname=f"{bundle}/{destination}")
                    info.uid = info.gid = 0
                    info.uname = info.gname = ""
                    info.mode = mode
                    with source.open("rb") as stream:
                        archive.addfile(info, stream)
        with staged.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        checksum = Path(staging) / f"{output.name}.sha256"
        checksum.write_text(f"{digest}  {output.name}\n")
        staged.replace(output)
        checksum.replace(dist / checksum.name)
    print(output)


if __name__ == "__main__":
    main()
