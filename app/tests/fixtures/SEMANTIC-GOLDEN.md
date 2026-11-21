# Fictional history evaluation

`fictional-life-golden.json` contains 45 handwritten fictional source records and
40 cases across 2019–2026. Stable `mem-` handles identify index records;
`syn-anchor-*` handles identify exact source messages. The fixture is generated
from the equally handwritten rows in `write-fictional-life-golden.mjs`.

The deterministic test seeds a fresh fake IndexedDB per case and calls the real
browser owner's prompt assembly. It captures the actual selected context, then
aborts before inference. It checks source fidelity, budget, candidate IDs and
absence of writes. It never supplies a fake successful model reply.

`expectedRecall` describes the desired future **real model** decision. Those
gold/none/clarify decisions are not proved by the selection test. In particular,
unrelated prompts may have candidate context but must not produce a gold event
unless a genuinely relevant memory changes the answer. That needs an actual
model run, with the output and linked receipts inspected independently.

Cases marked `expectedFailure` assert desired exclusions for currently missing
per-chat work/personal isolation. Explicit dated endings are normal passing
requirements; no ending is inferred from a later allergy alone. Vitest's
`it.fails` keeps these gaps visible and reports an unexpected pass when the
feature lands, so the marker must then be removed.

An allergy can override an old food preference for safety without erasing that
historical preference. An explicit later `ends:*` record is different: its real
source date and person scope must determine which older fact is retired.

Run selection tests with:

    npm exec vitest run tests/semantic-golden-retrieval.test.ts -- --maxWorkers=1

No production history, model weights, API key, live inference quota, payment, or
real personal data is used by this test.
