#!/usr/bin/env python3
"""Build a deterministic local MCPB from explicit, checked Vestige release inputs."""

import argparse
import gzip
import hashlib
import io
import json
from pathlib import Path
import re
import stat
import struct
import subprocess
import tarfile
import tomllib
import zipfile
import zlib


SOURCE_URL = "https://github.com/samvallad33/vestige"
ARCHIVE_RELATION = "supplied release assets; not independently established by this builder"
WRAPPER_STATUS = "separate review pending; no license or exclusivity assertion"
ARCHIVES = {
    "darwin-arm64": ("vestige-mcp-aarch64-apple-darwin.tar.gz", "vestige-mcp"),
    "darwin-x64": ("vestige-mcp-x86_64-apple-darwin.tar.gz", "vestige-mcp"),
    "win32-x64": ("vestige-mcp-x86_64-pc-windows-msvc.zip", "vestige-mcp.exe"),
}
MAX_ARCHIVE_BYTES = 64 * 1024 * 1024
MAX_MEMBER_BYTES = 64 * 1024 * 1024
MAX_TOTAL_BYTES = 128 * 1024 * 1024
MAX_PAX_BYTES = 64 * 1024
MAX_PAX_TOTAL_BYTES = 4 * MAX_PAX_BYTES
MAX_TAR_HEADERS = 16
MAX_TAR_TRAILER_BYTES = 1024 * 1024
ZIP_TIME = (1980, 1, 1, 0, 0, 0)


class BuildError(ValueError):
    pass


def digest(data):
    return hashlib.sha256(data).hexdigest()


def git_output(source, *args):
    result = subprocess.run(
        ["git", "-C", str(source), *args],
        check=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    return result.stdout


def check_source(source, commit, version):
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise BuildError("source commit must be a full lowercase SHA-1 commit ID")
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version):
        raise BuildError("version must be a three-part numeric version")
    try:
        head = git_output(source, "rev-parse", "HEAD").decode().strip()
        origin = git_output(source, "remote", "get-url", "origin").decode().strip()
    except (OSError, subprocess.CalledProcessError) as error:
        raise BuildError("cannot read source checkout HEAD and origin") from error
    if head != commit:
        raise BuildError(f"source HEAD {head} does not match supplied commit {commit}")
    if origin not in (SOURCE_URL, SOURCE_URL + ".git", "git@github.com:samvallad33/vestige.git"):
        raise BuildError("source checkout origin is not the expected Vestige repository")
    try:
        cargo = git_output(source, "show", f"{commit}:crates/vestige-mcp/Cargo.toml")
        license_bytes = git_output(source, "show", f"{commit}:LICENSE")
    except (OSError, subprocess.CalledProcessError) as error:
        raise BuildError("cannot read committed license/version") from error
    package = tomllib.loads(cargo.decode("utf-8"))["package"]
    if package["version"] != version:
        raise BuildError("supplied version does not match the committed vestige-mcp version")
    if package.get("license") != "AGPL-3.0-only":
        raise BuildError("committed vestige-mcp license is not AGPL-3.0-only")
    if not license_bytes.startswith(b"                    GNU AFFERO GENERAL PUBLIC LICENSE"):
        raise BuildError("committed engine license does not begin with the AGPL header")
    return license_bytes


def checked_archive(assets, filename):
    archive_path = assets / filename
    checksum_path = assets / (filename + ".sha256")
    for item in (archive_path, checksum_path):
        try:
            mode = item.lstat().st_mode
        except FileNotFoundError as error:
            raise BuildError(f"missing input: {item}") from error
        if not stat.S_ISREG(mode):
            raise BuildError(f"input must be a regular file: {item}")
    if archive_path.stat().st_size > MAX_ARCHIVE_BYTES:
        raise BuildError(f"archive is too large: {filename}")
    checksum = checksum_path.read_text(encoding="ascii").strip()
    match = re.fullmatch(r"([0-9a-fA-F]{64})\s+\*?([^\s]+)", checksum)
    if not match or match.group(2) != filename:
        raise BuildError(f"invalid checksum file: {checksum_path}")
    archive = archive_path.read_bytes()
    archive_hash = digest(archive)
    if archive_hash != match.group(1).lower():
        raise BuildError(f"archive checksum mismatch: {filename}")
    return archive, archive_hash


