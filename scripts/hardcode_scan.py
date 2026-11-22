#!/usr/bin/env python3
"""
hardcode_scan.py — strict zero-cheating / zero-hardcoding gate for salience-pro.

Fails (exit 1) if non-test engine or app code under crates/, app/src/, or app/functions/
carries ANY of the following:
  1. Retired benchmark-leaking or hardcoded-bridge symbol names
  2. Benchmark / dataset names in string literals
  3. Hardcoded user / local filesystem paths
  4. Hardcoded demo / story / scenario phrases
  5. Open-class word-literal arrays, Vec/Set/Map initializers (>= 8 words)
  6. Space/comma-delimited '.split(...)' word-list strings (>= 8 words)
  7. Single-line or multi-line regex alternations with >= 8 word literals
  8. Rust 'matches!(...)' / 'match' string-literal alternations or chained
     '.includes/.contains/===/==' word checks (>= 6 words)
  9. Tampered or missing pinned compiled FST lexicon binaries (SHA-256 check)

Allowed ONLY when strictly grammatical closed-class (pronouns, stopwords,
conjunctions, negation, modals, months/weekdays) OR explicitly justified by an
audited 'hardcode-scan: closed-class' / 'hardcode-scan: protocol' comment.
"""

import hashlib
import os
import re
import sys

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT_DIR)

CUSTOM_ROOT = os.environ.get("HARDCODE_SCAN_ROOT")
if CUSTOM_ROOT:
    SCAN_ROOTS = [(CUSTOM_ROOT, (".rs", ".ts", ".svelte"))]
else:
    SCAN_ROOTS = [
        ("crates", (".rs",)),
        ("app/src", (".ts", ".svelte")),
        ("app/functions", (".ts",)),
    ]

SKIP_DIRS = (
    "/tests/",
    "/benches/",
    "/target/",
    "/examples/",
    "/instant-core/",
    "/node_modules/",
    "/dist/",
    "/build/",
    "/data/wordnet-3.1/",
    "/data/conceptnet-5.7/",
    "/data/roget/",
    "/data/geonames/",
    "/data/lexicon/",
)
SKIP_PATHS = set()

findings = []
annotations = []


def add(path: str, line: int, what: str) -> None:
    findings.append(f"{path}:{line}: {what}")


# 1. Retired benchmark-leaking or hardcoded-bridge names (must never return).
RETIRED = [
    "PREF_MARKERS",
    "HYPERNYM_LATTICE",
    "HARD_CONSTRAINT_MARKERS",
    "BLIP_STOPLIST",
    "FAILURE_MARKERS",
    "TASK_UNDER_RULES_CUES",
    "MULTI_HOP_CUES",
    "FIX_MARKERS",
    "SENSITIVE_TOPICS",
    "LESSON_TAGS",
    "rsbCognitiveBridgeIds",
]
retired_re = re.compile(r"\b(" + "|".join(RETIRED) + r")\b")

# 2. Benchmark / dataset names in string literals.
BENCH_re = re.compile(r"\b(LoCoMo|locomo|LongMemEval|longmemeval|BEAM|NoLiMa|nolima)\b")

# 3. Hardcoded user / local OS paths.
PATH_re = re.compile(r'["\'](/Users/[^"\']*|/home/[a-z][^"\']*|C:[\\/]+Users[^"\']*)["\']')
QUOTED_FRAME = "/.cargo/registry/src/"

