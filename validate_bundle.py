#!/usr/bin/env python3
"""Check the complete local bundle, then validate its manifest with MCPB CLI."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import stat
import subprocess
import tempfile
import zipfile

from build_mcpb import (
    ARCHIVES, ARCHIVE_RELATION, SOURCE_URL, WRAPPER_STATUS,
    make_manifest, make_source_offer,
)


MAX_BUNDLE_BYTES = 96 * 1024 * 1024
MAX_BINARY_BYTES = 64 * 1024 * 1024
MAX_TOTAL_CONTENT_BYTES = 128 * 1024 * 1024
SMALL_LIMITS = {
    "manifest.json": 64 * 1024,
    "provenance.json": 64 * 1024,
    "SOURCE-OFFER.txt": 64 * 1024,
    "server/launcher.js": 64 * 1024,
    "engine/LICENSE": 256 * 1024,
}
BINARIES = {
    target: f"bin/{target}/" + ("vestige-mcp.exe" if target == "win32-x64" else "vestige-mcp")
    for target in ARCHIVES
}
EXPECTED_NAMES = set(SMALL_LIMITS) | set(BINARIES.values())
HEX64 = re.compile(r"[0-9a-f]{64}\Z")
COMMIT = re.compile(r"[0-9a-f]{40}\Z")
VERSION = re.compile(r"[0-9]+\.[0-9]+\.[0-9]+\Z")


class ValidationError(ValueError):
    pass


def require(condition, message):
    if not condition:
        raise ValidationError(message)


def file_sha256(path):
    hasher = hashlib.sha256()
    with path.open("rb") as source:
        while chunk := source.read(1024 * 1024):
            hasher.update(chunk)
    return hasher.hexdigest()


def read_entry(bundle, info, limit, retain):
    require(info.file_size <= limit, f"declared entry size exceeds limit: {info.filename}")
    hasher = hashlib.sha256()
    content = []
    count = 0
    with bundle.open(info) as source:
        while True:
            chunk = source.read(min(64 * 1024, limit + 1 - count))
            if not chunk:
                break
            count += len(chunk)
            require(count <= limit, f"actual entry size exceeds limit: {info.filename}")
            hasher.update(chunk)
            if retain:
                content.append(chunk)
    require(count == info.file_size, f"entry size mismatch: {info.filename}")
    return hasher.hexdigest(), b"".join(content) if retain else None


def validate_bundle(path, expected_sha256=None):
    path = Path(path)
    require(stat.S_ISREG(path.lstat().st_mode), "bundle must be a regular file")
    require(path.stat().st_size <= MAX_BUNDLE_BYTES, "bundle file exceeds size limit")
    if expected_sha256 is not None:
        require(HEX64.fullmatch(expected_sha256) is not None, "expected SHA-256 must be 64 lowercase hex characters")
        require(file_sha256(path) == expected_sha256, "trusted artifact SHA-256 mismatch")

    try:
        with zipfile.ZipFile(path) as bundle:
            infos = bundle.infolist()
            names = [info.filename for info in infos]
            require(len(names) == len(EXPECTED_NAMES) and len(set(names)) == len(names) and set(names) == EXPECTED_NAMES,
                    "bundle must contain exactly eight unique expected entries")
            actual_hashes = {}
            retained = {}
            total = 0
            for info in infos:
                require(info.create_system == 3 and not info.is_dir() and not info.flag_bits & 0x1,
                        f"unsafe bundle entry: {info.filename}")
                mode = info.external_attr >> 16
                required_mode = 0o755 if info.filename.startswith("bin/") or info.filename == "server/launcher.js" else 0o644
                require(stat.S_IFMT(mode) == stat.S_IFREG and stat.S_IMODE(mode) == required_mode,
                        f"unexpected bundle entry mode: {info.filename}")
                limit = SMALL_LIMITS.get(info.filename, MAX_BINARY_BYTES)
                total += info.file_size
                require(total <= MAX_TOTAL_CONTENT_BYTES, "bundle content exceeds total size limit")
                value_hash, content = read_entry(bundle, info, limit, info.filename in SMALL_LIMITS)
                actual_hashes[info.filename] = value_hash
                if content is not None:
                    retained[info.filename] = content

        manifest = json.loads(retained["manifest.json"])
        provenance = json.loads(retained["provenance.json"])
        require(isinstance(manifest, dict) and isinstance(provenance, dict), "manifest and provenance must be objects")
        require(set(provenance) == {"schema", "engine", "wrapper", "payload_sha256"}, "unexpected provenance shape")
        require(provenance["schema"] == "vestige-mcpb-provenance-v1", "unexpected provenance schema")
        engine = provenance["engine"]
        wrapper = provenance["wrapper"]
        require(isinstance(engine, dict) and isinstance(wrapper, dict), "invalid engine or wrapper provenance")
        require(set(engine) == {"name", "version", "source_commit", "source_tree", "source_archive", "license", "license_file", "license_sha256", "archive_to_commit_relation", "inputs"},
                "unexpected engine provenance shape")
        require(set(wrapper) == {"file", "sha256", "license_status"}, "unexpected wrapper provenance shape")
        version = engine["version"]
        commit = engine["source_commit"]
        require(isinstance(version, str) and VERSION.fullmatch(version) is not None, "invalid engine version")
        require(isinstance(commit, str) and COMMIT.fullmatch(commit) is not None, "invalid source commit")
        require(manifest == make_manifest(version), "manifest differs from the local fixed configuration")
        require(engine["name"] == "vestige-mcp" and engine["license"] == "AGPL-3.0-only" and engine["license_file"] == "engine/LICENSE",
                "unexpected engine identity or license")
        require(engine["source_tree"] == f"{SOURCE_URL}/tree/{commit}" and
                engine["source_archive"] == f"{SOURCE_URL}/archive/{commit}.tar.gz", "source URLs do not match immutable commit")
        require(engine["archive_to_commit_relation"] == ARCHIVE_RELATION, "source relation statement changed")
        require(engine["license_sha256"] == actual_hashes["engine/LICENSE"], "engine license hash mismatch")
        require(retained["engine/LICENSE"].startswith(b"                    GNU AFFERO GENERAL PUBLIC LICENSE"), "engine license header missing")
        require(wrapper == {"file": "server/launcher.js", "sha256": actual_hashes["server/launcher.js"], "license_status": WRAPPER_STATUS},
                "wrapper provenance mismatch")
        require(retained["SOURCE-OFFER.txt"] == make_source_offer(version, commit), "source offer mismatch")
        payload_hashes = provenance["payload_sha256"]
        require(isinstance(payload_hashes, dict) and set(payload_hashes) == EXPECTED_NAMES - {"provenance.json"},
                "payload hash coverage mismatch")
        require(payload_hashes == {name: actual_hashes[name] for name in EXPECTED_NAMES - {"provenance.json"}},
                "bundle payload hash mismatch")
        inputs = engine["inputs"]
        require(isinstance(inputs, dict) and set(inputs) == set(ARCHIVES), "engine archive provenance coverage mismatch")
        for target, (archive_name, member_name) in ARCHIVES.items():
            item = inputs[target]
            require(isinstance(item, dict) and set(item) == {"archive", "archive_sha256", "member", "binary_sha256"},
                    f"invalid archive provenance for {target}")
            require(item["archive"] == archive_name and item["member"] == member_name,
                    f"wrong archive identity for {target}")
            require(isinstance(item["archive_sha256"], str) and HEX64.fullmatch(item["archive_sha256"]) is not None,
                    f"invalid archive hash for {target}")
            require(item["binary_sha256"] == actual_hashes[BINARIES[target]], f"binary hash mismatch for {target}")
        return retained["manifest.json"]
    except (KeyError, TypeError, json.JSONDecodeError, UnicodeDecodeError, zipfile.BadZipFile, RuntimeError) as error:
        raise ValidationError(f"invalid bundle structure or contents: {error}") from error


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    parser.add_argument("--expected-sha256", help="trusted external whole-artifact SHA-256")
    args = parser.parse_args()
    cli = Path(__file__).parent / "node_modules" / ".bin" / "mcpb"
    try:
        manifest_bytes = validate_bundle(args.bundle, args.expected_sha256)
        with tempfile.TemporaryDirectory() as directory:
            manifest = Path(directory) / "manifest.json"
            manifest.write_bytes(manifest_bytes)
            subprocess.run([str(cli), "validate", str(manifest)], check=True)
    except (ValidationError, OSError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"validation failed: {error}\n")


if __name__ == "__main__":
    main()
