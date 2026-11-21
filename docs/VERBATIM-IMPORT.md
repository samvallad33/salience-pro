# Local verbatim import: implemented boundaries

The default Import screen is `WebImport.svelte` on both the website and Tauri.
It does not call an LLM. Native AI-assisted extraction remains a separately
labelled optional flow; its proposed memories are not described as verbatim.

## Two independent layers

1. **Original file vault.** `vault.ts`/`vault-worker.ts` stream-copy the selected
   file into OPFS and compute its BLAKE3 fingerprint. Import job metadata is
   committed only after the copy succeeds. The application exposes read,
   download and verification actions, not editing or replacement of an existing
   source ID. The original ZIP/JSON/Markdown/HTML/text file retains every byte,
   including assistant messages, abandoned branches, markup, whitespace and
   credentials. A failed index never changes that original.
2. **Reviewable source index.** A dedicated worker incrementally validates JSON
   and captures one conversation/memory record at a time, or streams literal
   note text. This is a balanced-record JSON parser, not a line-by-line JSON
   parser. ZIP inflation also runs in the worker. IndexedDB holds individually
   keyed excerpts, job metadata and review state, not the full original Blob.
   The `files` object store remains only as a read fallback for earlier local
   development jobs; new originals go to OPFS.

No raw history is replaced by an AI summary. Chat index pages include human
text on the selected ChatGPT branch or human Claude messages. Separate original
text parts are not joined with invented separators. Literal note markup and
front matter remain literal in index quotes. Other material is still available
in the unchanged original file.

## Exactness and dates

- Excerpts are at most 900 UTF-16 code units and avoid splitting surrogate pairs.
  Concatenating chunks belonging to an original text part reproduces that part.
  Whitespace and credential-shaped text are not scrubbed in this flow.
- `sourcePart` identifies the original logical message/text part or note file;
  `charOffset` is an offset within that decoded part. It is **not** a byte offset
  into a compressed ZIP. Original serialized bytes are verified separately by
  the vault fingerprint.
- Staged rows retain the exact original timestamp string/number where bounded,
  plus a normalized ISO date for ordering. File modification time is never used
  as an invented conversation date. Unknown original dates stay unknown.
- Markdown uses explicit creation/date front matter. Small single-note HTML
  files can use explicit `data-created-at`. Ambiguous multi-article HTML, or HTML
  whose structure exceeds the small metadata prefix, is indexed with unknown
  source time rather than assigning one note's timestamp to unrelated text.
  All timestamp characters remain in the raw original.
- The native import API currently accepts a calendar date. Its active index
  therefore has day-level import date precision; the full original timestamp
  remains in the vault/staged source record.
- Imported quotes bypass the companion's display-only pronoun/name rewriting.

## Durable review and bounded commits

Jobs, independently keyed excerpts, selection flags and checkpoint positions
survive closing/reopening the Import dialog or reloading. Re-reading a paused
source deduplicates staged records and retains selections. Review pages show up
to 25 matches, scanning at most 1,000 source rows per search page. Users can
continue through a large archive without loading all rows into the UI.

Active memory receives only explicitly selected excerpts. Automatic source/
import tags describe provenance; person/place/constraint labels are not invented
by an LLM. Additional identity tags are entered and reviewed by the person.

Browser commits are at most 25 selected excerpts per transaction. Deterministic
source keys plus an owner-state checkpoint make retries idempotent, including
the crash window between committing active memory and updating the staging job.
The archive and uncommitted selections remain intact when a limit blocks a batch.
Native commits use deterministic `archive:<source hash>` keys and the existing
kernel's idempotent import API. A crash after a native save but before updating
the frontend checkpoint retries those keys; it does not claim an atomic
transaction spanning the native store and IndexedDB.

## Explicit capacity and rollback boundaries

- Source and expanded-index safety limits: 512 MiB per selected file / expanded
  data stream, a bounded conversation-record token budget, and 250,000 staged
  excerpts per job. The source is already in the vault if indexing reaches its
  own limit; it can still be downloaded unchanged.