# 4. Banned hardcoded demo / story / scenario phrases in engine or app code.
DEMO_PHRASE_re = re.compile(
    r"(?:"
    r"freezing\s+garage|pasta\s+bowls|licensing\s+board|vibrate\s+alarm|"
    r"stiff\s+on\s+the\s+keys|first\s+paying\s+customer|landed\s+our\s+first|"
    r"hands\s+are\s+shaking|staring\s+at\s+the\s+ceiling|ramen\s+every\s+night|"
    r"check\s+my\s+dad|quiet\s+kitchen|eating\s+alone|woke\s+up\s+before|"
    r"opened\s+the\s+blinds|cooked\s+real\s+breakfast|chest\s+is\s+tight|"
    r"tight\s+chest|unopened\s+envelope|shoved\s+it\s+under|sump\s+pump|"
    r"breaker\s+14|bangkok\s+garden|fruit\s+bowl|satay\s+has\s+peanuts|"
    r"2:30\s*am|waking\s+the\s+house|dinner\s+wrapped\s+up|dinner\s+bowls"
    r")",
    re.IGNORECASE,
)

# 5. Word literals and strict closed-class grammatical constant whitelist.
WORD_LIT = re.compile(r'["\']([a-z][a-z\'\u2019-]{1,30})["\']')
ALLOWED_CONSTS = {
    "STOPWORDS",
    "STOP",
    "CLOSED_CLASS_WORDS",
    "PRONOUNS",
    "MONTHS",
    "WEEKDAYS",
    "DETERMINERS",
    "QUESTION_WORDS",
    "NEGATIONS",
    "MODALS",
    "ORDINALS",
    "TEMPORAL_PREPOSITIONS",
    "FUNCTION_WORDS",
}
ALLOW_RE = re.compile(r"hardcode-scan:\s*(closed-class|protocol)\s*[:(]?\s*\S+")
MIN_ARRAY_WORDS = 8
MIN_MATCHES_WORDS = 6


def is_test_file(p: str) -> bool:
    return (
        p.endswith("_tests.rs")
        or p.endswith("/tests.rs")
        or p.endswith(".test.ts")
        or p.endswith(".spec.ts")
        or "/tests/" in p
        or "/__tests__/" in p
    )


def strip_comment(line: str) -> str:
    s = line.strip()
    if s.startswith("//") or s.startswith("*") or s.startswith("/*") or s.startswith("<!--"):
        return ""
    if "://" in line:
        idx = line.find("//")
        while idx != -1 and idx > 0 and line[idx - 1] == ":":
            idx = line.find("//", idx + 2)
        return line[:idx] if idx != -1 else line
    return line.split("//")[0]


def find_rust_test_cutoff(lines: list[str]) -> int:
    for i, l in enumerate(lines):
        if re.match(r"\s*#\[cfg\(test\)\]\s*$", l) and i + 1 < len(lines) and re.match(r"\s*mod ", lines[i + 1]):
            return i
    return len(lines)


