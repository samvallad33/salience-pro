# Frontend launch architecture review

Reviewed 2026-11-05 for the real browser build (`npm run build` → `app/dist`),
not the recorded browser-fixture build. This review traces the launch paths and
their state, privacy and resource contracts; it is not a claim that every line
of native code or vendored dependencies was independently audited.

## Scope

- Entry/build/deployment shell: `main.ts`, Vite modes, `index.html`, manifest,
  service worker and headers. Parent agent owns the service-worker/header fixes.
- Live UI: Home, Talk, Connections, Settings, Menu, AI chooser/WebAi,
  onboarding/orientation, Pro, Live and Universe.
- State/interaction: chats, persona, preferences, motion, bus/cache, viewport,
  receipts/score presentation, memory exports and flight effects.
- Renderer architecture: MindEngine startup and backend choice, WebGL2 shader
  translation/render targets, geometry sizing, render loop and destruction.
  Parent agent owns renderer recovery changes and Qwen runtime/model changes.
- Tests inspected: keyboard viewport, chats, bus, customization, browser memory
  and browser Pro contracts. Backend functions/storage/license validation are
  covered by the separate backend review.

## Findings fixed

1. **Stale privacy disclosure after a provider switch.** Talk remains mounted
   under Settings. It previously refreshed its provider only after a turn or
   while disconnected. Switching from private Qwen to hosted AI in Settings
   could leave Talk saying the next message stayed on the device. `aiChanged`
   now synchronizes every mounted chooser, Settings and Talk before another
   turn; Talk also refreshes provider and health preferences when reactivated.
   Provider switching during a Talk turn now asks the person to finish/cancel it.

2. **Keep chats Off could silently persist new words.** Rename, pin, delete and
   undo-delete saved the entire in-memory library regardless of the setting.
   Management now applies to previously persisted snapshots when saving is off,
   preserving explicit metadata edits/deletions without writing new chats,
   continuations, or inferred titles derived from unsaved text. Undo restores
   the saved snapshot. Three regression cases cover these privacy boundaries.

3. **Superseded memory wording remained active in Explore.** Historical receipt
   lookups and active memories shared one cache. The backend version contract
   (`supersedes`/`supersededBy`) is now represented in the shared frontend type.
   Corrections and label removal mark the prior cached version superseded;
   Explore filters it while receipt lookups retain its original wording.

4. **Browser importance was presented as native retention days.** Talk, Live
   and Universe now label browser scores as importance; native day labels stay
   intact. Browser recall rationale no longer claims an exact shared name was
   the only reason for the model's selection.

5. **Reduced motion had several independent sources.** Universe previously
   owned a separate local setting, and DOM flights/orientation/counters read
   only the operating-system setting. They now follow the same stored choice
   as Settings and the renderer. A test checks that choosing Reduced inside
   the app suppresses travelling DOM orbs even when the OS preference is Full.

6. **First-send model preparation had no Talk cancellation control.** Talk now
   identifies download/opening as Preparing Qwen and exposes Cancel during
   download, loading and generation. Cancellation uses the runtime's worker
   cleanup API, not a silent switch to hosted AI. Parent owns the matching
   runtime cancellation/deadline implementation.

7. **Browser-only health skip and preview copy were misleading.** The browser's
   `health_consent` result now displays the health choice, not a Pro restriction.
   Native dry-run Backfill controls are hidden in the browser, whose recall is
   evaluated during a real turn; the former placeholder returned no changes
   and falsely implied it had checked every relevant older memory.

The recently deployed fixed page/viewport keyboard structure was preserved.

## Validation and remaining launch checks

- Early provider-sync patch: Svelte/TypeScript check passed with zero errors or
  warnings. Initial chat+bus run passed 14 tests. Additional bounded patches and
  tests were then added; parent must run the final serial check/test/build pass.
  No review test processes remain running.
- Parent owns actual browser interaction checks. This agent did not operate
  the browser. Chrome viewport emulation and unit tests are useful evidence,
  but cannot certify the remaining iPhone Safari keyboard behavior.
- The 1.5B download, model heap/KV memory, startup and generation latency must be
  measured on target phones. A sub-1GB file does not establish a sub-1.2GB RAM
  requirement, a two-second cold load or universal low heat/latency.
- WebGL context loss/recovery and WebGPU failure after acquiring a canvas
  context were identified for parent review; this agent did not alter renderer
  geometry or switch graphics implementations.
- Real Polar checkout/activation remains a staged launch check. The review
  does not authorize a payment or claim a successful live paid transaction.
- Native/Tauri, recorded fixtures and vendored dashboard dependency contents
  were not reviewed line by line here. A full security audit is separate work.
