# Salience Pro: shared dashboard and desktop app plan

Status: **PROPOSED — STOP FOR SAM'S REVIEW. No app implementation is authorized by this document.**

Prepared 2026-10-23 PDT. Public source pin: `ef95ca71da60fa8e9ddb93d6c580ade84d58274a` (Vestige v5.0.1). Private baseline: `174f3b1957a9a13fbd32a2da63c4d21d27b2cf85`, branch `feat/tauri-shell`.

## 1. Recommendation and scope

Build Salience Pro on stable Tauri 2.12, consuming a **versioned, provenance-filtered dashboard source package**. Keep reusable dashboard components immutable inside that package. Put the desktop transport, host layout, Memory Review, onboarding, tray, and future entitlement integration in the private application. The public dashboard and Backfill remain free and AGPL, unchanged by this work.

Salience Pro is one plan: **$20/month, seven-day card-upfront trial**, including future Continuity sync. The paid experience makes existing local memory visible and convenient, with maintained integrations and a direct line to Sam. It does not charge users to retain the free memory engine, Backfill, receipts, or guard.

This session writes only this plan. No app source, dependency installation, builds, tests against user stores, commits, pushes, tags, releases, provider configuration, or publishing. The next implementation session starts only after Sam reviews this file. The requested executor is GPT-6.1 Sol on high; security and licensing decisions need independent review.

The private repository was created under Sam's earlier instruction before the planning-only attachment arrived: [samvallad33/salience-pro](https://github.com/samvallad33/salience-pro). GitHub metadata was checked as private, and the existing baseline was successfully pushed to private `main`. The attachment's “no remote yet” statement is therefore stale. Do not create it again, change its visibility, or push during this planning pass.

**Evidence vocabulary:** “verified source” means inspected code or primary documentation in this task; “recorded proof” means an existing report inspected here; “remembered context” means a prior decision; “proposed” means a design awaiting review; “pending” means an acceptance check not yet run. Source inspection and old test reports do not prove a new desktop app works.

## 2. Existing contracts we must preserve

### Dashboard and transport

Verified source at the public pin:

- `apps/dashboard/package.json:1-32`: Svelte 5, SvelteKit 2, Vite 8, `vite build`, `svelte-check`, and Vitest. Playwright E2E is separate from the Node Vitest suite.
- `apps/dashboard/svelte.config.js:1-34`: static adapter, output `build/`, SPA fallback, default base `/dashboard`.
- `apps/dashboard/src/lib/stores/api.ts:30-63`: relative `/api` requests. `stores/websocket.ts:6-95`: same-host `/ws`, reconnect and gap handling. The live transport is WebSocket, not SSE.
- `crates/vestige-mcp/src/dashboard/static_files.rs:1-55`: the Rust binary embeds the built frontend.
- `crates/vestige-mcp/src/dashboard/mod.rs:37-239,259-399,679-724`: loopback binding, exact Host/Origin checks, write authorization, CSP and framing denial.
- The inspected frontend has no remote CDN or telemetry dependency. Some server actions can still use the network: the causal screen's GitHub gather is one example. Frontend-only network inspection is insufficient.

An unchanged compiled dashboard cannot simply be loaded under Tauri's application origin: relative HTTP and location-derived WebSocket URLs would point at the wrong host, and the existing security checks would not match. Loading the full dashboard in a separate unprivileged loopback webview would retain its existing server mutation authority even without Tauri capabilities. This plan instead uses an explicit desktop adapter and limits the first shell to reviewed read operations.

### Binary, store, and process ownership

- `packages/vestige-init/bin/init.js:207-242` resolves `VESTIGE_MCP_PATH`, PATH and known installed locations, including global npm installs. Its dashboard route (`:763-778`) needs the sibling `vestige` CLI. The current MCPB carries `vestige-mcp`, not that CLI.
- `crates/vestige-core/src/data_dir.rs:1-50` and CLI `:2338-2353` establish precedence: explicit `--data-dir`, then `VESTIGE_DATA_DIR`, then the platform default.
- Defaults: macOS `~/Library/Application Support/com.vestige.core`; Linux `$XDG_DATA_HOME/vestige` or `~/.local/share/vestige`, with existing legacy-path selection; Windows `%APPDATA%/vestige/core/data`.
- `crates/vestige-mcp/src/main.rs:470-520`: `.serve.lock` elects one owner; other processes attach. Salience must use that owner path, never open a second Strata writer or implement its own lock takeover.
- CLI `:6010-6115`: `vestige dashboard --no-open` requests a dashboard lease and prints a human-readable loopback URL. There is no verified JSON lease contract at this pin.

The desktop host may supervise the existing CLI lease and use its strictly validated loopback read endpoints. Backfill-specific operations can use the existing MCP client/attach route through the pinned binary. Both transports live behind one runtime-neutral Rust service. Verify compatibility in the first spike; do not invent a new owner protocol or copy the engine into the app.

### Existing MCPB tooling and proof

Private baseline contains `build_mcpb.py`, `validate_bundle.py`, `server/launcher.js`, and their tests. Preserve bounded TAR/PAX parsing, exact unique ZIP entries, manifest and payload validation, fixed platform/architecture selection, source offer, checksums and provenance. Embedded hashes establish consistency; an independently obtained trusted digest establishes the intended artifact identity.

Recorded prior runs: **22 Python tests and 6 launcher tests passed**. Native fixture smoke covered raising, control isolation, recall, dry run, exact undo and idempotency. Actual Claude Desktop installation, trust prompts, extension update/rollback, native Windows, and Intel acceptance remain pending. Do not call the MCPB customer-ready on the basis of a launcher smoke test.

The attachment reports the release baseline as 996 workspace, 134 store, 593 dashboard, 90 installer, 46/46 GuardFall, 20 RSB and 6 native MCP RSB tests. These counts may overlap; do not sum them. No such suite was rerun in this planning pass, and no standalone dashboard per-test log was independently located. A future implementation must record its own commands, counts and exact source identities.

## 3. Free versus Pro, screen by screen

