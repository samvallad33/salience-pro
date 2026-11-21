# Instant local chat

> Historical implementation notes. The current default is real Qwen3 0.6B
> generation with thinking off. Normal chat no longer automatically substitutes
> this quote composer. Quote tools require explicit selection. See
> [current validation](QWEN3-STRATA-VALIDATION.md).

The browser can complete a turn without preparing, downloading or calling an
LLM. `crates/salience-core/src/instant.rs` is portable Rust shared by the native
crate and the new `salience-web-core` WASM crate. Its production bundle is about
180 KB (about 83 KB gzip), not the entire native application's dependency tree.

The browser owner still owns IndexedDB storage and writes receipts. This is not
a port of the native Strata store, signed log, semantic LLM judge or FSRS engine.
Quote-mode receipts are explicitly marked `browser-rust-quote-v1`.

## Turn behavior

- When a selected local model is absent or not prepared, the browser immediately
  uses Rust quote mode. A failed GPU, download, cached reload or CPU preparation
  does not gate that turn. SmolLM2 always uses quote mode for facts and recall.
- The existing active-memory index excludes superseded and invalidated records,
  and honors explicit scoped endings by original dates. Up to 32 ranked actual
  records enter Rust. The composer requires an exact named connection and an
  independent literal topic connection before selecting a recall.
- Quotes are exact substrings of actual saved content. New statements remain
  verbatim notes. Conservative relation/name rules can add person/pet tags;
  unsupported language or meaning can remain untagged. This is an English-led,
  finite lexical rule set, not general language understanding or world knowledge.
- The existing owner validates selected IDs again before writing, enforces age,
  health consent, off-record, Free/Pro limits, and creates a linked trigger and
  an `eff-` receipt. Undo restores the recorded prior score. Health detection is
  conservative lexical matching, not a comprehensive medical classifier.
- Tone, length and avoided-topic preferences reach the Rust composer. Avoided
  literal topics are not raised from an old quote unless explicitly present in
  the new words. Unknown dates stay unknown; source originals are not changed.

## Optional voice

Fresh local profiles select the pinned SmolLM2 135M Q4_0 voice (77,571,936 bytes,
revision `980b4318b34b2f20e60c89d8f8a98283ec83cbd6`). After the small Rust core is
ready, model preparation starts in the background. Save-Data, explicit hosted
choices, explicit larger-model choices, and the stop control are respected.
Qwen, DeepSeek and custom GGUF choices remain available.

The tiny model chooses a phrasing style from a small enum. It cannot invent,
rewrite or choose memory facts, tags, quotes, IDs or receipts. Style preparation
runs separately from the turn and has a 1.2-second deadline; later turns can use
an already prepared style synchronously. It never replaces a displayed reply or
writes a second memory. Custom tone/length takes precedence. This deliberately
does not claim unrestricted generative chat from a 135M model.

Hosted AI remains an explicit provider choice. Its quota and zero-cost guards
are unchanged. Existing hosted users can select **Use instant quote mode** to
switch locally without a model download. Automatic localhost probing and Chrome
Nano were not added as universal phone features: local network access can need
permission/CORS configuration, and Chrome's Prompt API does not support iOS.

## Building and verification

Install Rust with `wasm32-unknown-unknown`, then `npm install` in `app/`.
`npm run build:core` uses pinned wasm-pack 0.15.1. Normal build, test and check
scripts regenerate the local WASM package. Model files are not bundled into the
app or downloaded by the build.

The real compiled WASM is exercised by `web-instant-memory.test.ts`, through
the real browser owner with isolated fake IndexedDB. Tests cover exact Mia
recall, an actual linked receipt and Undo, no network, no invented panic attack,
unrelated concerts/debt, explicit endings, off-record and health consent, and
a voice that never finishes without blocking the turn. Native core tests also
compile the same Rust source. Real target Safari verification remains separate
from those automated tests and desktop responsive checks.

Sources: [model metadata](https://huggingface.co/Mungert/SmolLM2-135M-Instruct-GGUF/tree/980b4318b34b2f20e60c89d8f8a98283ec83cbd6),
[Chrome Prompt API requirements](https://developer.chrome.com/docs/ai/prompt-api),
[Chrome local-network access](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access).

## Observed release check

Published build: `414e460e.stara-companion.pages.dev`, also served from the
canonical `stara-companion.pages.dev/?v=instant-rust-1`. The canonical HTML and
hashed WASM returned HTTP 200; WASM used `application/wasm`. Final core size:
182,419 bytes. Production paid checkout remains gated pending the founder's
actual phone check.

In a fresh isolated Chrome origin at 390×844, actual UI messages saved Mia's
original statement and recalled it in a new chat, exposed a real linked `eff-`
receipt, and completed Undo. The heart remained visible. Returning from
Connections through Talk to Stara left document scroll at 0 and the input at
728–784px within an 844px viewport, with 16px input text. This was desktop
responsive testing, not Safari or a real OS keyboard test.

After reloading the final nonblocking build, a new Nadia statement had a visible
quote reply 1,119ms after the automated Send click. This includes browser-control
overhead and is one observation, not inference timing or a universal guarantee.

The complete web suite passed 869 tests before the last bounded voice/control
refinements (one documented expected failure and two opt-in skips). The final
focused run passed 16 tests, including a prepared voice that never answers
without blocking the Rust turn and actual WASM customization checks. Native
salience-core passed all 116 tests. Final Svelte/TypeScript checks had zero errors
and zero warnings; the production build succeeded.
