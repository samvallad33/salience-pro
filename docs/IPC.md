# Desktop preview: effective authority

This is a Tauri 2.12.5 fixture integration with an optional native shell. `configure` registers
exactly four commands. `build.rs` generates explicit application permissions;
`fixture-main.json` grants them only to the local `main` window. No remote
capability, wildcard window, core-default, filesystem, shell, HTTP or opener
plugin permission is granted. The Tauri `test` feature supplies MockRuntime.

| Command | Input | Result |
|---|---|---|
| `dashboard_overview` | none | schema 1; recorded fixture or disconnected source; optional native shell status and synthetic STOP views |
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

The native feature uses Wry and a native tray. One `main` window receives the four
read capabilities. Native menu actions can show/focus this window or select a fixed
local route; no renderer-triggered navigation or menu command was added. New windows
are denied, and native navigation accepts only the application origin (plus the
fixed development origin in a dev build). CSP excludes remote resources and frames.
Packaged previews use Canvas2D because the font atlas is not cleared for distribution.

Disconnected startup returns no fixture memories. The native `--fixture` switch is
the only way to enable recorded data in the native host. It is a process-launch
choice, not an IPC command. Native IPC tests cover both modes. The native tray's
stop is explicitly synthetic and permit status is unknown. Its menu and review do
not execute receipt text or an approval command.

The pure path resolver tests precedence and platform defaults without opening a
store. Authenticated owner transport/lifecycle, actual Operator file reads and
native Windows/Linux runs remain incomplete. The preview is not a live-store app.

## Real WebGPU extension

The WebGPU extension changes no handler name, permission or capability. The later
native shell adds an optional `shell` field to overview, including disconnected
status, disabled-updater status and synthetic STOP rows. Original dashboard routes
call a typed compatibility adapter. Every
mutation and generic tool method rejects locally; positive data paths use the
same four reads. `readonly-dashboard.test.ts` verifies denials before transport.
Read-only `memoryChangelog` projects the recorded adjustment, while the event
store remains disconnected and empty. WebGPU diagnostics and the independent
Canvas2D fallback are presentation concerns only. See WEBGPU-CHECKPOINT.md for
the non-green inherited-test gate and the fixture's normalized visual-weight limit.