def required_members(server_name):
    suffix = ".exe" if server_name.endswith(".exe") else ""
    return {name + suffix for name in ("vestige-mcp", "vestige", "vestige-restore", "vestige-upgrade")}


def validate_names(names, expected):
    if len(names) != 4 or len(set(names)) != 4 or set(names) != expected:
        raise BuildError("archive must contain exactly four distinct root-level Vestige binaries")


def read_limited(reader, expected_size):
    if expected_size > MAX_MEMBER_BYTES:
        raise BuildError("archive member exceeds size limit")
    chunks = []
    total = 0
    while True:
        chunk = reader.read(min(1024 * 1024, MAX_MEMBER_BYTES + 1 - total))
        if not chunk:
            break
        total += len(chunk)
        if total > MAX_MEMBER_BYTES:
            raise BuildError("archive member exceeds size limit")
        chunks.append(chunk)
    if total != expected_size:
        raise BuildError("archive member size mismatch")
    return b"".join(chunks)


def preflight_tar(archive):
    """Bound the gzip stream and header/PAX payloads before tarfile sees them."""
    raw_limit = MAX_TOTAL_BYTES + MAX_PAX_TOTAL_BYTES + MAX_TAR_HEADERS * 512 + MAX_TAR_TRAILER_BYTES
    raw_count = 0
    member_count = 0
    member_bytes = 0
    header_count = 0
    pax_total = 0

    def consume(stream, size, capture=False):
        nonlocal raw_count
        if raw_count + size > raw_limit:
            raise BuildError("decompressed tar exceeds size limit")
        chunks = []
        remaining = size
        while remaining:
            chunk = stream.read(min(remaining, 64 * 1024))
            if not chunk:
                raise BuildError("truncated tar archive")
            raw_count += len(chunk)
            remaining -= len(chunk)
            if capture:
                chunks.append(chunk)
        return b"".join(chunks) if capture else None

    def octal(field):
        value = field.strip(b" \0")
        if not value or not re.fullmatch(rb"[0-7]+", value):
            raise BuildError("unsupported tar numeric field")
        return int(value, 8)

    with gzip.GzipFile(fileobj=io.BytesIO(archive)) as stream:
        while True:
            header = consume(stream, 512, capture=True)
            if header == bytes(512):
                if consume(stream, 512, capture=True) != bytes(512):
                    raise BuildError("tar archive lacks a complete end marker")
                trailer = 0
                while True:
                    chunk = stream.read(64 * 1024)
                    if not chunk:
                        break
                    trailer += len(chunk)
                    if trailer > MAX_TAR_TRAILER_BYTES or raw_count + trailer > raw_limit:
                        raise BuildError("decompressed tar trailer exceeds size limit")
                    if any(chunk):
                        raise BuildError("tar archive has nonzero trailing data")
                if member_count != 4:
                    raise BuildError("tar archive must contain four regular binaries")
                return
            header_count += 1
            if header_count > MAX_TAR_HEADERS:
                raise BuildError("tar archive has too many headers")
            checksum = octal(header[148:156])
            unsigned = sum(header[:148]) + 8 * 32 + sum(header[156:])
            if checksum != unsigned:
                raise BuildError("invalid tar header checksum")
            size = octal(header[124:136])
            kind = header[156:157]
            if kind == b"x":
                pax_total += size
                if size > MAX_PAX_BYTES or pax_total > MAX_PAX_TOTAL_BYTES:
                    raise BuildError("PAX metadata exceeds size limit")
                payload = consume(stream, size, capture=True)
                if not re.fullmatch(rb"([0-9]+) mtime=-?[0-9]+(?:\.[0-9]+)?\n", payload):
                    raise BuildError("unsupported PAX metadata")
                declared_length = int(payload.split(b" ", 1)[0])
                if declared_length != len(payload):
                    raise BuildError("invalid PAX metadata length")
            elif kind in (b"0", b"\0"):
                member_count += 1
                member_bytes += size
                if member_count > 4 or size > MAX_MEMBER_BYTES or member_bytes > MAX_TOTAL_BYTES:
                    raise BuildError("tar archive member exceeds size limit or count")
                consume(stream, size)
            else:
                raise BuildError("tar archive contains unsupported metadata or nonregular member")
            padding = (-size) % 512
            if padding:
                consume(stream, padding)