| Surface | Free browser at localhost | Salience Pro desktop | First delivery |
|---|---|---|---|
| Overview, memories, graph, trace, stats | Existing functionality stays available | Reuse eligible components and read views | Week 1 |
| Stops, decisions, receipts | Existing free views and engine receipts | Tray summary and dedicated read-only permit review | Week 1 |
| Basic Backfill events | Free engine, MCP/CLI and existing browser access | Same underlying records | Week 1 read adapter |
| Memory Review | Existing free Backfill rights remain | Curated changes timeline, old/new importance, trigger, reason, receipt and undo workflow | Fixture in Week 1; real workflow Week 2 |
| First run and integration management | `npx @vestige/init` and free manual configuration | Guided desktop experience and maintained Claude MCPB installation | Week 1 status; acceptance Week 2 |
| Existing advanced dashboard actions | Unchanged | Enable only after each action has a typed, reviewed transport and explicit interaction | Follow-up slices |
| Living memory visualization | Existing browser visuals remain free | Future receipt-driven WebGPU presentation | Interface only now |
| Updates | Existing free install/update methods | Signed desktop updates and tested integration maintenance | Disabled shell; signing preparation Week 3 |
| Account | No subscription required | Login, trial and entitlement status | Week 3, Test only |
| ChatGPT connector and sync | Public repo capabilities remain free | Hosted remote connector and managed Continuity sync in the same plan | Later gates |

The current dashboard contains mutation controls for suppression, dream, duplicate application, weave, trace edits, promotion, review disposition, ingest, intentions and project writes. Its causal gather can contact GitHub. Week 1's desktop composition must omit or visibly disable these unimplemented actions with a plain explanation. Transport rejection remains authoritative even if a control is accidentally rendered. This is staged desktop parity, not removal from the free product. Do not advertise complete desktop parity until all intended screens pass.

## 4. Sharing strategy: a versioned source package

Proposed supplier name/version: `@salience-pro/vestige-dashboard@5.0.1-salience.0`, pinned to the exact public commit. Initially this is a local workspace package or content-addressed local tarball, not an npm publication. Its public source remains the single authoring source for shared components.

Import only eligible source, useful tests and configuration through a repeatable allowlist. Keep imported bytes immutable. Record per-file hashes, upstream path and commit, exclusions, attribution, grant references, dependency licenses and assets in `provenance.json`. Separately record a package digest and contract version. Independently implement the private host document and root layout. Compose Pro routes and desktop stores outside the supplier package.

Build aliases or explicit exports provide the desktop implementations of the dashboard API and WebSocket store interfaces. The public browser implementation continues using its current HTTP/WebSocket modules. Route composition must keep SvelteKit concerns in the host and avoid importing a second application's generated route tree blindly.

**First implementation gate:** prove one overview component, a memory detail and receipt view can consume typed desktop data without modifying imported component internals. Compare the component tests under browser and desktop adapters. If hardcoded imports prevent this, stop the integration slice and propose the smallest explicit transport seam for review. Do not silently build a private frontend fork or edit the public checkout.

Why this beats a subtree here: a subtree brings generated bundles, uncovered contributions and a second editable source tree unless carefully filtered. The versioned package makes allowed inputs and update units explicit. A raw binary/dashboard bundle offers maximal byte sharing but cannot meet the selected provenance and read-authority boundary as-is.

Updates are deliberate supplier upgrades: pin a new public commit, rerun attribution/grants/dependency/asset checks, regenerate the immutable package, review the transport contract diff, run browser and desktop suites, then update one version. Product fixes to shared components eventually belong upstream under a separately authorized public task. No public change is authorized now.

## 5. Provenance and licensing gate

The completed audit inventoried **590 tracked dashboard files**: 313 generated `build/**`, 232 source/tests, 35 E2E, four static assets and six other files. All **277 non-build files** were covered by text blame or binary introduction history.

| Finding at `ef95ca71` | Plan treatment |
|---|---|
| Four surviving direct outside-author lines, Alphaleonis commit `b05168ba9d45b7aa1e4ce579d5f4799e6ee54c5a`: `src/app.html:11-13` and `src/routes/+layout.svelte:193` | Exclude both host files from the package and independently implement the required private host behavior. Alternatively obtain an express grant covering the exact material. |
| Peter Lauzon co-author commits `f7530af3db24d7c0415ba170d387b2269e123fa2` and `b380e36f1fa04e9cbb142757df2510022e4da9ce` | Zero surviving non-build lines at this pin. Record the reviewed trailers; no current source exclusion solely for these commits. |
| `static/msdf/jetbrains-mono.json` and `.png`, introduced at `389ddfa294b6c99171ee98266b92e02a9fa20d59` | Exclude. Exact font artifact/hash, generator version/command and OFL notice are missing. Regenerate a new atlas from a verified pinned font only in a later visual slice. |
| Generated/precompressed `build/**` | Exclude entirely; rebuild from eligible source and cleared dependencies. |
| Sam-authored favicon with AI-assistance trailer | Record provenance; prefer a new private icon if ownership inputs remain unclear. |
| Runtime packages `mediabunny@1.55.5`, `three@0.172.0` plus transitives and tooling | Exact resolutions exist, but complete artifact license/notice evidence is not in the tracked tree. Produce the frozen dependency inventory before incorporating them. Do not infer all licenses from package names. |

The licensing branch `76abef199d0b58ea21bedeaf7b2664618fa2c78b` contains a **draft CLA**, not an executed grant. `CLA.md:3-5,20-22,76-78` and `docs/LICENSING-PROVENANCE.md` explicitly preserve that distinction. No tracked executed CLA inventory was found. Private agreements were not inspected.

Sam authorizes reuse of his own work. Git blame is evidence of attribution, not conclusive ownership or blanket relicensing authority. Earlier grants under AGPL remain intact. Third-party dependencies retain their own licenses and notices; a contributor CLA is not a replacement for dependency compliance. Keep the separately distributed free engine's license, source reference and offer intact. A private repository alone does not make all included code proprietary.

**Before source import/build:** approve the allowlist and independent host work; resolve any required dependency artifact licenses and notices; omit unresolved fonts. **Before distribution:** review the full supplier manifest, source offers, direct/transitive notices and any separate commercial grants. Unresolved material stays excluded. Confidence is high for the pinned attribution audit, medium for ultimate proprietary eligibility until these checks finish.

## 6. Proposed Rust and file layout