def scan_file(p: str, ext: str) -> None:
    is_rs = ext == ".rs"
    lines = open(p, encoding="utf-8", errors="replace").read().split("\n")
    end = find_rust_test_cutoff(lines) if is_rs else len(lines)
    body = lines[:end]

    for i, raw_line in enumerate(body, 1):
        if ALLOW_RE.search(raw_line):
            annotations.append(f"{p}:{i}: {raw_line.strip()}")

        code = strip_comment(raw_line)
        prev = body[i - 2] if i >= 2 else ""
        line_allowed = bool(ALLOW_RE.search(prev)) or bool(ALLOW_RE.search(raw_line))
        if not code:
            continue

        rm_ret = retired_re.search(code)
        if rm_ret:
            add(p, i, f"retired list/helper name: {rm_ret.group(1)}")

        rm_bench = BENCH_re.search(code)
        if rm_bench and ('"' in code or "'" in code or "`" in code):
            add(p, i, f"benchmark name in string: {rm_bench.group(1)}")

        rm_path = PATH_re.search(code)
        if rm_path and QUOTED_FRAME not in rm_path.group(1):
            add(p, i, f"hardcoded user path: {rm_path.group(1)}")

        rm_demo = DEMO_PHRASE_re.search(code)
        if rm_demo:
            add(p, i, f"hardcoded demo/story phrase: {rm_demo.group(0)}")

        if line_allowed:
            continue

        # 6. Space/comma split word-list strings: "...".split(" ") / .split_whitespace()
        for sm in re.finditer(r'(?:const|static|let)?\s*([A-Za-z_][A-Za-z0-9_]*)?\s*=?\s*["\']([a-z][a-z\s,|;\'’-]{20,})["\']\s*\.\s*(?:split|split_whitespace|split_ascii_whitespace)\b', code):
            const_name = sm.group(1)
            if const_name and const_name in ALLOWED_CONSTS:
                continue
            toks = [t for t in re.split(r"[\s,|;]+", sm.group(2).strip()) if len(t) >= 2]
            if len(toks) >= MIN_ARRAY_WORDS:
                add(p, i, f".split() word list of {len(toks)} words ({const_name or 'inline'}): {', '.join(toks[:6])} ...")

        # 7a. Inline JS/TS/Rust regex alternation groups (including nested/complex regexes)
        for reg_m in re.finditer(r"/(?:\\.|[^/\n])+/|new\s+RegExp\((?:[^()\n]|\([^()\n]*\))+\)", code):
            pat = reg_m.group(0)
            if "|" not in pat:
                continue
            alts = [a.strip() for a in pat.split("|")]
            word_alts = [
                re.sub(r"[^a-z]", "", a.lower())
                for a in alts
                if re.search(r"[a-z]{3,}", a.lower())
            ]
            word_alts = [w for w in word_alts if len(w) >= 3]
            if len(word_alts) >= MIN_ARRAY_WORDS:
                add(p, i, f"regex alternation of {len(word_alts)} word literals: {', '.join(word_alts[:6])} ...")

        # 7b. Single-line Rust/TS string alternation inside (...) >= MIN_ARRAY_WORDS
        for reg_m in re.finditer(r"(?:\(\?:|\()([^()\n]{20,})\)", code):
            pat = reg_m.group(1)
            if "|" not in pat:
                continue
            alts = [a.strip() for a in pat.split("|")]
            word_alts = [
                re.sub(r"[^a-z]", "", a.lower())
                for a in alts
                if re.search(r"[a-z]{3,}", a.lower())
            ]
            word_alts = [w for w in word_alts if len(w) >= 3]
            if len(word_alts) >= MIN_ARRAY_WORDS:
                add(p, i, f"grouped alternation of {len(word_alts)} word literals: {', '.join(word_alts[:6])} ...")

        # 8a. Chained .includes("...") / .contains("...") / === "..." word checks on one line (ignoring typeof/kind checks)
        chain_words = [
            w for w in re.findall(r'(?:\.(?:includes|contains|ends_with|starts_with)\(\s*|===?\s*|!==?\s*)["\']([a-z][a-z\s-]{2,24})["\']', code)
            if w not in {"string", "number", "boolean", "object", "undefined", "function", "symbol", "bigint"}
        ]
        if len(chain_words) >= MIN_MATCHES_WORDS:
            add(p, i, f"chained string-literal checks ({len(chain_words)} literals): {', '.join(chain_words[:6])} ...")

    # Multi-line structural checks:
    # 5b. Arrays / vec! / Set / Map containing >= MIN_ARRAY_WORDS lowercase word literals
    i = 0
    while i < len(body):
        l = body[i]
        code = strip_comment(l)
        m = (
            re.search(r"(?:const|static|let)\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?::[^=]+)?=\s*(?:new\s+(?:Set|Map)\s*\(\s*|vec!|Vec::from\(\s*|HashSet::from\(\s*|BTreeSet::from\(\s*)?&?\[", code)
            or re.search(r"(?:=|\(|return|new\s+Set\(|vec!|from\()\s*&?\[\s*$|&?\[\s*[\"'][a-z]|matches!\s*\(", code)
        )
        if not m:
            i += 1
            continue

        name = m.group(1) if m.lastindex else None
        is_matches_macro = "matches!" in m.group(0)
        open_ch, close_ch = ("(", ")") if is_matches_macro else ("[", "]")

        start_pos = code.find(open_ch, m.start())
        if name and not is_matches_macro:
            eq_pos = code.find("=", m.start())
            if eq_pos != -1:
                start_pos = code.find("[", eq_pos)
        if start_pos == -1:
            i += 1
            continue

        depth = 0
        j = i
        found_words = []
        while j < len(body):
            c = strip_comment(body[j])
            seg = c[start_pos:] if j == i else c
            found_words += WORD_LIT.findall(seg)
            depth += seg.count(open_ch) - seg.count(close_ch)
            if depth <= 0:
                break
            j += 1

        prev = body[i - 1] if i > 0 else ""
        allowed = (name in ALLOWED_CONSTS) or bool(ALLOW_RE.search(prev)) or bool(ALLOW_RE.search(l))
        threshold = MIN_MATCHES_WORDS if is_matches_macro else MIN_ARRAY_WORDS
        if len(found_words) >= threshold and not allowed:
            label = "matches! macro" if is_matches_macro else (name or "inline")
            add(p, i + 1, f"open-class word list of {len(found_words)} literals ({label}): {', '.join(found_words[:6])} ...")
        i = max(j, i) + 1