def server_from_tar(archive, server_name):
    try:
        preflight_tar(archive)
        with tarfile.open(fileobj=io.BytesIO(archive), mode="r:gz") as source:
            members = source.getmembers()
            validate_names([member.name for member in members], required_members(server_name))
            if any(not member.isfile() or member.issym() or member.islnk() for member in members):
                raise BuildError("tar archive contains a nonregular member")
            if any(member.size > MAX_MEMBER_BYTES for member in members):
                raise BuildError("tar archive member exceeds size limit")
            if sum(member.size for member in members) > MAX_TOTAL_BYTES:
                raise BuildError("tar archive exceeds total size limit")
            member = next(member for member in members if member.name == server_name)
            with source.extractfile(member) as reader:
                return read_limited(reader, member.size)
    except (tarfile.TarError, EOFError, OSError, zlib.error) as error:
        raise BuildError("invalid tar archive") from error


def server_from_zip(archive, server_name):
    try:
        with zipfile.ZipFile(io.BytesIO(archive)) as source:
            members = source.infolist()
            validate_names([member.filename for member in members], required_members(server_name))
            for member in members:
                unix_type = (member.external_attr >> 16) & 0o170000
                if member.is_dir() or (member.create_system == 3 and unix_type != stat.S_IFREG):
                    raise BuildError("zip archive contains a nonregular member")
                if member.flag_bits & 0x1:
                    raise BuildError("encrypted zip member is unsupported")
                if member.file_size > MAX_MEMBER_BYTES:
                    raise BuildError("zip archive member exceeds size limit")
            if sum(member.file_size for member in members) > MAX_TOTAL_BYTES:
                raise BuildError("zip archive exceeds total size limit")
            with source.open(server_name) as reader:
                return read_limited(reader, source.getinfo(server_name).file_size)
    except (zipfile.BadZipFile, EOFError, OSError, RuntimeError) as error:
        raise BuildError("invalid zip archive") from error


def check_architecture(binary, target):
    if target.startswith("darwin-"):
        if len(binary) < 8:
            raise BuildError(f"short Mach-O server binary for {target}")
        magic = binary[:4]
        endian = {b"\xcf\xfa\xed\xfe": "<", b"\xfe\xed\xfa\xcf": ">"}.get(magic)
        if not endian:
            raise BuildError(f"not a 64-bit Mach-O server binary for {target}")
        cpu_type = struct.unpack(endian + "I", binary[4:8])[0]
        expected = 0x0100000C if target == "darwin-arm64" else 0x01000007
        if cpu_type != expected:
            raise BuildError(f"Mach-O architecture mismatch for {target}")
    else:
        if len(binary) < 0x40 or binary[:2] != b"MZ":
            raise BuildError("not a Windows PE server binary")
        pe_offset = struct.unpack("<I", binary[0x3C:0x40])[0]
        if pe_offset + 6 > len(binary) or binary[pe_offset:pe_offset + 4] != b"PE\0\0":
            raise BuildError("invalid Windows PE server binary")
        if struct.unpack("<H", binary[pe_offset + 4:pe_offset + 6])[0] != 0x8664:
            raise BuildError("Windows PE architecture mismatch")


def json_bytes(value):
    return (json.dumps(value, indent=2, sort_keys=True, ensure_ascii=False) + "\n").encode("utf-8")


def make_manifest(version):
    return {
        "manifest_version": "0.3",
        "name": "salience-pro-vestige-local",
        "display_name": "Vestige Memory for Claude Desktop",
        "version": version,
        "description": "Local Vestige memory server for Claude Desktop.",
        "author": {"name": "Vestige"},
        "server": {
            "type": "node",
            "entry_point": "server/launcher.js",
            "mcp_config": {
                "command": "node",
                "args": ["${__dirname}/server/launcher.js"],
            },
        },
        "compatibility": {"platforms": ["darwin", "win32"], "runtimes": {"node": ">=18.0.0"}},
    }


def make_source_offer(version, commit):
    source_tree = f"{SOURCE_URL}/tree/{commit}"
    source_archive = f"{SOURCE_URL}/archive/{commit}.tar.gz"
    return (
        f"Vestige MCP engine {version} is included as unmodified release binaries under the "
        f"GNU Affero General Public License. The exact license text is engine/LICENSE.\n\n"
        f"Engine source at commit {commit}:\n{source_tree}\n\n"
        f"Source archive for that immutable commit:\n{source_archive}\n\n"
        "provenance.json records the archive and bundled binary SHA-256 hashes. "
        "The source-to-release-binary build relation is not independently established here.\n\n"
        "The separately written launcher has no license or exclusivity claim in this staging bundle.\n"
    ).encode("utf-8")


