# ? Vestige v7.1.0 Retrieval Engine (Zero-Vector, Deterministic IR)

Pulled directly from samvallad33/vestige tag 7.1.0 (commit 43eef4cceb89401a2c4b75c0197a4c5543ea1c8).

This is the world-#1 benchmark-winning retrieval engine (BEAM 100K 47.32% Sess@1 / 78.59% Sess@5, LoCoMo-10 77.80% Sess@1 / 94.25% Sess@5) with:
- Zero semantic embeddings / zero vector databases.
- Zero fuzzy hallucination.
- Exact-token BM25F + Allen temporal interval algebra + FSRS stability + Retroactive Salience Backfill.

## Directory Structure (148 Files Across 7 Stages)

1. query/ (12 files): Intent detection, conjunctive noun parsing, closed-class token filtering.
2. lexical/ (15 files): BM25F scoring, exact stemmers, compound splitting, pentad DFA.
3. index/ (6 files): High-speed inverted bitsets and arena memory buffers.
4. graph/ (25 files): Temporal interval graphs, causal lineage, and personalized PageRank (PPR).
5. ank/ (22 files): AT1-Q16 fixed-point math, FSRS memory decay curves, and Myerson PAV-ironing.
6. usion/ (11 files): Deterministic multi-stage score fusion and late margin swaps.
7. seating/ (23 files): Slot-0 gating, prompt context packing, and anti-false-positive boundaries.
8. 	ests/ (8 files): Complete golden evaluation and unit test suites.