Use Rust edition 2024 with a toolchain satisfying Tauri 2.12's Rust 1.90 minimum. Verified package pins are Rust `tauri = 2.12.5`, JS API `@tauri-apps/api = 2.12.4`, and CLI `@tauri-apps/cli = 2.12.4`. Tauri requires compatible minor versions, not identical patch numbers. Pin all other actual dependencies during implementation after supplier review.

```text
salience-pro/
  PLAN.md
  build_mcpb.py, validate_bundle.py, server/, tests/   # preserve baseline
  packages/vestige-dashboard/                        # immutable eligible source
    package.json, provenance.json, src/, tests/
  app/
    package.json, src/, static/, tests/
    src/lib/desktop/runtime.ts                       # only TS Tauri imports
    src/lib/desktop/dashboard-adapter.ts
    src/lib/rendering/                               # interface/fallback selection
    src/routes/                                      # private host and Pro routes
    src-tauri/
      Cargo.toml, build.rs, tauri.conf.json
      permissions/, capabilities/
      src/main.rs, lib.rs, commands.rs, dto.rs
      src/runtime/                                   # Tauri setup/navigation/tray
  crates/salience-core/                               # no Tauri or Strata writer
    src/discovery.rs, vestige_client.rs, operator_reader.rs
    src/review.rs, errors.rs
  fixtures/maya-dinner/                               # synthetic source manifest
  fixtures/operator/                                 # synthetic receipts only
  docs/IPC.md, PROVENANCE.md, PACKAGING.md
  docs/TAURI-3-MIGRATION.md
  evidence/<milestone>/                              # redacted run reports
```

`salience-core` handles validated IDs, bounded parsing, discovery and review semantics; the Tauri crate maps commands, windows and events onto it. Do not link or duplicate Strata storage code. Future license service/API code is a separate crate or service after Week 3 design review.

Proposed single Salience application-data root: macOS `~/Library/Application Support/com.salience.pro`, Windows `%LOCALAPPDATA%/SaliencePro`, Linux `$XDG_DATA_HOME/salience-pro` or `~/.local/share/salience-pro`. Map supported Tauri `app.appDirectoriesOverride` entries, webview state, logs, cache and settings beneath that root, validating the 2.12 schema during scaffolding. Keep logs bounded and content-minimized. Future credentials belong in the OS credential store, an explicit security exception to ordinary app files.

The existing Vestige data directory stays where the CLI resolves it. Never move it into Salience's root or create an empty replacement because discovery failed. First run distinguishes missing binary, missing sibling CLI, missing store, incompatible version, unreachable owner and multiple possible installs. Show the selected path/version and a copyable `npx @vestige/init` instruction where installation is missing. Do not run installers automatically or download a server in Week 1.

For all implementation tests, resolve only a supplied fixture root. A harness must reject the actual home store or `.operator` directory before spawning anything. Existing owner's normal read bookkeeping is not a promise of byte-for-byte read-only storage; fixture baselines must distinguish pure previews from engine-owned bookkeeping.

## 7. Proposed IPC, events and authority

This table is the complete proposed custom-command inventory for the first two weeks. Names are design proposals, not claims that commands exist. DTOs carry a schema version; IDs/cursors and limits are bounded. The renderer never supplies an executable, shell command, URL, bearer token or arbitrary filesystem path.

| Command | Purpose and constraint | Phase |
|---|---|---|
| `runtime_discover` | Return sanitized install/version/store status and opaque install handles; no store creation | W1 |
| `runtime_connect` | Attach using a previously discovered handle and selected fixture/authorized store; supervise fixed binary arguments | W1 |
| `runtime_disconnect` | Release only app-owned client/lease handles; never kill another owner's process | W1 |
| `dashboard_overview` | Fetch existing summary DTOs through the exact read endpoint allowlist | W1 |
| `dashboard_stats` | Existing aggregate statistics DTO only; no dream/maintenance trigger | W1 |
| `dashboard_graph` | Bounded node/edge snapshot from existing recorded relationships; no gather, weave, inferred edge or external fetch | W1 |
| `memories_list` | Bounded page and supported filters; preserve engine ordering, no embedding or alternate ranking | W1 |
| `memory_get` | Exact memory ID and permitted read details | W1 |
| `memory_trace` | Bounded recorded lineage for an exact memory/receipt handle; no edit, feedback or suppression | W1 |
| `receipt_get` | Exact receipt ID; retain provenance and verification status | W1 |
| `backfill_receipts_list` | Bounded Backfill timeline with opaque cursor and catch-up | W1 |
| `operator_summary` | Today's recorded stops and unresolved observed requests, with timezone/freshness | W1 |
| `operator_requests_list` | Bounded observed request list from safe read parser | W1 |
| `operator_request_get` | One request and its recorded command/cwd/rule/stop receipt; never infer missing bytes | W1 |
| `backfill_undo_preview` | Fetch authoritative receipt/current revision and produce a short-lived review handle; no Strata write | W2 |
| `backfill_undo_commit` | Explicit user confirmation of that exact handle; call existing engine undo once and return result/receipt | W2 |
| `claude_install_status` | Sanitized installed-bundle/version/availability state from fixed known locations; no private conversation or credential reads | W2 |
| `claude_install_preview` | Closed install/update/rollback operation plus approved artifact ID; verify manifest/digest/platform and return exact version/change preview | W2 |
| `claude_install_open` | Owner-triggered handoff of that short-lived preview's verified `.mcpb` to Claude's native installer; no arbitrary path or URL | W2 |

Do not expose a generic `mcp_call`, HTTP proxy, file reader, SQL executor, shell, permit writer, terminal launcher or arbitrary tool name. More free-dashboard screens require additional typed reads or explicitly reviewed actions; they do not inherit a wildcard bridge. The Claude handoff is implemented in Rust using a fixed native open operation against an app-owned verified bundle, never renderer-supplied program arguments. It receives a separate main-window permission in Week 2, not a broad opener/shell plugin grant.

Rust internally maps read requests to fixed, reviewed loopback routes. Validate literal loopback host, port and expected path; reject redirects, credentials-in-URL, non-loopback DNS, unbounded responses and unrelated services. A parsed human-readable lease URL alone does not authenticate a service: bind it to the supervised pinned process and expected owner/version handshake. If the current protocol cannot establish that relationship, hold connection rather than send memory to an unverified port. Keep any local bearer credential in Rust only and never log it.

