# Instant local reflex — 2026-11-06

The requested instant-first cascade supersedes the Qwen3-first launch setup.
New visits use local Rust quote replies immediately. Existing explicit hosted
choices remain explicit; local models that are not ready cannot block Send.
`?mode=instant` selects the new mode without deleting chats, sources or models.

## Shipped paths

- Home pre-initializes the portable Rust WASM. Sends keep age, health consent,
  off-record, versioning, source text, receipts and Undo in the existing owner.
- Draft matching is debounced 150ms. A separate worker ranks actual records,
  applies the existing explicit-ending pruning, and runs the Rust matcher. It
  returns a preview with source IDs and quotations, never a receipt or write.
- A revision key invalidates the worker's index after writes, including edits
  from another tab. Preview does not copy the entire store on every keystroke.
- Only Send can commit a recall. The named badge, actual eff receipt and direct
  Undo appear with the full response; instant replies have no word-reveal delay.
- SmolLM2 135M Q4_0 is pinned at 77,571,936 bytes. Its background runtime uses
  CPU/WASM, one thread, a 1024-token context and no GPU device. It never gates a
  turn. Save-Data and cancellation remain respected. No total-RAM guarantee is
  inferred from file size.
- Jinja chat-template handling is explicitly enabled, as required by the
  installed Wllama v3 guide. Optional question generation stops at the first
  question mark with a 64-token maximum; only a checked question is displayed.
- Optional follow-ups are short generated questions. They cannot select memories
  or alter tags/receipts. Checks reject new proper names, numbers and medical
  advice; errors/timeouts leave the immediate quote response intact. Questions
  update only their own chat line and honor existing chat/off-record storage.
- Desktop Ollama discovery is bounded to 800ms and a fixed loopback origin.
  Where the browser exposes Local Network Access permission, discovery runs only
  when already granted. CORS/permission failure falls through to the tiny model.
  No browser security setting or Ollama origin allowlist is weakened.

[Chrome's permission model](https://developer.chrome.com/blog/local-network-access)
prevents promising universally silent loopback access from a public website.
[Wllama compatibility](https://github.com/ngxson/wllama/blob/master/compat/README.md)
provides the self-hosted Safari WASM build used by this app.

## Observed verification

Actual browser, no loaded model and no Ollama use, isolated fictional records:

- First source save/reply: **45.8ms**.
- Mia haunted-house recall/reply: **6.3ms**.
- Draft preview left the exported state byte-for-byte unchanged.
- Send returned a real linked eff receipt; Undo restored importance to 1.

The full UI at 390×844 showed the named draft preview directly above the
composer and retained the heart. The completed haunted-house reply appeared in
the DOM **85ms** after Submit; the first turn took 128ms. Document overflow was
zero. The optional model was downloading during this flow. These measurements
are Windows Chromium mobile-viewport checks, not physical iPhone measurements.

This is the existing limited portable exact-name/topic matcher, not the complete
native Strata store, signed log, semantic judge, FSRS or Gain×Need kernel. The
182.9KB WASM bundle does not establish a 3ms 50,000-record pass, a universal iOS
RAM ceiling, 0ms wall-clock latency, or a fixed download duration.

The Rust library test suite passed all 116 tests. The broader native integration
test target does not compile on Windows because its pre-existing e2e fixture
calls `std::os::unix::fs::symlink` unconditionally. That is separate from the
web bundle and portable library checks; it is not reported as a passing test.
