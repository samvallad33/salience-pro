# Pinned dashboard provenance

The private supplier `@salience-pro/vestige-dashboard@5.0.1-salience.1` contains
193 byte-identical files from public Vestige v5.0.1, commit
`ef95ca71da60fa8e9ddb93d6c580ade84d58274a`. `scripts/import_dashboard.py` reads
Git objects from the clean pinned checkout, checks surviving-line authors and
records SHA-256 for every file in `packages/vestige-dashboard/provenance.json`.
It refuses to overwrite a changed supplier file. The public checkout is read-only.

This includes the complete observatory, trace and cinema libraries, inside-pass,
AmbientField, ObservatoryCanvas, MemoryCinema, memory-state, os-routes, original
app-group layout, the eight route implementations (field, cinema, importance,
explore, feed, blackbox, patterns, activation), shared styles and tests. The
original organ-feed, organ-activation and dashboard E2E helpers are imported
unchanged, including their historical live-backend assumptions.

## Attribution and reuse authority

Sam expressly authorized reuse of his code. Every selected file's surviving
attribution belongs to one of these verified aliases:

- `liverpool1.fan10@gmail.com`
- `143034159+samvallad33@users.noreply.github.com`
- `samvalladares21@gmail.com`

The third alias was verified against local commit
`1fbbecb0b38a58e69bc92a66ded1ee2f3db24535` and its GitHub author and committer:
`samvallad33`, account ID `143034159`, read on 2026-10-24. Historical Vestige
memory `68540393-203d-428b-9a1a-854da288e655` identified the alias first; the
current commit/account check supplied corroboration. Attribution is not a legal
ownership opinion or a claim that every historic contribution has a signed CLA.

## Independent private root: clean-room process

The importer excludes public `src/routes/+layout.svelte` and `src/app.html`,
which contain uncovered outside-contributor material. Neither is in the private
supplier. The private `app/index.html`, `app/src/App.svelte`, navigation module
and `Fallback.svelte` were authored from Sam's written requirements and the
public child-component interfaces, without copying the public root's text or
implementation. This describes source separation, not a legal clean-room opinion.

The root probes `navigator.gpu`, requests a real adapter and a temporary device,
and destroys the probe device. Successful capability detection mounts the
unchanged child components; their ObservatoryEngine owns the actual rendering
devices, pipelines, passes, resize and disposal. The private root mounts the
unchanged app-group TraceStage owner and HandoffVeil. The independent fallback
uses Canvas2D and the same recorded memory/receipt; it does not claim to be WebGPU.

## Private adapters and fixture limits

Both `$stores/api` and `$lib/stores/api` resolve to the explicit private typed
adapter. No upstream API object is spread or exposed. Mutation methods and the
generic MCP bridge reject before transport. Only `dashboard_overview`,
`memory_get`, `memory_trace`, `receipt_get` remain registered in Rust.

Only one memory's full content and one Backfill adjustment are available in the
existing recorded fixture (the source run counted five memories). No extra
memories or graph edges are invented. The source fixture does not supply FSRS
retention, creation/access times, trust floors or generic retrieval paths.
The rendering adapter maps salience to `s/(1+s)` for the required bounded visual
weight channel; the unchanged Field calls that channel "retained". The private
host explicitly labels this as a fixture display weight, **not measured
retention**. Empty timestamps and unavailable metrics remain explicit. A future
live adapter must use real metadata, not these fixture projections.

The original routes mount directly at their private paths to exercise their
actual GPU implementations. This local harness does not implement the public
SvelteKit server's absorbed-route redirects. Missing private routes fall back
to Field; full application routing is a later shell gate.

The recorded score adjustment is never forged into the legacy retrieval receipt
schema. Its exact values and reason are shown by the private evidence panel.
No live event stream is fabricated. Feed reads the recorded adjustment through
`memoryChangelog` backed by `receipt_get`.

## Font atlas: open distribution gate

The atlas is **local development only**. `app/tests/dev-atlas.ts` serves exactly
the JSON and PNG from the pinned public checkout after checking their bytes
against Git blobs. It is a Vite `serve`-only plugin, does not copy files, accepts
only GET for those exact paths and provides no arbitrary file reader. The
inherited atlas unit test has a test-only resolver to the pinned JSON.

No atlas is in the supplier package or either generated build. A packaged build
therefore cannot currently render MSDF text successfully; those builds prove
compilation, not distribution readiness. Resolve font redistribution rights and
bundle an approved atlas before any native package or release. No atlas license
clearance is implied by use during development.

## Third-party dependencies

`docs/licenses/npm-inventory.json` freezes the installed artifact identities and
`npm-notices.txt` preserves shipped evidence. Newly included dependencies match
the public pnpm lock: Three.js 0.172.0, mediabunny 1.55.5, Tailwind 4.3.3 and
SvelteKit 2.70.3 (the last two are development tools here). Preserve their own
licenses; Sam's reuse authorization is not a grant over third-party dependencies.

The native-shell inventory includes 397 locked Cargo artifacts with all features
and platform dependencies; 35 lack top-level notice files. The installed Mac npm
inventory includes 101 artifacts. These are inventories, not cleared distribution
lists. Several build tools ship declarations without standalone license files.
Local compilation does not resolve all distribution notice obligations. Mac signing,
other platforms, font rights and the complete distribution bundle remain open.

## Private native host continuation

The 193 supplier source/test files remain byte-identical to the original pin. The
approved PLAN.md remains unchanged. `ShellScreen.svelte`, Rust discovery/shell/STOP
projection, native runtime and private SVG icon are newly authored outside the
supplier. No public root layout or public icon was copied.

Private tool dependencies were updated after a current npm advisory check:
Vite 8.3.5, Vitest 5.0.5, SvelteKit 3.1.0 and its required Svelte 5.57.1 patch.
Tauri CLI 2.12.4 was added. Public package manifests and supplier component bytes
were not edited. The refreshed inventory records the actual versions and notices;
the earlier paragraph describes the original WebGPU import baseline only.

The synthetic Operator row is newly authored test data matching selected installed
0.3.14 receipt field names. It is labeled synthetic, has no real session/authority,
and its example digest is not claimed to validate a chain or signature. The Maya
record remains the original recorded fixture, with no additional memory invented.