Declare custom commands in Tauri's application manifest and explicit permission files. Registration with `invoke_handler` alone is not the intended ACL. Grant read permissions only to exact `main` and, where needed, `permit-review` window labels; give the latter only its selected request read. Capabilities merge, so test effective permissions. No `windows: ["*"]`, remote capability URLs, broad `core:default`, filesystem, shell, HTTP, opener or renderer-controlled tray permission. Week 2 adds undo only to the Memory Review host capability with Rust-side confirmation-state validation. OS user interaction in a compromised renderer is not a cryptographic human attestation; constrain and test that boundary rather than overclaim it.

Events: `runtime-status`, `dashboard-invalidated`, `backfill-receipt-added`, and `operator-summary-changed`, all with versioned bounded payloads and monotonic/cursor identity where available. Rust forwards only necessary data to the intended window. Duplicate events are harmless; gaps trigger a bounded refetch from the owner. Do not equate WebSocket arrival order with durable log order. Unsubscribe on view disposal and reconnect from the last durable cursor. If the owner lacks an event for a view, use bounded polling with backoff and disclose freshness.

Serve bundled assets through the local Tauri application origin. Apply local CSP with only required IPC destinations, no broad HTTP/HTTPS script/connect sources, no remote fonts or telemetry, and no unsafe evaluation. Enable app-bound navigation restrictions, an exact-origin Rust navigation policy and denial of new windows. Render memory/receipt text as text, never trusted HTML or instructions. Future help/login URLs must be mapped from closed identifiers by Rust and opened externally after that feature is approved.

## 8. Memory Review and the Maya moment

Week 1 adds a clearly labeled **recorded Maya fixture** route. It is read-only and must not masquerade as current user memory or a live event. The source is the existing synthetic report `../vestige-release-v5.0.1/dist/public-npm-proof-vdug6fk8/report.json`; import only explicitly selected synthetic fields and record its hash.

| Field | Recorded value |
|---|---|
| Earlier memory | Maya felt off after dinner at Bangkok Garden |
| Target memory | `mem-0000000000000001` |
| New fact / trigger | Maya has a peanut allergy / `mem-0000000000000019` |
| Shared identity | `person:Maya` |
| Receipt | `eff-0000000000000017` |
| Displayed importance | `1.25445646 → 1.88168469` |
| Full recorded values | `1.2544564607087523 → 1.881684690946713` |
| Exact stability representation | `5387849473 → 8081774209` (Q32.32 integers) |
| Explanation | Raised because a new health fact about Maya makes her earlier bad reaction after Bangkok Garden relevant. |

The recorded birthday dinner recall placed this memory first; the different-person Liam control at the same restaurant stayed unchanged. The receipt does not identify an ingredient or prove the restaurant caused a reaction. The UI may help a person reconsider a venue; it does not provide a medical conclusion. No comparison with a base model is proven by this fixture alone.

Recorded eight hook durations were **113.33, 120.52, 212.64, 142.40, 283.16, 127.28, 86.53 and 92.73 ms**; the corresponding doctor report was 29/29. Those are prior public-install fixture measurements, not Tauri performance results or a universal latency guarantee.

Week 2 shows a real owner-backed timeline: raised/lowered/restored, exact receipt, affected memory, trigger, shared entity, plain-language reason, old/new importance and time. Use exact integer strings in IPC and formatting at the presentation edge; never round a score and then write the rounded value back. Show the relationship between an adjustment and its reversing receipt. Paginate and virtualize large histories; support keyboard navigation, reduced motion and screen-reader announcements.

Verified Backfill contract: `tools/backfill.rs:16-27` exposes `run`, `undo`, `receipts`; `strata-store/src/backfill.rs:26-44` defines the adjustment fields. `store.rs:2486-2537` makes consumed cause/trigger pairs no-ops. `:2539-2593` appends an exact compensating undo, returns the existing result on repeat, and rejects undo-of-undo. `:2616-2675` makes later review/salience history invalidate an old undo even if its numeric score matches again. Existing tests cover these behaviors; execute them on fixtures during Week 2.

Undo flow:

1. Select the exact adjustment receipt and display what would be restored.
2. Fetch current authoritative state immediately before confirmation. Bind a short-lived preview handle to store identity, original receipt, target memory and observed revision; never bind only to a floating-point value.
3. The owner clicks a clear confirmation. Rust revalidates the preview and invokes the existing engine's `backfill undo` semantics. Preview is advisory; the engine's atomic stale check is the final authority.
4. Show the new reversing receipt, or “Memory changed after this receipt; nothing was applied.” Never force, rebase or silently retry a stale undo.
5. On timeout, query authoritative receipts before deciding the outcome. Repeating the original undo is safe because the engine returns the existing reversing receipt. UI request IDs assist correlation but do not replace engine idempotency.

The app does not edit scores directly, remove log entries, implement a second Backfill engine, add similarity ranking, or infer links between different people who share a place. Importance and recorded relationship are not proof of causation. The engram research mentioned in the brief is product inspiration; no new scientific validation or novelty claim is established here.

## 9. Tray and Operator review

Week 1 is **read-only**. Rust owns the tray and menu. Show today's recorded stop count and observed pending requests; selecting one opens a focused review window with the recorded command, cwd, stopping rule, receipt, timestamp, expiry and current status. Keep approval in Operator's existing owner terminal flow with the owner typing `ALLOW ONCE`.

Installed Operator source inspection located receipt handling around `~/.operator/gate/operator-gate.py:7908`, consumption at `:7944`, approval at `:8483`, and the default 15-minute permit TTL at `:82`. This pass inspected implementation, not private live receipt content. Recheck schema/version during implementation against synthetic examples; never parse arbitrary user history as a test fixture.

Reader requirements: derive the fixed root in Rust; reject symlinks/path traversal; open only allowed regular files read-only; enforce record/line/file-size bounds; handle partial writes, rotation, duplicates and malformed records. Never execute text from a receipt. Treat a request as observed pending only when the inspected schema supports it, otherwise show unknown/stale. Count local “today” with an explicit timezone without changing Operator's timestamp/expiry semantics. Do not count an approval as an execution.

Some recorded previews can be redacted or truncated. Label them and direct the owner to Operator's original review; never reconstruct an “exact command” from missing data. Do not put command text in notifications or logs by default. Hash-chain verification, when available, proves the checked chain relation; it is not an author signature or universal tamper-proofing.

