# Mobile inference investigation — 2026-11-05

The later user-authorized immediate quote architecture is documented in
[Instant local mode](INSTANT-LOCAL-MODE.md). It removes 1.5B initialization from
the chat path; it does not claim that the failed 1.5B Safari loader was repaired.

Status: Qwen 1.5B has **not** passed on the founder's iPhone. The last two actual
reports were a GPU-opening failure followed by a CPU hang, and another opening
failure after about a minute. A desktop viewport simulation cannot certify this.

## What the implementation actually does

The production model path is Wllama 3.8.1 / llama.cpp, not WebLLM. It downloads
the official Qwen 2.5 1.5B Q4_K_M GGUF: **1,117,320,736 bytes**. Download size
does not establish peak RAM, GPU memory, startup time, or generation speed.
DeepSeek uses the same runtime, so its similar failure does not isolate a model
weight or prompt problem. Earlier claims of universal two-second startup and
sub-1.2GB RAM were unsupported.

On November 5 the canonical Pages site returned HTTP 200 with actual response
headers COOP `same-origin` and COEP `require-corp`. The self-hosted Safari compat
WASM and Vite `?raw` worker imports match the upstream instructions. Changing
these headers or downloading another model is not justified by that evidence.

## Primary-source findings

1. **Safari has a distinct runtime path.** Wllama requires JSPI and Memory64 for
   its main build; its Safari compat build uses Asyncify and is explicitly
   slower. Our installed SDK selects compat automatically. Its async file-read
   path is already enabled for compat, so assuming that every GPU load holds a
   complete extra HeapFS copy would be incorrect for this version.
   [Wllama compat](https://github.com/ngxson/wllama/blob/master/compat/README.md),
   [file access implementation](https://github.com/ngxson/wllama/blob/master/README-dev.md).

2. **The opening failure was hidden by our integration.** The installed SDK
   assigns `worker.onerror = logger.error`; that handler does not itself reject
   the pending load task. Our logger discarded every error and disabled native
   logs. An uncaught worker error could therefore become a generic deadline
   failure. The new bridge rejects opening immediately on an error reported by
   that logger, terminates the worker, and classifies only fixed fault codes.
   This fixes error propagation, not an unobserved iPhone memory failure.
   [Upstream worker source](https://github.com/ngxson/wllama/blob/master/src/worker.ts).

3. **WebGPU presence is insufficient.** WebKit's llama.cpp backend discussion
   describes an iOS queue stall with no surfaced device error and recommends
   constrained command-buffer submission. This is a backend scheduling issue;
   our prompt `n_batch` value is not the same thing as a WebGPU command buffer.
   Treating a lower prompt batch as proof of a scheduling fix is unjustified.
   [WebKit bug 311598](https://bugs.webkit.org/show_bug.cgi?id=311598).

4. **WebLLM is a candidate to benchmark, not an automatic fix.** Its current
   Qwen 1.5B q4f16 record estimates **1629.75 MB VRAM** at context 4096. Its 0.5B
   record estimates 944.62 MB. The project also has an iOS large-model crash
   report attributed by a maintainer to probable memory exhaustion. We have not
   measured WebLLM on this phone, and have not added another runtime or download.
   [Official model records](https://github.com/mlc-ai/web-llm/blob/main/src/config.ts),
   [maintainer discussion](https://github.com/mlc-ai/web-llm/issues/753).

5. **Splitting is a packaging option.** Wllama recommends GGUF shards no larger
   than 512MB to reduce some memory problems and permit parallel downloads.
   This does not shrink total weights or prove that the runtime fits a phone.
   Rehosting the same weights as verified shards would require a real test of
   cold load, cached reload, and a full structured memory turn. No custom
   rehosting has been introduced.
   [Official preparation guidance](https://github.com/ngxson/wllama#prepare-your-model).

6. **A hosted first visit avoids the phone model requirement.** The existing
   Cloudflare Free AI allocation is 10,000 neurons/day, shared by the account.
   Free-plan overage fails; paid overage requires the Paid plan. Our endpoint
   also retains its 15-per-connection and 64-global request caps. Today's live
   test hit the connection cap before inference. This supports a capped beta,
   not a claim of unlimited fast service for everyone. Hosted selection sends
   the current prompt and picked relevant memories to Cloudflare; it must stay
   an explicit privacy choice for existing local users.
   [Cloudflare pricing and limits](https://developers.cloudflare.com/workers-ai/platform/pricing/).

## Diagnostic change

The runtime now requires validation of an actual 13-byte Memory64 module before
selecting the main build. If the SDK selects main but module validation fails,
our instance selects its existing self-hosted compat assets. This does not
modify global WebAssembly APIs, change models, or infer support from a browser
name. It addresses a concrete feature-detection gap in the installed SDK; the
founder's phone has not yet supplied feature results, so it is not claimed as
the confirmed cause of that phone's failure.

The loader also records bounded, local technical facts: chosen runtime build,
actual Memory64 module validation, JSPI/shared-memory availability, GPU/f16
availability, startup stage/timing, and classified fault codes. Raw native logs,
messages, memories, model filenames, URLs and stack traces are excluded. The
report is held in this tab and copied only when the user presses Copy. Nothing
is sent automatically. Browser memory exhaustion that kills the entire page
may still prevent an in-page report; it is not detectable reliably as free RAM
from ordinary JavaScript.

No new model, provider default, cache deletion, quota reset, billing upgrade,
or forced Safari setting is part of this diagnostic change.

## Decision for launch

For a first visit without a large download, the concrete architecture is Pages
for the complete visual UI, the local memory owner for storage/retrieval/receipts,
and the existing bounded hosted endpoint for text generation after consent.
Local Qwen remains an explicit offline option, with its actual device support
documented after measurement. This is an engineering recommendation, not an
implemented change to the founder's requested Qwen 1.5B default.

For local-only operation, the next evidence must be the actual failing startup
stage/code or device logs. Model/runtime migration needs a real Safari pass;
another desktop unit-test pass alone cannot establish that it works on iPhone.

An additional configuration discrepancy remains: the current hosted code uses
`@cf/meta/llama-3.1-8b-fast-v2`, which was absent from the authenticated Wrangler
catalog read on November 5. That read listed `llama-3.1-8b-instruct-fp8` instead.
An earlier successful hosted response means catalog absence alone does not prove
the alias is broken. No model alias was changed without an inference check.