for scan_root, exts in SCAN_ROOTS:
    if not os.path.exists(scan_root):
        continue
    for root, _, files in os.walk(scan_root):
        root_norm = root.replace("\\", "/") + "/"
        if any(s in root_norm for s in SKIP_DIRS):
            continue
        for f in sorted(files):
            ext = os.path.splitext(f)[1]
            if ext not in exts:
                continue
            p = os.path.join(root, f).replace("\\", "/")
            if p in SKIP_PATHS or is_test_file(p):
                continue
            scan_file(p, ext)

if findings:
    print(f"hardcode_scan: FAIL ({len(findings)} findings)")
    for x in findings:
        print("  " + x)
    if annotations:
        print(f"  ({len(annotations)} explicit hardcode-scan annotations present)")
    sys.exit(1)

# 9. Cryptographic SHA-256 verification of compiled human-curated FST lexicon
#    (built solely from Princeton WordNet 3.1 + ConceptNet 5.7 + Roget 1911).
PINNED_RESOURCES = [
    ("app/public/data/stara-lexicon-v2.bin", "Compiled WordNet 3.1 + ConceptNet 5.7 + Roget 1911 FST", "24a1765b94540d2fc61a866d24031df7cb23f3ac743a68e6597043035b5184b3"),
    ("app/public/data/stara-lexicon-v2.bin.gz", "Gzipped FST Lexicon v2", "15395c11ee486d81dbb6a3b66f96f80f7ad356790439555fa26a5972088fdf0a"),
]
if not CUSTOM_ROOT:
    bad_hashes = []
    for rel_p, label, expected in PINNED_RESOURCES:
        if not os.path.exists(rel_p):
            bad_hashes.append(f"{rel_p}: MISSING ({label})")
            continue
        got = hashlib.sha256(open(rel_p, "rb").read()).hexdigest()
        if got != expected:
            bad_hashes.append(f"{rel_p}: sha256 mismatch (got {got}, expected {expected})")
    if bad_hashes:
        print("hardcode_scan: FAIL (pinned lexicon checksum verification failed)")
        for b in bad_hashes:
            print("  " + b)
        sys.exit(1)

print("hardcode_scan: OK (0 hand-typed open-class lists, 0 demo phrases, 0 benchmark conditions, 0 user paths)")
if annotations:
    print(f"  explicit hardcode-scan allowlist annotations ({len(annotations)}):")
    for a in annotations:
        print(f"    - {a}")
if not CUSTOM_ROOT:
    print("  verified pinned lexical resources (all sha256 match):")
    for rel_p, label, expected in PINNED_RESOURCES:
        print(f"    - {rel_p} ({label}, sha256 {expected[:12]}...)")