Proof that the app cannot self-approve: no permit mutation command or arbitrary bridge in the effective command manifest; no writable `.operator` handle; no approval subprocess or terminal automation; synthetic filesystem audit shows byte-identical Operator files after every app action; injection tests cannot cross the IPC boundary; fake `ALLOW ONCE` text in a memory/receipt has no effect. Run these runtime tests as well as static checks. The app may display status while the guard is unavailable, but it must never relax or replace Operator's fail-closed decision.

## 10. Renderer boundary and Tauri 3 migration

Define a runtime-neutral renderer interface with lifecycle operations: mount, set snapshot, apply receipt event, focus a memory, resize, set reduced motion, dispose; emit selection events containing IDs only. Feed it the same authoritative graph/receipt DTOs as the rest of the UI. Backend choice belongs behind this interface.

Selection order: attempt WebGPU feature detection plus adapter/device acquisition; on absence, failure or device loss use a plain Canvas2D renderer. Windows WebView2 and current WebKit support are promising but not guarantees across OS versions, GPUs or policies. Standard Linux WebKitGTK cannot be assumed to include WebGPU. Week 1 defines the interface and a minimal fallback capability state; it does not build the living visual system.

Native Rust `wgpu` is a later Linux experiment. It needs an explicit native/offscreen surface, compositor or frame transfer, input and accessibility integration. It is not a drop-in DOM canvas replacement. Benchmark performance, memory and packaging before selecting it.

Keep all TypeScript invokes/listeners in `desktop/runtime.ts`, DTOs independent of framework types, and Tauri builders/navigation/tray in one Rust runtime module. The official Tauri 3 alpha.5 already includes a CEF runtime. At research time its milestone was **5 closed / 11 open (31.25%)**, not the brief's 25%, with no due date. Known alpha issues include Linux packaging, idle CPU and custom-origin behavior. Stay on 2.12.

Revisit Tauri 3 only after a stable release and compatibility review. Run identical IPC denial, navigation, fixture, graphics, ownership, signing, updater and rollback tests on both runtimes. Evaluate CEF as an optional Linux runtime, including its size, licensing and update burden; do not promise it fixes every WebGPU problem.

## 11. Updater, packaging and private distribution

Week 1 contains an inactive updater service/interface and a documented example configuration with a deliberately non-routable placeholder. Do not register the updater plugin, grant its permission, invoke update checks, generate keys, or ship a live endpoint. This reconciles a planned updater with the required offline first shell. Tests must prove zero unexpected egress and zero updater requests.

Later, the Tauri updater needs a trusted public key and signed artifacts. Keep the private signing key in an owner-controlled secret store, never source, fixtures, logs or the app. Document future key generation using the pinned CLI, owner custody, rotation/recovery and release verification. Updater signatures and platform code signatures are different controls.

Mac packaging after Week 1 approval: unsigned local `.app` and DMG for the current Mac, clearly labeled development artifacts. Customer distribution needs Apple's $99/year Developer Program, Developer ID Application signing, hardened runtime/appropriate entitlements, notarization and stapling. Do not buy an account, generate credentials or sign in this session. Test a clean Mac acceptance path, including offline launch after stapling.

Windows: plan Authenticode signing using an owner-selected certificate or managed signing service, protected key custody and timestamping; sign installers and relevant executables. Signing does not guarantee immediate SmartScreen reputation. Test Windows x64 natively. If offline installation is required, choose an offline WebView2 packaging strategy rather than a network bootstrapper.

Linux: target an explicit distribution baseline and evaluate AppImage plus a native package. Test WebKitGTK dependencies, tray support across desktops, accessibility and Canvas2D fallback. No claim of all-Linux support from a Mac cross-build.

Proposed initial release matrix: macOS ARM64 and Intel, Windows x64, Linux x64; Linux ARM64 after a separate native acceptance pass. Sam confirms minimum OS versions and Linux tier before customer packaging. Current local-Mac work does not prove other targets.

Keep private GitHub for source and reviewed build inputs. Do not ship a GitHub PAT in the app to download from a private repository. A future owner-approved distribution service supplies signed, authorized manifests/downloads; the website handles sales. Private CI, credentials and deployment are later actions requiring current authority. Small local implementation commits are appropriate only after plan approval; remote actions require fresh authorization. Roll back app code by commit/artifact version, never by truncating a memory log.

## 12. Week 3 Test billing/login, and later hosted features

Billing work begins only after the shell and Memory Review acceptance gates. **Test/sandbox mode only. Never enable live billing or production deployment.** The price/trial design is fixed; tax, cancellation/refund terms and customer support policy need an owner decision before a live launch.

Proposed service architecture: Stripe-hosted Checkout → authenticated Fly API → verified webhook processing → Supabase members/entitlements → signed, bounded offline license returned to the desktop app. The desktop contains no Stripe secret, Supabase service-role key, signing private key, webhook secret or privileged cloud credential. Memory content does not enter billing records.

Use a dedicated Stripe Sandbox, as currently recommended for new integrations. Checkout is created server-side with a fixed Sandbox price ID for $20/month, subscription mode and `subscription_data.trial_period_days=7`. Require payment-method collection; do not use the optional-payment-method trial setting. If Sam intends strictly card-only, restrict the Sandbox payment-method configuration and verify the hosted Checkout UI. Bind the session to the authenticated member; never accept a renderer-supplied price/entitlement. Do not activate Pro solely from the browser success URL. Verify webhook signatures over unchanged raw request bytes before JSON parsing, using the secret for that exact endpoint and environment. Exercise trial termination, first charge, renewal, failure and cancellation with test clocks. Clear terms, cancellation and trial-ending reminders are launch requirements; Stripe does not send its reminder emails in Sandbox, so verify configuration separately from delivery. Tax registration/configuration is a later owner launch decision.

Supabase stores minimal members, provider-customer linkage, subscription state and entitlement versions in a non-exposed `private` schema. Revoke `anon`, `authenticated` and `PUBLIC` table access and enable RLS as defense in depth. Only the backend may mutate paid status; the app calls a narrow authenticated entitlement endpoint rather than querying billing tables. Service credentials bypass RLS, so backend authorization is mandatory; do not mix a privileged client with a user's authorization header. Keep separate Test/prod projects and keys, validate the environment on every webhook, and reject live events in the Test API.