def add_entry(bundle, name, data, executable=False):
    info = zipfile.ZipInfo(name, ZIP_TIME)
    info.create_system = 3
    info.compress_type = zipfile.ZIP_DEFLATED
    info.external_attr = ((stat.S_IFREG | (0o755 if executable else 0o644)) << 16)
    bundle.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)


def build(assets, source, commit, version, output_dir, launcher=None):
    assets = Path(assets).resolve()
    source = Path(source).resolve()
    output_dir = Path(output_dir)
    if output_dir.exists() or output_dir.is_symlink():
        raise BuildError("output directory must be fresh")
    if not output_dir.parent.is_dir():
        raise BuildError("output directory parent must already exist")
    license_bytes = check_source(source, commit, version)
    launcher = Path(launcher or Path(__file__).parent / "server" / "launcher.js")
    if not stat.S_ISREG(launcher.lstat().st_mode):
        raise BuildError("launcher must be a regular file")
    launcher_bytes = launcher.read_bytes()
    binaries = {}
    provenance_inputs = {}
    for target, (filename, member_name) in ARCHIVES.items():
        archive, archive_hash = checked_archive(assets, filename)
        binary = server_from_zip(archive, member_name) if filename.endswith(".zip") else server_from_tar(archive, member_name)
        check_architecture(binary, target)
        binaries[target] = binary
        provenance_inputs[target] = {
            "archive": filename,
            "archive_sha256": archive_hash,
            "member": member_name,
            "binary_sha256": digest(binary),
        }
    manifest = make_manifest(version)
    source_tree = f"{SOURCE_URL}/tree/{commit}"
    source_archive = f"{SOURCE_URL}/archive/{commit}.tar.gz"
    offer = make_source_offer(version, commit)
    entries = {
        "manifest.json": json_bytes(manifest),
        "server/launcher.js": launcher_bytes,
        "engine/LICENSE": license_bytes,
        "SOURCE-OFFER.txt": offer,
    }
    for target, binary in binaries.items():
        name = "vestige-mcp.exe" if target == "win32-x64" else "vestige-mcp"
        entries[f"bin/{target}/{name}"] = binary
    provenance = {
        "schema": "vestige-mcpb-provenance-v1",
        "engine": {
            "name": "vestige-mcp",
            "version": version,
            "source_commit": commit,
            "source_tree": source_tree,
            "source_archive": source_archive,
            "license": "AGPL-3.0-only",
            "license_file": "engine/LICENSE",
            "license_sha256": digest(license_bytes),
            "archive_to_commit_relation": ARCHIVE_RELATION,
            "inputs": provenance_inputs,
        },
        "wrapper": {
            "file": "server/launcher.js",
            "sha256": digest(launcher_bytes),
            "license_status": WRAPPER_STATUS,
        },
        "payload_sha256": {name: digest(data) for name, data in entries.items()},
    }
    entries["provenance.json"] = json_bytes(provenance)
    output_dir.mkdir()
    package_path = output_dir / f"salience-pro-vestige-{version}.mcpb"
    with zipfile.ZipFile(package_path, "w") as bundle:
        for name in sorted(entries):
            add_entry(bundle, name, entries[name], executable=name.startswith("bin/") or name == "server/launcher.js")
    checksum = digest(package_path.read_bytes())
    (output_dir / (package_path.name + ".sha256")).write_text(
        f"{checksum}  {package_path.name}\n", encoding="ascii"
    )
    return package_path, checksum


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--assets", required=True, type=Path)
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--source-commit", required=True)
    parser.add_argument("--version", required=True)
    parser.add_argument("--output-dir", required=True, type=Path)
    arguments = parser.parse_args()
    try:
        package, checksum = build(
            arguments.assets, arguments.source, arguments.source_commit,
            arguments.version, arguments.output_dir,
        )
    except (BuildError, OSError, UnicodeError) as error:
        parser.exit(1, f"build failed: {error}\n")
    print(f"{package}\nsha256 {checksum}")


if __name__ == "__main__":
    main()
