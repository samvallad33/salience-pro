import hashlib
import gzip
import io
import json
from pathlib import Path
import stat
import struct
import subprocess
import tarfile
import tempfile
from types import SimpleNamespace
import unittest
import zipfile

from build_mcpb import ARCHIVES, BuildError, MAX_MEMBER_BYTES, MAX_PAX_BYTES, build
from validate_bundle import ValidationError, read_entry, validate_bundle


def run_git(path, *args):
    subprocess.run(["git", "-C", str(path), *args], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def macho(cpu):
    return b"\xcf\xfa\xed\xfe" + struct.pack("<I", cpu) + b"\0" * 64


def pe(machine=0x8664):
    header = bytearray(128)
    header[:2] = b"MZ"
    header[0x3C:0x40] = struct.pack("<I", 0x40)
    header[0x40:0x44] = b"PE\0\0"
    header[0x44:0x46] = struct.pack("<H", machine)
    return bytes(header)


class BuildTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.source = self.root / "source"
        self.source.mkdir()
        run_git(self.source, "init", "-q")
        run_git(self.source, "config", "user.email", "test@example.invalid")
        run_git(self.source, "config", "user.name", "Test")
        run_git(self.source, "remote", "add", "origin", "https://github.com/samvallad33/vestige.git")
        crate = self.source / "crates" / "vestige-mcp"
        crate.mkdir(parents=True)
        (crate / "Cargo.toml").write_text('[package]\nname = "vestige-mcp"\nversion = "5.0.1"\nlicense = "AGPL-3.0-only"\n')
        (self.source / "LICENSE").write_text("                    GNU AFFERO GENERAL PUBLIC LICENSE\nfixture\n")
        run_git(self.source, "add", ".")
        run_git(self.source, "commit", "-qm", "fixture")
        self.commit = subprocess.check_output(["git", "-C", str(self.source), "rev-parse", "HEAD"], text=True).strip()
        self.assets = self.root / "assets"
        self.assets.mkdir()
        self.write_archives()

    def write_archive(self, target, members=None):
        filename, server = ARCHIVES[target]
        suffix = ".exe" if target == "win32-x64" else ""
        names = ["vestige-mcp", "vestige", "vestige-restore", "vestige-upgrade"]
        default_binary = pe() if target == "win32-x64" else macho(0x0100000C if target == "darwin-arm64" else 0x01000007)
        members = members if members is not None else [(name + suffix, default_binary if name == "vestige-mcp" else b"fixture", "file") for name in names]
        stream = io.BytesIO()
        if filename.endswith(".zip"):
            with zipfile.ZipFile(stream, "w") as archive:
                for name, data, kind in members:
                    item = zipfile.ZipInfo(name)
                    item.create_system = 3
                    item.external_attr = ((stat.S_IFLNK if kind == "symlink" else stat.S_IFREG) | 0o755) << 16
                    archive.writestr(item, data)
        else:
            with tarfile.open(fileobj=stream, mode="w:gz") as archive:
                for name, data, kind in members:
                    item = tarfile.TarInfo(name)
                    item.type = tarfile.SYMTYPE if kind == "symlink" else tarfile.DIRTYPE if kind == "directory" else tarfile.REGTYPE
                    item.linkname = "elsewhere" if kind == "symlink" else ""
                    item.size = len(data) if kind == "file" else 0
                    archive.addfile(item, io.BytesIO(data) if kind == "file" else None)
        contents = stream.getvalue()
        (self.assets / filename).write_bytes(contents)
        (self.assets / (filename + ".sha256")).write_text(f"{hashlib.sha256(contents).hexdigest()}  {filename}\n")

    def write_archives(self):
        for target in ARCHIVES:
            self.write_archive(target)

    def write_raw_tar(self, target, raw):
        filename, _ = ARCHIVES[target]
        contents = gzip.compress(raw)
        (self.assets / filename).write_bytes(contents)
        (self.assets / (filename + ".sha256")).write_text(f"{hashlib.sha256(contents).hexdigest()}  {filename}\n")

    def rewrite_bundle(self, source_path, updates=None, omit=()):
        output = self.root / "modified.mcpb"
        updates = updates or {}
        with zipfile.ZipFile(source_path) as source, zipfile.ZipFile(output, "w") as target:
            for info in source.infolist():
                if info.filename not in omit:
                    target.writestr(info, updates.get(info.filename, source.read(info)))
        return output

    def build(self, directory="stage"):
        return build(self.assets, self.source, self.commit, "5.0.1", self.root / directory)

    def test_deterministic_package_and_exact_contents(self):
        first, first_hash = self.build("first")
        second, second_hash = self.build("second")
        self.assertEqual(first_hash, second_hash)
        self.assertEqual(first.read_bytes(), second.read_bytes())
        with zipfile.ZipFile(first) as package:
            self.assertEqual(set(package.namelist()), {
                "manifest.json", "server/launcher.js", "engine/LICENSE", "SOURCE-OFFER.txt", "provenance.json",
                "bin/darwin-arm64/vestige-mcp", "bin/darwin-x64/vestige-mcp", "bin/win32-x64/vestige-mcp.exe",
            })
            self.assertEqual(package.read("engine/LICENSE"), (self.source / "LICENSE").read_bytes())
            self.assertIn(self.commit.encode(), package.read("SOURCE-OFFER.txt"))
            self.assertEqual((package.getinfo("bin/darwin-arm64/vestige-mcp").external_attr >> 16) & 0o777, 0o755)
        self.assertEqual((first.parent / (first.name + ".sha256")).read_text().split()[0], first_hash)

    def test_rejects_corrupt_checksum(self):
        filename, _ = ARCHIVES["darwin-arm64"]
        (self.assets / filename).write_bytes(b"corrupt")
        with self.assertRaisesRegex(BuildError, "checksum mismatch"):
            self.build()

    def test_rejects_mismatched_architecture(self):
        filename, _ = ARCHIVES["darwin-x64"]
        names = ["vestige-mcp", "vestige", "vestige-restore", "vestige-upgrade"]
        self.write_archive("darwin-x64", [(name, macho(0x0100000C) if name == "vestige-mcp" else b"fixture", "file") for name in names])
        with self.assertRaisesRegex(BuildError, "architecture mismatch"):
            self.build()

    def test_rejects_duplicate_member(self):
        names = ["vestige-mcp", "vestige-mcp", "vestige-restore", "vestige-upgrade"]
        self.write_archive("darwin-arm64", [(name, macho(0x0100000C), "file") for name in names])
        with self.assertRaisesRegex(BuildError, "four distinct"):
            self.build()

    def test_rejects_traversal_member(self):
        names = ["../vestige-mcp", "vestige", "vestige-restore", "vestige-upgrade"]
        self.write_archive("darwin-arm64", [(name, macho(0x0100000C), "file") for name in names])
        with self.assertRaisesRegex(BuildError, "root-level"):
            self.build()

    def test_rejects_tar_symlink(self):
        self.write_archive("darwin-arm64", [("vestige-mcp", b"", "symlink"), ("vestige", b"x", "file"), ("vestige-restore", b"x", "file"), ("vestige-upgrade", b"x", "file")])
        with self.assertRaisesRegex(BuildError, "nonregular"):
            self.build()

    def test_rejects_zip_symlink(self):
        self.write_archive("win32-x64", [("vestige-mcp.exe", b"target", "symlink"), ("vestige.exe", b"x", "file"), ("vestige-restore.exe", b"x", "file"), ("vestige-upgrade.exe", b"x", "file")])
        with self.assertRaisesRegex(BuildError, "nonregular"):
            self.build()

    def test_rejects_nonregular_tar_member(self):
        self.write_archive("darwin-arm64", [("vestige-mcp", b"", "directory"), ("vestige", b"x", "file"), ("vestige-restore", b"x", "file"), ("vestige-upgrade", b"x", "file")])
        with self.assertRaisesRegex(BuildError, "nonregular"):
            self.build()

    def test_rejects_oversize_archive_member(self):
        item = tarfile.TarInfo("vestige-mcp")
        item.size = MAX_MEMBER_BYTES + 1
        self.write_raw_tar("darwin-arm64", item.tobuf() + bytes(1024))
        with self.assertRaisesRegex(BuildError, "size limit"):
            self.build()

    def test_rejects_highly_compressible_oversize_pax_before_tarfile(self):
        item = tarfile.TarInfo("././@PaxHeader")
        item.type = tarfile.XHDTYPE
        item.size = MAX_PAX_BYTES + 1
        raw = item.tobuf() + b"A" * item.size + bytes((-item.size) % 512) + bytes(1024)
        self.write_raw_tar("darwin-arm64", raw)
        self.assertLess((self.assets / ARCHIVES["darwin-arm64"][0]).stat().st_size, 2048)
        with self.assertRaisesRegex(BuildError, "PAX metadata exceeds size limit"):
            self.build()

    def test_rejects_pax_size_override(self):
        body = b" size=999999999\n"
        length = len(body) + len(str(len(body) + 2))
        payload = str(length).encode() + body
        self.assertEqual(len(payload), length)
        item = tarfile.TarInfo("././@PaxHeader")
        item.type = tarfile.XHDTYPE
        item.size = len(payload)
        self.write_raw_tar("darwin-arm64", item.tobuf() + payload + bytes((-len(payload)) % 512) + bytes(1024))
        with self.assertRaisesRegex(BuildError, "unsupported PAX metadata"):
            self.build()

    def test_rejects_decompressed_tar_trailer_bomb(self):
        self.write_raw_tar("darwin-arm64", bytes(1024 + 1024 * 1024 + 1))
        with self.assertRaisesRegex(BuildError, "trailer exceeds size limit"):
            self.build()

    def test_allows_bounded_mtime_pax(self):
        filename, _ = ARCHIVES["darwin-arm64"]
        stream = io.BytesIO()
        with tarfile.open(fileobj=stream, mode="w:gz", format=tarfile.PAX_FORMAT) as archive:
            for name in ("vestige-mcp", "vestige", "vestige-restore", "vestige-upgrade"):
                data = macho(0x0100000C) if name == "vestige-mcp" else b"fixture"
                item = tarfile.TarInfo(name)
                item.size = len(data)
                item.pax_headers = {"mtime": "123456789.25"}
                archive.addfile(item, io.BytesIO(data))
        contents = stream.getvalue()
        (self.assets / filename).write_bytes(contents)
        (self.assets / (filename + ".sha256")).write_text(f"{hashlib.sha256(contents).hexdigest()}  {filename}\n")
        self.build()

    def test_rejects_output_collision(self):
        (self.root / "stage").mkdir()
        with self.assertRaisesRegex(BuildError, "fresh"):
            self.build()

    def test_rejects_source_commit_and_version_drift(self):
        with self.assertRaisesRegex(BuildError, "does not match supplied commit"):
            build(self.assets, self.source, "0" * 40, "5.0.1", self.root / "stage")
        with self.assertRaisesRegex(BuildError, "does not match the committed"):
            build(self.assets, self.source, self.commit, "5.0.2", self.root / "stage")

    def test_validator_accepts_complete_bundle_and_trusted_hash(self):
        bundle, sha256 = self.build()
        self.assertIn(b'"manifest_version"', validate_bundle(bundle, sha256))

    def test_validator_rejects_manifest_only_bundle(self):
        bundle, _ = self.build()
        with zipfile.ZipFile(bundle) as source, zipfile.ZipFile(self.root / "manifest-only.mcpb", "w") as target:
            info = source.getinfo("manifest.json")
            target.writestr(info, source.read(info))
        with self.assertRaisesRegex(ValidationError, "exactly eight"):
            validate_bundle(self.root / "manifest-only.mcpb")

    def test_validator_rejects_duplicate_manifest(self):
        bundle, _ = self.build()
        duplicate = self.rewrite_bundle(bundle)
        with zipfile.ZipFile(duplicate, "a") as target, zipfile.ZipFile(bundle) as source:
            with self.assertWarns(UserWarning):
                target.writestr(source.getinfo("manifest.json"), source.read("manifest.json"))
        with self.assertRaisesRegex(ValidationError, "eight unique"):
            validate_bundle(duplicate)

    def test_validator_rejects_compressed_oversize_manifest(self):
        bundle, _ = self.build()
        changed = self.rewrite_bundle(bundle, {"manifest.json": b"A" * (64 * 1024 + 1)})
        with self.assertRaisesRegex(ValidationError, "declared entry size exceeds limit"):
            validate_bundle(changed)

    def test_validator_bounds_actual_streamed_manifest_bytes(self):
        class OversizeReader:
            def open(self, _info):
                return io.BytesIO(b"A" * (64 * 1024 + 1))

        info = SimpleNamespace(filename="manifest.json", file_size=10)
        with self.assertRaisesRegex(ValidationError, "actual entry size exceeds limit"):
            read_entry(OversizeReader(), info, 64 * 1024, True)

    def test_validator_rejects_tampered_payload_and_provenance(self):
        bundle, _ = self.build()
        with zipfile.ZipFile(bundle) as source:
            binary = source.read("bin/darwin-arm64/vestige-mcp")
            provenance = json.loads(source.read("provenance.json"))
        changed = self.rewrite_bundle(bundle, {"bin/darwin-arm64/vestige-mcp": binary + b"tampered"})
        with self.assertRaisesRegex(ValidationError, "bundle payload hash mismatch"):
            validate_bundle(changed)
        provenance["engine"]["source_tree"] = "https://invalid.example/source"
        changed = self.rewrite_bundle(bundle, {"provenance.json": json.dumps(provenance).encode()})
        with self.assertRaisesRegex(ValidationError, "source URLs"):
            validate_bundle(changed)

    def test_validator_rejects_wrong_trusted_hash(self):
        bundle, _ = self.build()
        with self.assertRaisesRegex(ValidationError, "trusted artifact SHA-256 mismatch"):
            validate_bundle(bundle, "0" * 64)


if __name__ == "__main__":
    unittest.main()