After signature verification, durably insert the event into an inbox with unique `(provider,event_id)`, environment, object/type, raw-body digest and processing state, then acknowledge promptly. A durable worker reconciles authoritative current provider state and atomically updates the entitlement plus processed outcome; crashes remain retryable. Duplicate IDs do not grant again; differing bytes for the same ID require reconciliation/integrity review. Do not permanently deduplicate by `(event_type,object_id)` or order events only by `created`: legitimate updates repeat that pair, and event delivery order is not guaranteed. Handle Checkout completion, subscription creation/update/deletion, paid/failed invoices and trial-ending events; include asynchronous payment outcomes if enabled. `trialing` and `active` are access-bearing under the proposed policy. Sam must decide any `past_due` grace; cancellation and other ineligible states cannot silently extend the lease.

Use a system-browser authorization-code flow with PKCE S256, high-entropy state, exact redirect handling, single-use short-lived codes and cancellation/timeout support. Validate issuer/audience/expiry and OIDC nonce when applicable. No embedded credential webview or bundled client secret. Bind a temporary callback to a loopback IP literal, preferably an ephemeral port, and validate the entire callback. Supabase's documented redirect allowlist does not prove the intended production ephemeral-port pattern: test it in an isolated project before freezing the redirect contract. A fixed port or reverse-domain private URI scheme is a fallback requiring interception review. Store refresh credentials in the OS keychain and replace rotated refresh tokens atomically; keep signed non-secret entitlement claims under the Salience data root. Redact URLs/codes from logs.

The existing `vestige login` requirement cannot be fulfilled by modifying the frozen public CLI during this task. Plan a private CLI/helper backed by the same auth service, then separately review how to expose the desired `vestige login` command without shadowing or replacing the installed free binary. Until that interface decision is approved, the Pro app owns sign-in and the public CLI remains unchanged.

Proposed offline lease: at most seven days, capped by the real trial/subscription entitlement expiry. Include subject, audience, environment, feature set, issuance/expiry, entitlement version and key ID in an asymmetrically signed token; pin verification keys and allow planned rotation. Test expiry, clock rollback, replay, wrong environment/audience, key rotation, cancellation and prolonged offline operation. A valid cached lease cannot be instantly revoked while disconnected; revocation takes effect on reconnect or expiry. Sam must accept that tradeoff before implementation. Expiry affects paid UI/services, never deletes memory or disables free Backfill/guard.

Hosted ChatGPT remains a gated experiment. The official custom-MCP page checked on 2026-10-23 documents full writes for Business/Enterprise/Edu, read/fetch for Pro, and does not establish Plus availability. Do not promise even Plus custom-MCP reads from this evidence. Run an account-specific capability test: record account plan, date, Developer Mode/custom-app availability, read success, attempted explicit write and resulting receipt or denial, and OAuth confirmation behavior using a synthetic store. Report the actual result, including unavailable. A remote HTTPS connector must later solve per-user authorization, tool consent, rate limits, tenant isolation and the local-to-hosted data boundary. Do not expose localhost through an unattended tunnel as the product design.

Sync is included in the one paid plan but requires a separate protocol: identity, encryption/key recovery, per-device log ownership, offline writes, conflict/undo ordering, suppression/retention semantics and removal of a device. Do not copy or merge live Strata files concurrently, promise end-to-end encryption without defining key custody, or treat a billing API as a memory-sync backend. Full connector, sync and living visuals are outside these three acceptance milestones.

## 13. Three-week execution order and acceptance tests

Weeks are sequencing targets, not a claim that unresolved licensing or platform gates fit a calendar. At each gate report exact commit, commands, counts, fixtures, artifacts, known failures and rollback. Stop a blocked slice; continue safe independent work without bypassing the gate.

### Week 1 — package boundary and shell

1. Recheck branch/worktree/instructions and exact source pins. Preserve unrelated edits. Approve supplier allowlist and license report; import no uncovered material.
2. Prove the shared component/transport spike. Add immutable package manifest and host composition without public edits.
3. Scaffold pinned Tauri and runtime-neutral Rust core. Implement discovery and owner lifecycle, typed reads, data-root policy, IPC ACL and local-only navigation/CSP.
4. Add read-only tray/request review, labeled Maya fixture route and renderer interface. Keep updater inactive.
5. Run fixture-only verification and create an unsigned Mac artifact. Launch it locally and capture all required screens.

| ID | Passing evidence required |
|---|---|
| W1-01 | Supplier manifest accounts for every imported file and dependency; excluded host/font/build material absent; public checkout unchanged. |
| W1-02 | Existing eligible dashboard tests run under browser and desktop adapters; no silently dropped tests; separately retain the reported 593-test browser baseline or explain a count difference. Run browser baseline in a separate disposable copy, never the protected public checkout. |
| W1-03 | Existing 22 Python + 6 launcher tests remain green; `cargo fmt --check`, `cargo test --workspace`, `cargo clippy --workspace --all-targets -- -D warnings`, frontend typecheck/test/build pass. Record actual new counts. |
| W1-04 | Every IPC command has positive/invalid-ID/oversize/error tests. Wrong-window, undeclared-command, arbitrary URL/path/tool, HTML injection and forbidden navigation are rejected. No remote content or unexpected egress. |
| W1-05 | Discovery covers all path precedence, missing CLI/binary/store, spaces/non-ASCII, wrong versions, dead owner, two simultaneous clients and clean lease shutdown. No second writer, user-store migration or unrelated process kill. |
| W1-06 | Operator fixture parser covers missing/partial/malformed/rotated/duplicate/redacted/stale input and timezone rollover. Every UI action leaves permit/receipt files byte-identical; no create/approve/extend or shell escape is reachable. |
| W1-07 | Maya placeholder exactly matches recorded IDs/numbers/reason and is visibly a fixture. No new invented memory or medical/causal claim. |
| W1-08 | Screenshot set: first-run missing-install screen, dashboard, tray/menu, permit review and Memory Review placeholder. Use native UI capture for the tray, not only a browser screenshot. |
| W1-09 | Unsigned Mac app launches, exits cleanly, opens from Dock, and keeps all app state under the selected root. Updater disabled; fallback selection and event listener cleanup pass. Other OS claims remain pending native runs. |

