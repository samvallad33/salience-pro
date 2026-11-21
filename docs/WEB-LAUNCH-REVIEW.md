# Web launch review — 2026-11-05

> Model selection update: the current default is Qwen3 0.6B (397 MB), thinking
> off, with real generation and explicit quote tools only. Older model and
> quote-default observations below are historical. See
> [current validation](QWEN3-STRATA-VALIDATION.md).

The requested frontend and backend architecture reviews were performed by two
separate agents. The parent implemented model/runtime and delivery changes and
performed the web research and actual browser checks. This is a review of the
current web runtime and its native integration boundaries, not a claim that
every line of the unused native application or supplier dependencies was audited.

The founder's latest iPhone 1.5B opening test still failed. The current source
adds actual Memory64 module validation and immediate worker-error propagation;
these fixes have not yet passed on that phone. See
[the focused primary-source investigation](MOBILE-INFERENCE-RESEARCH.md).
The subsequent immediate local quote path is implemented in a shared portable
Rust module. Read [Instant local mode](INSTANT-LOCAL-MODE.md) for the current
default and its explicit boundaries; the earlier Qwen-default review below is
historical, not a claim that model preparation still gates a local turn.

```mermaid
flowchart LR
  UI[Svelte UI and original particle field] --> Browser[Browser memory owner]
  Browser --> DB[IndexedDB memories, versions and receipts]
  Browser --> Qwen[Default: Qwen2.5 1.5B in worker]
  Qwen --> OPFS[Cached official GGUF in browser storage]
  Browser -->|Only when hosted is selected| API[Pages /api/generate]
  API --> Limits[D1 daily quota counters]
  API --> AI[Cloudflare free AI allowance]
  Browser --> Polar[Public Polar license validation]
```

The web build does not invoke Rust salience-core or produce native signed
Strata/FSRS receipts. Its real browser records and importance changes are labeled
accordingly. The root native launcher is not a public /api/turn service.

## Implemented fixes

- Qwen2.5 1.5B is the default for new visitors. Explicit hosted choices remain
  explicit. The official pinned Q4_K_M file is 1,117,320,736 bytes (1.12 GB),
  revision `91cad51170dc346986eccefdc2dd33a9da36ead9`.
- The heavy runtime is imported only when needed. Model downloads stream into
  the library's browser cache; warm loads reuse that cache. Hashed app assets
  use immutable HTTP caching and cache-first service-worker delivery. API and
  license configuration are never cached by the service worker.
- Eligible hardware can use GPU offload. Desktop GPU-load failures retry on CPU
  using cached weights. Large phone models stop with explicit choices after GPU
  failure; CPU fallback requires a deliberate choice. Native warmup is disabled.
  Local dev
  and production preview now use the same isolation headers as Pages, so CPU
  threading can be tested under equivalent conditions.
- Unprovided capitalized names in generated memory summaries cause the original
  user wording to be retained instead. Tag syntax is normalized and checked.
  This guards the observed invented-name failure; it is not a general proof of
  model factual accuracy or relevance.
- Download and streamed generation watchdogs reset on actual progress. Cancel
  releases a stalled worker and leaves saved memories unchanged. Partial,
  token-limited or invalid model replies do not become saved memory.
- Local prompt context is conservatively bounded for 4096 tokens; relevant
  older facts can be selected, and excessive input is rejected explicitly.
- Provider/privacy indicators synchronize before another message can be sent;
  changing providers during a request is refused.
- Corrections and tag edits preserve historical IDs, write real edit receipts,
  and retain meaningful Undo. Historical versions do not reappear as active
  memories. Journal events are immutable snapshots for new writes.
- Keep Chats Off no longer permits metadata actions to persist unsaved text.
  Motion and reply customization now reach their actual consumers.
- Local Free turns do not wait for billing. Billing configuration has a bounded
  timeout. Invalid hosted requests and quota-storage failures fail closed.
- WebGL resource restoration is handled without replacing memory IDs or the
  original heart geometry. The stable mobile page frame and keyboard tests remain.

## Actual performance evidence

An isolated Chrome browser profile loaded the actual official 1.5B model and
reported a successful one-word reply. First response: **80.0 seconds**; repeat
warm response: **4.9 seconds**. That development server lacked production's
isolation headers and the first structured memory turn hit its inactivity
watchdog without saving anything. These are measurements from an earlier local
CPU configuration, not a phone benchmark or a guarantee. The corrected production
preview reused cached weights and reported **CPU, 3 threads** after preparation;
the structured Mia turn still hit the inactivity watchdog before any memory was
saved. UI navigation remained responsive during inference. This low-end CPU
performance remains a release blocker; do not claim universal readiness.

The opt-in live hosted test returned its first reply, then the second request
was blocked by the existing per-connection daily free quota. It did not complete
the recall/Undo check. Its first generated summary invented an unprovided person;
the named-summary guard above and a dedicated regression test were added after
observing that failure. Production quota counters were not reset or bypassed.

## Build verification

The last complete automated suite passed **845 tests**, with one expected
failure (automatic work/personal chat isolation) and two opt-in skips. The
separately invoked live hosted test was quota-blocked
as described above. Two integrity fixtures now provide the names their mocked
summaries contain, so the named-summary guard is tested against grounded inputs.
Svelte/TypeScript diagnostics reported zero errors and
zero warnings. Production build and Pages deployment succeeded. The canonical
site returned HTTP 200 with COOP `same-origin`, COEP `require-corp`, and public
Pro configuration `available:false` after deployment.

The real Chrome archive stress check subsequently staged **50,000 human
excerpts** from the fictional multi-year ZIP, verified its BLAKE3 digest, found
a buried 2019 Mia source, committed reviewed tags and its original date/text,
rolled back the batch, and restored it in **124,034ms**. It exercised the actual
OPFS/worker/IndexedDB APIs through an isolated local harness; it did not certify
the native file picker or language-model quality. Result:
`app/public/test-data/browser-stress-result.json`.

## Remaining release checks

- Actual target iPhone/Safari keyboard behavior, 1.5B model memory pressure,
  cold startup, sustained latency and graphics responsiveness.
- The founder-only 100%-forever, single-use Polar discount was created. Its real
  checkout showed $0/month with no card, then refused a duplicate existing
  subscription. The existing valid founder license was activated in an isolated
  live preview, survived reload, and was removed from that test device. No charge
  or new subscription occurred. Production `POLAR_WEB_PRO_READY=false` remains
  intentional while the actual phone model path is still failing.
- Pre-fix historical journal entries may already contain digest drift; the new
  snapshot fix does not retroactively certify old entries as sealed.
- No guarantee of two-second loads, sub-1.2GB RAM, no heating or compatibility
  with every phone follows from the model's download size.

Research sources:

- [Official Qwen model file and hash](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/blob/main/qwen2.5-1.5b-instruct-q4_k_m.gguf)
- [Wllama browser/runtime/cache and split-model guidance](https://github.com/ngxson/wllama/blob/master/README.md)
- [Cloudflare Pages caching](https://developers.cloudflare.com/pages/configuration/serving-pages/)
- [Browser persistent-storage semantics](https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist)

Wllama recommends smaller parallel shards, but the official source currently
provides this model as one file. Rehosting a custom split was not introduced;
the deployment retains the existing free Pages service and official model source.
