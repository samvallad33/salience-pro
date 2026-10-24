# Native shell checkpoint — 2026-10-24

**State: BLOCKED for full acceptance and customer launch.** The local fixture preview is built and runnable. It is not a connected Salience Pro product. Nothing was pushed, published, signed, notarized, or deployed.

Candidate: `19b0e09404d798028ec411618afe44ebdbb1d7b9` on `feat/tauri-shell`. This report and its evidence are committed separately so the tested source identity stays explicit. Public source remains clean at `ef95ca71da60fa8e9ddb93d6c580ade84d58274a`; approved `PLAN.md` remains unchanged, SHA-256 `37254576e097e4effe5c9b51d8b5c821f6e6a333a39b7d02d0babdd5db885fb0`.

## Verified current facts

- Tauri 2.12.5 native Mac app opens with disconnected onboarding by default. Explicit `--fixture` enables recorded Maya data and a synthetic Operator stop. Normal Cmd-Q exits successfully.
- The original WebGPU Field and Observatory run in the native development webview. Chrome also runs the original stack through both browser HTTP and desktop JS adapter modes. The latter uses a JS invoke mock; it is not native IPC evidence.
- All **193 supplier files** remain byte-identical to the pinned public source and provenance manifest. No excluded public root layout, `app.html`, or font atlas entered the supplier package. Package digest: `c42c94a95a14e1c5b0e230fbdda30aa607da6c30d97628f1a42ab3380cf74911`.
- Exactly four custom read commands remain: `dashboard_overview`, `memory_get`, `memory_trace`, `receipt_get`. The local `main` window alone receives their capability. Actual Tauri dispatcher tests reject remote origins, other windows, permit creation/approval/extension, generic bridges and malformed requests.
- Memory Review displays `1.25445646 → 1.88168469`, shared identity `person:Maya`, and receipt `eff-0000000000000017`. Undo is disabled. This is the recorded fixture, not a fresh Backfill execution or proof of a restaurant ingredient or medical cause.
- The stop screen displays a clearly synthetic command, cwd, rule and receipt. It never infers pending permit authority from a STOP. No receipt text is executed.
- Pure discovery logic and bounded receipt-byte parsing are tested. Neither is wired to real owner stores or live Operator files.
- Local unsigned debug `.app` and DMG packaging succeeded. The packaged app uses Canvas2D because the original font atlas remains excluded. WebGPU development uses only the fixed, hash-checked atlas files from the protected checkout.

## Test results

Results below are from the preserved candidate-run logs. Independent review additionally reran the existing compiled Rust test binaries; it did not rebuild the candidate.

| Check | Result | Evidence |
|---|---|---|
| Rust core | 21 passed | `rust-tests.log` |
| Actual Tauri IPC dispatcher | 7 passed | `rust-tests.log` |
| Frontend browser mode | 612 passed | `browser-unit.log` |
| Frontend desktop mode | 612 passed, same suite | `desktop-unit.log` |
| Unit-suite composition | 593 inherited + 19 private | candidate test configuration |
| Existing Python MCPB | 22 passed | `python.log` |
| Existing Node launcher | 6 passed | `launcher.log` |
| Svelte / TypeScript | 0 errors, 0 warnings | `typecheck.log` |
| Rust formatting | passed | `fmt.log` (empty successful output) |
| Clippy, all targets/features, warnings denied | passed | `clippy.log` |
| Final full Chrome suite | **44 passed, 4 failed, 0 skipped, 0 flaky** | `chrome-final.json` |
| Targeted Importance repeat | 6 passed | `importance-rerun.json` |
| npm audit | 0 reported vulnerabilities | `npm-audit.json` |

Each Chrome adapter recorded Apple `metal-3`, 4 device creations and 534 queue submissions; shader errors, uncaptured errors and device losses were empty. These observations establish the exercised render paths, not universal driver compatibility. Native WebGPU screenshots and AX text are a separate, narrower proof lane.

### Four failures remain failures

The original inherited specs are unchanged. `organ-feed.spec.ts:110` requires real `/ws` non-heartbeat frames, including `Connected`; the fixture has no live WebSocket. `organ-activation.spec.ts:53` builds a query from memory content and requires nonempty free-text search results; the fixture accepts exact IDs/tags. Each assertion fails in each adapter mode. Adding pretend live events, returning arbitrary search results, skipping tests or rewriting the supplier would not meet their original claims.