Suggested local commit slices after approval: supplier/provenance; core discovery/transport; Tauri security shell; tray/fixture screens; acceptance evidence. Do not commit an unresolved license exception as if approved.

### Week 2 — Memory Review and real Claude acceptance

1. Implement authoritative receipt pagination, real-time invalidation/catch-up and old/new/trigger/entity/reason detail.
2. Add exact preview/confirm/commit undo using existing engine semantics. Preserve reversing receipts and failure states.
3. Complete accessible review interactions, reduced motion, empty/error/offline views, and large-history performance.
4. Deliver the app's owner-triggered “Install in Claude” action through the three bounded commands above. Ship a reviewed local bundle as an app resource for this milestone; no arbitrary downloader or live update service. Preview publisher, bundle identity, platform, binary version, tool/manifest changes, requested directory/network access and sensitive configuration, then hand that same verified file to Claude. Claude controls its own trust/permission confirmation. Its documented custom installation path is Extensions → Advanced settings → Install Extension; prove direct native bundle handoff on the actual client before advertising one click. If unsupported, show the guided supported path and leave the one-click acceptance gate pending. Do not edit its configuration behind the user, simulate a trust click, or claim one click removes the host's required consent. Directory extensions have documented automatic updates; personally sideloaded custom package updates and publisher-signature checks remain unproven. Update and rollback use the same preview/handoff flow with separately approved artifacts, hashes/signatures and retained prior versions. Detect and report unsupported rollback rather than replacing another extension's files.
5. Complete the earlier MCPB product gate on isolated stores and a dedicated test profile/account or VM: actual Claude Desktop install, trust, restart, update and rollback, with native Mac Intel and Windows runs before claims for those targets. The bundle still does not supply the sibling `vestige` CLI needed by the W1 dashboard lease; show that runtime prerequisite clearly. Fully bundled zero-setup desktop runtime delivery is a later packaging gate, not proved by installing the Claude extension.

| ID | Passing evidence required |
|---|---|
| W2-01 | End-to-end Maya save → allergy → raise → birthday recall → receipt → visible review against an isolated v5.0.1 store; Liam unchanged and no restaurant-ingredient inference. |
| W2-02 | Lowering, backward-only, no-shared-entity, auto/manual bounds and autofire-off cases pass through the intended supported routes; dry run leaves the relevant store bytes unchanged. |
| W2-03 | Undo restores exact Q32.32 prior state through a new entry; repeat returns existing receipt; undo-of-undo rejected. Intervening change, including same-score history, makes old undo stale with no write. |
| W2-04 | Duplicate clicks/events, timeout after successful commit, reconnect/gap, stale preview and wrong store cannot duplicate or misdirect a write. Cross-window calls fail. |
| W2-05 | Browser and desktop suites remain green; receipt ordering and pagination are stable under a large synthetic history; keyboard/screen-reader/reduced-motion checks pass. |
| W2-06 | From the Pro app, preview then open the exact approved bundle in Claude; verify install/trust/restart/update/rollback using a dedicated profile/VM. Wrong artifact/platform, tampered file, changed preview, arbitrary path/URL, repeated click and wrong-window calls cannot invoke an unapproved file. Record native results separately from process smoke and confirm no real memories/configurations were used. |
| W2-07 | Rerun installed-hook Maya drill and report every measured hook below 300 ms under the defined test setup; fail the gate if any call misses. Tauri rendering latency is measured separately. |

Week 2's first concrete task after W1 approval is the receipt read model and timeline, followed by preview-only undo before granting the commit command.

### Week 3 — Test checkout, login, entitlement and signing preparation

1. Review auth/licensing threat model, offline-lease choice and private CLI boundary.
2. Build Test Checkout, webhook reconciliation, minimal Supabase schema/RLS, Fly staging API and login/cache using synthetic identities only. Do not enable live mode.
3. Exercise trial lifecycle, concurrency, cancellation and offline lease. Confirm free memory remains accessible at every entitlement state.
4. Prepare platform signing and disabled-to-enabled updater release procedure; owner controls credentials and production deployment. Keep customer distribution held until native acceptance and owner review.

| ID | Passing evidence required |
|---|---|
| W3-01 | Test trial collects a test card, lasts exactly seven days in provider state and maps to the fixed Test plan; no live price/key/event accepted. No entitlement from success URL alone. |
| W3-02 | Valid/invalid webhook signatures, duplicated/reordered events, crash/retry and subscription reconciliation preserve one correct member entitlement. Cross-account and client-written entitlement attempts fail. |
| W3-03 | PKCE/state/redirect/one-time-code failures, callback hijacking attempts, cancellation and token-log checks pass; credentials remain outside renderer/storage bundles. |
| W3-04 | Signed offline license rejects tampering, wrong key/environment/audience, expiry, unacceptable time rollback and replay; reconnect reconciles revocation. Offline revocation limitation is documented. |
| W3-05 | Expired/cancelled Pro cannot use paid services but retains free engine/data/Backfill/guard; logout removes credentials without deleting memories. |
| W3-06 | Signing/updater checklist and artifact manifest complete; reject unsigned/wrong-key updates, test interrupted update and supported rollback without log truncation. Actual signing/distribution remains pending owner credentials and authorization. |

Rollback: preserve each source/package pin and last compatible app artifact; stop only app-owned clients; remove only Salience-owned files when uninstalling. Never truncate Strata or roll back an engine/store schema merely to roll back UI. Entitlement rollback uses provider reconciliation and auditable corrections in Test; a production incident is an owner-controlled operation.

## 14. Risks, choices and next gate

| Risk / unknown | Decisive evidence | Mitigation / fallback |
|---|---|---|
| Shared source requires invasive private edits | Current HTTP/WebSocket and SvelteKit coupling | Prove the narrow adapter first; if it fails, stop and propose a shared interface change for separate approval. |
| Proprietary reuse contains uncovered material | Four outside lines; draft CLA; missing font/dependency evidence | Independent host, omit atlas/build output, frozen supplier/license review; unresolved material stays excluded. |
| Wrong store or unauthenticated local service | Multiple installs, owner lease text output | Reuse discovery/owner route, explicit identity checks; fail connection safely rather than guess. |
| App accidentally gets arbitrary execution | Existing broad dashboard actions | Typed command allowlist, per-window capabilities, negative runtime tests and no generic bridge. |
| Stale undo destroys a later decision | Engine already rejects stale receipt/history | Reuse atomic engine check and exact IDs; no forced retry. |
| WebGPU support varies | Webview/driver/build differences | Runtime probe and Canvas2D; native wgpu/CEF separately measured. |
| Private updates expose credentials | Private GitHub cannot be anonymously fetched | Owner-approved distribution service; no embedded PAT; artifact signatures. |
| Subscription revocation offline | A disconnected valid lease cannot learn cancellation | Short bounded lease, reconnect reconciliation, explicit owner acceptance. |
| Three weeks becomes an unbounded platform project | Native install/signing/connector/sync gaps remain | Gate the shell, review workflow and Test billing separately; keep later features out. |

