# Real WebGPU checkpoint — 2026-10-24

Status: **rendering proven; acceptance gate not green; native window held**.

The private host renders the original v5.0.1 Field/Observatory implementation,
with original camera, GPU passes, shaders, post chain, text renderer and supporting
Trace/Cinema source. The old stand-in survives only at `/transport-proof` for
its existing regression tests. The default host is the real dashboard.

## Verified current facts

- 193 imported files match the SHA-256 recorded in the provenance manifest.
- Public checkout remains clean at `ef95ca71da60fa8e9ddb93d6c580ade84d58274a`.
- Approved PLAN.md remains unchanged (SHA-256
  `37254576e097e4effe5c9b51d8b5c821f6e6a333a39b7d02d0babdd5db885fb0`).
- Chrome uses the Apple `metal-3` WebGPU adapter. The final Field test recorded
  536 queue submissions in browser mode and 535 in desktop-adapter mode,
  across initial render, resize and recreation. Both have zero shader-compilation,
  uncaptured-device or unexpected device-loss errors.
- The real compositor produced non-flat pixels: average luminance 17, variance
  244, lit coverage 30.3% / 30.4%. Idle frames changed.
- The actual rendering canvas was 1440×1000, then resized to 1100×800.
- Forced-off mode removes `navigator.gpu` and renders an actual Canvas2D fallback.
- Both modes show the recorded Maya reaction, `1.25445646 → 1.88168469`, receipt
  `eff-0000000000000017`, and the original reason without ingredient claims.
- The desktop browser harness calls only the same four commands and performs no
  API HTTP reads. Actual Tauri MockRuntime tests independently prove the ACL.
- No new Rust commands, permit mutation, real memory access, Strata writes,
  external requests, push, tag, release or native window.
- Atlas bytes are absent from both builds and supplier. Local-only atlas gate
  remains open, so compiled builds are **not distributable app packages**.

## Tests

| Check | Result |
| --- | --- |
| Frontend browser mode | 612 passed (593 inherited + 19 private) |
| Frontend desktop mode | 612 passed, same cases under desktop selection |
| Rust core | 7 passed |
| Actual Tauri IPC/ACL | 5 passed |
| Existing Python packaging | 22 passed |
| Existing Node launcher | 6 passed |
| Existing Chrome shared-view regression | 8 passed |
| New Chrome WebGPU/fallback/routes | 18 passed |
| Unchanged inherited organ E2E | 10 passed, 4 failed |
| Svelte/TypeScript | 0 errors, 0 warnings |
| Rust fmt / clippy `-D warnings` | passed |
| Browser and desktop frontend builds | passed |

The aggregate Chrome run is **36 passed / 4 failed**. `checks.json` correctly
records `passed: false`. These are not skipped or converted to expected passes.

### Exact open test incompatibilities

1. `organ-feed.spec.ts:110`: expects real non-heartbeat `/ws` frames including
   `Connected`. This fixture has no live WebSocket backend; its Feed reads one
   recorded adjustment through `receipt_get`. Both adapter modes fail here.
2. `organ-activation.spec.ts:53`: expects a free-text memory-content query to
   produce search results. The fixture preserves exact-handle semantics and
   returns no result for arbitrary content text. Both modes fail here.

The remaining motion, hover, pick and empty-state checks pass unchanged. The
current activation source actually seeds from memories and graphs, whereas its
historical first test still asserts search behavior. No live events or semantic
search results were fabricated to satisfy those assertions.

An earlier Cinema run was interrupted by Vite hot reload during host editing;
the final frozen runtime source run passed Cinema in both modes. This is not an
outstanding GPU component failure.

## Scope and data limits

The root and 2D fallback are independently authored. Imported components,
styles, shaders, routes and inherited tests are byte-identical. See PROVENANCE.md
for the explicit author checks and clean-room process.

This is recorded fixture playback, not a fresh Backfill execution. The fixture
contains one memory's details from a five-memory source run. No additional
memories or links are drawn as data. Unknown retention is not recovered from
salience: the adapter uses a normalized salience *visual weight*, and the host
explicitly explains that the inherited field's "retained" label is not measured
retention here. Production/live use requires complete typed memory metadata.
The receipt panel is a private view of the actual score-adjustment schema;
it does not forge the different legacy retrieval-proof contract.

The private host directly mounts original route components; public SvelteKit
redirect behavior and full navigation parity are not part of this checkpoint.
Unprovided tools/metrics show unavailable states. No paid app feature or live
owner integration is implied by a rendered route.

## Reproduce

From the salience-pro repository:

```sh
npm ci --prefix app --ignore-scripts --no-audit --no-fund --cache .npm-cache
node scripts/link_supplier_tools.mjs
npm --prefix app run build:desktop
python3 scripts/verify_webgpu.py
```

The last command exits 1 at the unchanged inherited Chrome incompatibilities.
A focused private UI check can be run with
`npm --prefix app run test:ui -- tests/ui/webgpu.spec.ts tests/ui/shared.spec.ts`.
Real Chrome and loopback access are required. Tests use private `.test-tmp` and
never attach to a real Vestige store. `npm --prefix app run dev -- --port 4173`
opens the browser fixture at `http://127.0.0.1:4173/dashboard/field`.
Desktop mode requires the test-only JS invoke harness or a later real Tauri host.

## Evidence and next gate

`evidence/webgpu-checkpoint/checks.json` and adjacent logs are authoritative for
this run. The two `*-gpu.json` files contain adapter, queue, error and pixel
measurements. `*-webgpu.png` and `*-fallback.png` are real Chrome screenshots.
`integrity.json` records source, public checkout, PLAN and atlas checks.

Next: agree a fixture-appropriate contract for the two stale inherited assertions
(or supply an explicitly authorized read-only event/backend contract). Preserve
the raw inherited failures as history and add corresponding exact-handle/feed
proof before calling the checkpoint green. Then continue native-window work as a
separate gate. Font distribution clearance remains required before packaging.

Rollback: the prior local checkpoint is `b70702afadb25070875dfebfe4e854165e16f3f9`.
Revert the new checkpoint commit to return there; no data migration or public
rollback is necessary.
