# Salience Pro: local transport spike and MCPB staging

The approved desktop plan is in `PLAN.md`. The first implementation checkpoint
is complete: an immutable seven-file dashboard package from Vestige v5.0.1,
a private fixture host, browser/desktop read adapters, and four least-privilege
Tauri read commands. This is not yet a launched desktop shell or live-store client.
See `docs/TRANSPORT-SPIKE.md` for results, limitations and the next gate.

To reproduce the local checkpoint (Node 26, Rust 1.99, Python 3.11+, Chrome):

```sh
npm ci --prefix app --ignore-scripts --no-audit --no-fund --cache .npm-cache
npm --prefix app run build:desktop
python3 scripts/verify_spike.py
```

To inspect the recorded fixture in the browser: `npm --prefix app run dev -- --mode browser`.
All test stores are synthetic; the transport spike does not discover or connect
to your Vestige or Operator directories. The public dashboard source is unchanged.

## Claude Desktop MCPB staging

This repository builds a local, unsigned MCP bundle containing the existing Vestige `vestige-mcp` engine for macOS Apple Silicon, macOS Intel, and Windows x64. The bundle uses a small independently written Node launcher to choose the bundled binary. It does not include the CLI, restore, or upgrade executables.

The engine is distributed under AGPL-3.0-only, with its exact license text in `engine/LICENSE` inside the bundle. `SOURCE-OFFER.txt` points to the engine's immutable source commit, and `provenance.json` records the supplied archive and each other included payload hash. The separate launcher has no license or exclusivity assertion at this staging step. The builder verifies archive checksums against the adjacent `.sha256` files; it cannot independently prove that those binaries were built from the source commit. The bundle is unsigned, and installation in Claude Desktop remains untested.

## Build and validate locally

The builder needs Python 3.11 or newer on the developer machine; the installed bundle does not use Python. Provide an asset directory containing the three named release archives and their `.sha256` files, a checkout at the exact source commit, the matching `vestige-mcp` version, and a new output directory. It rejects an existing output directory.

```sh
python3 build_mcpb.py \
  --assets /path/to/release/assets \
  --source /path/to/vestige/source-checkout \
  --source-commit FULL_40_CHARACTER_COMMIT_ID \
  --version 5.0.1 \
  --output-dir dist/stage
```

The output is `salience-pro-vestige-5.0.1.mcpb` plus an adjacent SHA-256 file. It is a deterministic ZIP with fixed entry names, order, timestamps, modes, and compression settings. The builder checks the source checkout HEAD, origin and committed version; each archive checksum, exact four regular root-level members, size bounds, and native architecture; and refuses an output collision. TAR input is scanned under decompression and header limits before `tarfile` parses it. Only bounded per-file PAX `mtime` metadata is accepted; fields that could alter a member's path or size are rejected.

Run the local checks with:

```sh
python3 -m unittest discover -s tests -p 'test_*.py'
npm ci --ignore-scripts --no-audit --no-fund --cache .npm-cache
node --test tests/launcher.test.js
npm run validate -- dist/stage/salience-pro-vestige-5.0.1.mcpb
```

The validation command checks the exact eight archive entries, file types and modes, declared and actual size bounds, manifest configuration, source offer, provenance fields, and hashes of every payload except `provenance.json`, then runs the pinned MCPB 2.1.2 manifest schema validator. For a trusted whole-bundle comparison, pass `--expected-sha256 HEX_DIGEST` after the bundle path, using a digest obtained independently of the bundle and its adjacent checksum file. Embedded provenance alone does not authenticate a bundle because someone who changes a payload can also rewrite the embedded hashes. The builder writes the ZIP itself so repeated builds from identical inputs have identical bytes. Rebuild bundles created by earlier staging code before validating them with this version. Nothing in this repository publishes, signs, updates, bills, or changes a client's configuration.

## First try after a separately verified install

In Claude Desktop, a simple prompt is: “Use Vestige to remember `The sample project uses blue folders` with the exact tag `sample-project-colors`. Then recall that exact tag and show me the memory ID and receipt.” The phrase is intentionally harmless test data. Vestige 4.0 recall resolves exact IDs or case-sensitive tags; free-text recall is unavailable. The installed server uses the user's normal Vestige environment and store unless they explicitly configure a different one. Do not use a real store for packaging smoke tests: launch the binary with `--data-dir` pointing to a fresh scratch directory instead.

This stage covers local packaging and process behavior. Claude Desktop install, filesystem permission behavior, signature/trust, automatic updates, and a final tagged-release rebuild need separate checks before distribution.
