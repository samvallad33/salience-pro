# Transport spike: effective authority

This is a library-only Tauri 2.12.5 fixture integration. `configure` registers
exactly four commands. `build.rs` generates explicit application permissions;
`fixture-main.json` grants them only to the local `main` window. No remote
capability, wildcard window, core-default, filesystem, shell, HTTP or opener
plugin permission is granted. The Tauri `test` feature supplies MockRuntime.

| Command | Input | Result |
|---|---|---|
| `dashboard_overview` | none | schema 1, recorded source, count 5, unknown retention |
| `memory_get` | exact `mem-` plus 16 lowercase hex digits | recorded Maya detail, or invalid/not found |
| `memory_trace` | same bounded memory ID | explicit unavailable error; no invented audit events |
| `receipt_get` | exact `eff-` plus 16 lowercase hex digits | schema 1 recorded Backfill receipt; Q32.32 integers as decimal strings |

The request object rejects unknown fields. The renderer cannot choose a path,
executable, URL or tool name. The runtime-neutral core embeds a small synthetic
JSON fixture; it has no filesystem, process, network or Strata writer. No command
creates, approves, extends or otherwise writes a permit. Strings naming those
operations occur in negative tests, never registered handlers.

`src/lib/desktop/runtime.ts` is the only frontend Tauri import. Supplier API and
event imports resolve to private adapters without modifying supplier bytes.
`$app/paths` supplies a local base. Browser fixture reads use closed relative
GET routes; the dev-only fixture plugin never proxies to a real Vestige server.
The event store exposes no fabricated activity and clears state on disposal.

The real Tauri IPC dispatcher tests load the actual config and generated ACL:
positive reads; wrong-window reads; remote-origin reads; undeclared/permit/plugin
operations; malformed IDs and smuggled fields. The UI tests run in isolated
Chrome: browser HTTP versus a **mock of the JS invoke bridge**. They are not a
native-webview integration claim. Rust and JS contract tests cover the two ends
separately. Both render the recorded source; neither reruns Backfill.

CSP is declared for future bundled assets, but no native window is launched in
this spike. Native navigation enforcement, app-bound domains, new-window denial,
owner authentication/lease lifecycle, real store discovery, tray reads, native
webview behavior and cross-platform packaging stay pending for the next shell
slice. They must be tested before calling the desktop app ready.

## Real WebGPU extension

The 2026-10-24 extension changes no Rust handler, permission, capability or fixture
contract. Original dashboard routes call a typed compatibility adapter. Every
mutation and generic tool method rejects locally; positive data paths use the
same four reads. `readonly-dashboard.test.ts` verifies denials before transport.
Read-only `memoryChangelog` projects the recorded adjustment, while the event
store remains disconnected and empty. WebGPU diagnostics and the independent
Canvas2D fallback are presentation concerns only. See WEBGPU-CHECKPOINT.md for
the non-green inherited-test gate and the fixture's normalized visual-weight limit.