- Browser Free holds 25 active memories. The current browser index additionally
  caps active imported excerpts at 1,000, including on Pro. The large source
  index is separate. The existing owner store still hydrates/rewrites one state
  Blob, so this implementation does not claim a scalable multi-year active
  salience database.
- Browser rollback appends one batch invalidation journal event and removes
  that batch from active retrieval/UI. It does not delete its source file,
  source-index rows, old memory records, or receipts. Restoration appends a new
  event and must fit current capacity. It does not rewind unrelated later chats.
- Tauri's current kernel does not offer reversible whole-batch invalidation.
  The UI says so and does not simulate rollback with irreversible suppression.
- Browser storage is subject to quota, clearing and eviction. This is not a
  guarantee of permanent or forever-reversible retention. Keep external copies
  of the original exports. Source files and review selections are separate
  downloads; the normal personal-copy JSON includes their inventory/fingerprints
  and does not pretend it embeds every original archive.
- Browser importance scores are not represented as Strata, FSRS-6 or signed
  native receipts. The raw-file BLAKE3 fingerprint and browser append-only
  journal are the mechanisms actually implemented here.

## Privacy and offline operation

Archive selection requires an explicit local-storage/health-information choice.
Adding selected excerpts also enables the health-memory preference, as disclosed
in that choice. No archive text is uploaded during vault copy, indexing, review
or commit. Later, deliberately choosing hosted chat can send relevant selected
active-memory excerpts to that provider, as the chat privacy disclosure says.

The UI prepares the vault/hash worker and archive reader assets for offline use.
An import can run offline after those app assets are available. This is not a
claim that a first-ever visit downloads its app assets without a network.

## Validation status

`tests/web-import.test.ts` covers incremental record parsing, exact source parts
and offsets, note dates, incomplete files, active Stara-copy records, stage/review
deduplication, failed vault copy before job commit, concurrent checkpoint retry,
Free capacity, and batch invalidation/restoration. The synthetic-history and
semantic-golden test agents provide additional stress/recall coverage. Parent
agent owns the final serial check/test/build run and real device validation.

### Fictional multi-year evaluation, 2026-11-05

The downloadable `app/public/test-data/synthetic-history-50000.zip` contains
50,000 fictional human messages and 50,000 fictional assistant replies in 1,563
ChatGPT conversations, spanning 2019–2026. Its manifest and 40 handwritten
semantic cases are beside it. This fixture is never imported automatically and
contains no real person's history.

The opt-in stress run passed all six tests. It staged 50,000 original excerpts
in 35,752 ms and completed exact-text hashing, pagination, replay and selection
checks in 39,142 ms. The concatenated original-human-text BLAKE3 digest is
`a5917c75e504a1560d1158ed9879dccad2b39790957a29c5717c1f4106ccb41b`.
These are Node/fake-indexedDB timings, not Safari performance measurements.
Run with `STARA_HISTORY_STRESS=1` and `vitest run tests/synthetic-history.test.ts`.

The real owner context-capture suite checks original records and context bounds
before deliberately aborting inference. It found the original 2019 Mia fear
within the top four candidates among 50,000 records. The independent golden
records have handwritten truth tags: the test does not demonstrate automatic
tagging of an arbitrary export or correct model replies. Automatic work/personal
chat isolation remains one explicit expected failure; manual batch quarantine
is available. The complete web suite currently reports 812 passing checks, one
expected failure and two opt-in skips; the separate stress run above was enabled.

Browser UI inspection confirmed the import reader initializes and the Qwen,
DeepSeek distill and custom GGUF choices appear. Actual browser file selection
was blocked by Chrome extension file-access configuration, so the browser OPFS
end-to-end import and phone performance checks remain pending. The automatic
vault tests cover incremental hashing, exact Unicode/CRLF bytes, verification
failure after modification and refusal to overwrite an existing source.

For a manual test, use a separate browser profile or isolated preview origin.
Download the fictional ZIP, import it, search for `jump scares`, select the
original Mia excerpt and review `person:Mia, condition:easily-frightened` as
its labels. Then ask: `Taking Mia to the big haunted house for Halloween on
Saturday!`. Evaluate the actual reply and receipt; a candidate-selection pass
does not justify displaying a fabricated gold event. Roll back the test batch
afterward; its original archive must still be available.