The final run followed the importer fix that preserves unchanged supplier mtimes. Earlier runs and transient failures remain in this evidence directory; they were not erased. The final 44/48 result supersedes them for this candidate but does not make acceptance green.

Evidence-format exception: staged `git diff --check` reports trailing whitespace and blank EOF lines in raw tool-generated `.log` outputs. Those original bytes and their hashes are intentionally preserved. Authored Markdown and JSON are checked separately; no source formatting failure is hidden by this exception.

## Native screenshots

Paths are relative to the repository, under `evidence/native-shell/`:

- `first-run.png`: disconnected onboarding.
- `native-webgpu-field.png`: original Field in native development.
- `native-webgpu-observatory.png` and `native-observatory-ax.txt`: original Observatory with recorded Maya evidence.
- `memory-review.png` and `memory-review-ax.txt`: recaptured native Memory Review, exact receipt and disabled Undo.
- `permit-review.png`: synthetic read-only Operator review.
- `dashboard-packaged-2d.png`: packaged Canvas2D fallback.
- `chrome-captures/*-webgpu.png`, `*-fallback.png`, `*-gpu.json`: Chrome screenshots and GPU instrumentation in both adapters.

Evidence correction: the first image named `memory-review.png` actually showed Cinema fallback. It is preserved as `cinema-fallback-miscapture.png`; the replacement was captured only after AX confirmed the Memory Review heading, receipt and disabled Undo. The native tray screenshot is **not proven**: CUA SystemUIServer access timed out. No substitute image was created.

## Local artifacts

Built from `app/` with `./node_modules/.bin/tauri build --debug --features native --bundles app,dmg --no-sign --ci`.

| Artifact | SHA-256 |
|---|---|
| `target/debug/bundle/macos/Salience Pro Preview.app/Contents/MacOS/salience-pro` | `9e4ea412e702f6525582aabc7094f3d8405da10409a8b0263467e267fbda67af` |
| `target/debug/bundle/dmg/Salience Pro Preview_0.1.0_aarch64.dmg` | `aa50b6ee0fd4b75cd5a3272991601478dbf0fff556ea0bcb6d3ded82fe9cb538` |

The executable hash identifies the Mach-O file, not the whole app directory. `checks.json` separately inventories every bundle file. Neither artifact is a signed or approved customer release.

## Independent assessment

The `native_checkpoint_review` verifier independently checked source identity, all supplier bytes, ACL and command registration, pure parser/discovery scope, package atlas exclusion, saved test reports, and existing compiled Rust tests. Verdict: conditional go for a clearly labeled local fixture preview; veto for full acceptance and distribution. No permit-writing path was found in the reviewed implementation. This is a bounded code/evidence review, not a general security certification.

Remembered context used: `mem-00000000000a73b3` (continuation scope), `mem-00000000000a739b` (previous WebGPU checkpoint), `mem-00000000000a6c83` (recall discipline). Current repository, logs, hashes, screenshots and independent review establish this checkpoint; memory retrieval alone does not.

## Remaining gates and next action

1. **Next engineering gate:** agree the event/search contract for an authenticated, isolated owner-backed read transport, or explicitly accept fixture-only coverage. Preserve the frozen supplier and four read commands. The two inherited expectations cannot be claimed satisfied by the present fixture.
2. Wire and verify binary/store identity, owner attachment, leases, cancellation, reconnect and shutdown against isolated stores. The app currently never connects to a live owner.
3. Connect bounded read-only Operator files; test rotation, timestamps, current-day counts and pending-state reconciliation. Visually verify the tray. Keep approval in Operator's owner terminal.
4. Resolve font redistribution and artifact-specific dependency notices, then native Mac Intel/Windows/Linux acceptance, platform signing/notarization and update trust/rollback. The updater is inactive; inventories and npm audit do not clear distribution rights.
5. **Week 2 Memory Review:** after the read boundary is proven and the write scope is explicitly changed, implement a receipt-driven timeline and exact-receipt undo preview, with a new reversing entry, stale-state rejection, duplicate handling, dry run and restart recovery on fixture stores. Do not enable the disabled Undo button against the current read-only backend.
6. Actual Claude install/update/rollback, billing/login, hosted connector and sync remain separate unimplemented milestones. Production and live billing remain owner-only. No calendar deadline changes their authority boundary.

Rollback: return application source to the preceding local commit when needed; stop only Salience-owned processes and remove only its isolated test state. No real memory/store rollback is needed because no real store was opened by the preview. The protected public repository needs no rollback.
