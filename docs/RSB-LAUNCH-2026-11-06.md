# STARA release verification — 2026-11-06

Published production deployment: https://75da3fb0.stara-companion.pages.dev
Canonical recovery entry: https://stara-companion.pages.dev/?provider=local&v=rsb-20261106

## Changes

- Hosted quota errors identify the hosted allowance, preserve a typed error code,
  and offer preparation of the person's already selected local model. No quota
  was raised or reset. The local recovery link preserves the model ID and data.
- First-person source retrieval uses the explicitly supplied owner identity and
  lexical relevance. Ambiguous first names retain the distinct candidates and
  request clarification instead of issuing a person-specific importance raise.
- A recalled constraint now gives the voice model an explicit caution task.
  The saved user text is unchanged. No canned reply replaces model generation.
- Existing Polar activation, recovery-backed reset, receipts and Undo remain.

## Evidence

- Full automated suite: 906 passed, one documented expected failure and three
  opt-in skips. Svelte/TypeScript check: zero errors and zero warnings.
- Production Vite build passed. Canonical HTML, owner JS, provider recovery JS
  and Rust WASM were fetched and matched to the built files. COOP and COEP
  headers were present.
- Opt-in real inference used the exact pinned Qwen2.5 0.5B Q4_K_M GGUF
  (491,400,032 bytes; SHA-256
  `74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db`).
  Ollama ran these weights against the actual browser owner and Rust/WASM
  memory code, with isolated fake IndexedDB and fictional messages.
- Real inference saved Mia's exact fear statement; a later haunted-house turn
  raised its importance from 1 to 1.5 with an actual effect receipt; Undo restored
  1. An acoustic-concert control did not raise that fear memory. Three messages
  used three generation calls. Final native generation timings were 8.361,
  11.504 and 5.457 seconds on this Windows machine, not phone measurements.
- The earlier real runs exposed overly enthusiastic responses despite correct
  retrieval. The final prompt explicitly carries the engine's constraint
  assessment; the final real run acknowledged Mia's fear and suggested checking.

## Verification boundary

Chrome's browser security policy continued to deny localhost:5196 despite the
user's permission replies. No alternate browser-control route was used to evade
that denial. The real-weight test certifies this native inference path with the
app memory code; it does not certify Wllama worker startup, mobile rendering,
every button, physical Safari compatibility, or phone latency. No new live
purchase was made. Public new checkout remains closed; existing valid Polar
licenses can activate. The full native Vestige daemon is not hosted by Pages.

Fictional native-run evidence is kept locally at
`.test-tmp/native-qwen-live-result.json`, outside the public bundle.