Decisions requested at review: approve the versioned filtered source package; confirm the read-only W1 parity scope; choose the first supported OS/architecture matrix and offline Windows requirement; accept or change the seven-day maximum offline lease; confirm exclusion/independent implementation of uncovered host/font material. Before Week 3, also define `past_due` grace and whether card-upfront strictly excludes other payment methods. These choices do not block saving this plan.

**Confidence:** high that stable Tauri 2.12, explicit IPC, existing owner semantics and Backfill receipts provide the right foundation; medium that the current dashboard can be packaged without an upstream seam until W1-02 proves it. The app, desktop security behavior, signed distribution and paid flows remain unbuilt and unproven.

**Next gate:** Sam reviews this plan. On approval, the implementer starts with W1-01 and the component/transport spike, not billing, visuals or release work. No further remote mutation is implied by approval of the architecture.

## 15. Sources and inspection limits

Three research lanes completed: dashboard/owner/Backfill mapping; primary-source Tauri research; pinned-tree provenance audit. The parent integrated their evidence and selected the source-package approach over the whole-dashboard webview alternative. Public sources below were consulted during this planning task; versions and milestone percentages are time-bound and must be rechecked before dependency selection.

- [Tauri dependency compatibility](https://v2.tauri.app/develop/updating-dependencies/), [Tauri 2.12 release](https://v2.tauri.app/release/tauri/v2.12.0/), [Rust crate registry](https://crates.io/api/v1/crates/tauri), [JS API registry](https://registry.npmjs.org/@tauri-apps%2fapi/latest), [CLI registry](https://registry.npmjs.org/@tauri-apps%2fcli/latest).
- [Capabilities](https://v2.tauri.app/security/capabilities/), [permissions](https://v2.tauri.app/security/permissions/), [CSP](https://v2.tauri.app/security/csp/), [asset protocol](https://v2.tauri.app/security/asset-protocol/), [updater](https://v2.tauri.app/plugin/updater/).
- [Tauri 3 alpha.5](https://github.com/tauri-apps/tauri/releases/tag/tauri-v3.0.0-alpha.5), [milestone](https://github.com/tauri-apps/tauri/milestone/5), [CEF source](https://github.com/tauri-apps/tauri/tree/tauri-v3.0.0-alpha.5/crates/tauri-runtime-cef), [Linux bundling issue](https://github.com/tauri-apps/tauri/issues/16204), [idle CPU issue](https://github.com/tauri-apps/tauri/issues/16189), [custom-origin issue](https://github.com/tauri-apps/tauri/issues/15748).
- [Apple enrollment](https://developer.apple.com/help/account/membership/program-enrollment/), [macOS Tauri signing](https://v2.tauri.app/distribute/sign/macos/), [Windows Tauri signing](https://v2.tauri.app/distribute/sign/windows/).
- [WebView2 overview](https://learn.microsoft.com/en-us/microsoft-edge/webview2/), [WebView2 WebGPU tracking](https://github.com/MicrosoftEdge/WebView2Feedback/issues/4150), [WebKit Safari 26 WebGPU](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/#webgpu), [WebKit feature defaults](https://github.com/WebKit/WebKit/blob/main/Source/cmake/WebKitFeatures.cmake), [GTK options](https://github.com/WebKit/WebKit/blob/main/Source/cmake/OptionsGTK.cmake), [wgpu backends](https://docs.rs/wgpu/latest/wgpu/struct.Backends.html).
- [Stripe Sandboxes/testing](https://docs.stripe.com/testing/overview), [Checkout trials](https://docs.stripe.com/payments/checkout/free-trials), [webhook signatures and ordering](https://docs.stripe.com/webhooks), [subscription webhooks](https://docs.stripe.com/billing/subscriptions/webhooks), [test clocks](https://docs.stripe.com/billing/testing), [trial compliance](https://docs.stripe.com/billing/subscriptions/trials/manage-trial-compliance).
- [Supabase API security](https://supabase.com/docs/guides/api/securing-your-api), [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow), [redirect allowlists](https://supabase.com/docs/guides/auth/redirect-urls), [RFC 8252 native OAuth](https://www.rfc-editor.org/rfc/rfc8252.html), [RFC 7636 PKCE](https://www.rfc-editor.org/rfc/rfc7636.html), [RFC 9700 security guidance](https://www.rfc-editor.org/rfc/rfc9700.html).
- [Anthropic desktop extensions](https://www.anthropic.com/research/desktop-extensions), [Claude local MCP installation](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop), [custom extension updates/allowlists](https://support.claude.com/en/articles/12592343-enabling-and-using-the-desktop-extension-allowlist), [OpenAI custom MCP availability](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt).

Source references in this plan are relative to the public pin unless explicitly private or installed Operator paths. Relevant remembered context: `mem-00000000000a722f` (latest planning-only scope), `mem-00000000000a71e3` (shell brief), `mem-00000000000a6f2b` (do not impose obsolete Backfill limits), and private codebase context including `mem-00000000000a7123` (MCPB hardening). Retrieved context guided inspection; it did not replace source verification.

Held reads were not bypassed: the API helper tail (`1551227efe84211e`, OP-025), broad dependency-reference search (`8bd187fac2ab066b`, recall-before-grep), and redundant remote-ref check (`835cedc9113bfb90`, OP-025). Their limits are retained above: helpers/transport seam and full dependency licenses need implementation-phase verification. Plan save was stopped by OP-024 (`1b6a39269873e1e9`) and OP-025 (`0218e6a69afccc76`); the owner released the brake and the current watch was acknowledged before saving. Neither event authorizes app implementation.
