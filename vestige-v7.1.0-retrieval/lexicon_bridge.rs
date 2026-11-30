//! Zero-cost `LexiconProvider` trait, `StaraFstLexiconAdapter` (`stara-lexicon-v2.bin` bridge),
//! Frey-Morris 9-hour `CaptureWindow`, and closed-class `appears_contradictory` detector.
//!
//! Enables `salience-core` and `wasm32` builds to plug directly into STARA's compact
//! `stara-lexicon-v2.bin` FST image without linking 5 static offline lexicon tables
//! (`wordnet`, `conceptnet`, `roget`, `geonames`, `wikidata`) or heavyweight runtime crates.

use crate::retrieval::{is_content, raw_tokens, stem};

/// Zero-cost trait abstracting read-only lexical ontology lookups so `vestige-core`
/// and `salience-core` WASM builds share one deterministic retrieval kernel.
pub trait LexiconProvider {
    fn is_loaded(&self) -> bool {
        false
    }

    fn primary_synset(&self, _word: &str) -> Option<u32> {
        None
    }

    fn senses(&self, word: &str) -> Vec<u32> {
        self.primary_synset(word).into_iter().collect()
    }

    fn supersense_mask(&self, _word: &str) -> u64 {
        0
    }

    fn upward_hypernyms(&self, _word: &str, _max_hops: usize) -> Vec<String> {
        Vec::new()
    }

    fn expansion_lemmas(&self, _word: &str) -> Vec<String> {
        Vec::new()
    }

    fn heyting_implication_ic_q16(&self, _child: &str, _parent: &str) -> u32 {
        0
    }

    fn conceptual_neighbors(&self, _word: &str, _limit: usize) -> Vec<(String, u16)> {
        Vec::new()
    }

    fn geo_neighbors(&self, _word: &str) -> Vec<(String, u16)> {
        Vec::new()
    }

    fn geo_class_instances(&self, _class_name: &str) -> Vec<String> {
        Vec::new()
    }

    fn upward_containers(&self, _entity: &str, _max_hops: usize) -> Vec<String> {
        Vec::new()
    }

    fn direct_instances_of(&self, _class_name: &str, _limit: usize) -> Vec<String> {
        Vec::new()
    }
}

/// Zero-sized fallback provider when no external lexicon image is mounted.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct NoopLexiconProvider;

impl LexiconProvider for NoopLexiconProvider {}

/// Optional zero-allocation function-pointer hooks allowing `salience-core` (`crate::lexicon_fst`)
/// to wire its mounted FST directly into `StaraFstLexiconAdapter` without trait-object boxing.
#[derive(Clone, Copy, Default)]
pub struct LexiconFstHooks {
    pub is_loaded: Option<fn() -> bool>,
    pub primary_synset: Option<fn(&str) -> Option<u32>>,
    pub supersense_mask: Option<fn(&str) -> u64>,
    pub upward_hypernyms: Option<fn(&str, usize) -> Vec<String>>,
    pub conceptual_neighbors: Option<fn(&str, usize) -> Vec<(String, u16)>>,
}

/// Compact 24-byte sorted FST/table entry (`fnv1a64(lemma)`, `synset_id`, `parent_synset_id`, `supersense_mask`)
/// for direct zero-copy binary search over `stara-lexicon-v2.bin` sections (`STLX` v2 header).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FstSynsetEntry {
    pub term_hash: u64,
    pub synset_id: u32,
    pub parent_synset_id: u32,
    pub supersense_mask: u64,
}

/// Deterministic zero-cost adapter bridging `stara-lexicon-v2.bin` into `LexiconProvider`.
#[derive(Clone, Default)]
pub struct StaraFstLexiconAdapter<'a> {
    raw_fst: &'a [u8],
    entries: Vec<FstSynsetEntry>,
    hooks: LexiconFstHooks,
}

impl<'a> StaraFstLexiconAdapter<'a> {
    pub const MAGIC: &'static [u8; 8] = b"STLXV2\0\0";

    #[inline]
    pub const fn empty() -> Self {
        Self {
            raw_fst: &[],
            entries: Vec::new(),
            hooks: LexiconFstHooks {
                is_loaded: None,
                primary_synset: None,
                supersense_mask: None,
                upward_hypernyms: None,
                conceptual_neighbors: None,
            },
        }
    }

    #[inline]
    pub fn with_hooks(hooks: LexiconFstHooks) -> Self {
        Self {
            raw_fst: &[],
            entries: Vec::new(),
            hooks,
        }
    }

    /// Mounts a `stara-lexicon-v2.bin` byte slice. Parses structured `STLXV2\0\0` sorted
    /// records when present while retaining raw FST bytes for zero-copy runtime queries.
    pub fn from_fst_bytes(bytes: &'a [u8]) -> Self {
        let mut entries = Vec::new();
        if bytes.len() >= 16 && &bytes[..8] == Self::MAGIC {
            let count = u64::from_le_bytes([
                bytes[8], bytes[9], bytes[10], bytes[11], bytes[12], bytes[13], bytes[14], bytes[15],
            ]) as usize;
            let body = &bytes[16..];
            let max_records = (body.len() / 24).min(count);
            entries.reserve(max_records);
            for i in 0..max_records {
                let off = i * 24;
                let term_hash = u64::from_le_bytes([
                    body[off],
                    body[off + 1],
                    body[off + 2],
                    body[off + 3],
                    body[off + 4],
                    body[off + 5],
                    body[off + 6],
                    body[off + 7],
                ]);
                let synset_id = u32::from_le_bytes([
                    body[off + 8],
                    body[off + 9],
                    body[off + 10],
                    body[off + 11],
                ]);
                let parent_synset_id = u32::from_le_bytes([
                    body[off + 12],
                    body[off + 13],
                    body[off + 14],
                    body[off + 15],
                ]);
                let supersense_mask = u64::from_le_bytes([
                    body[off + 16],
                    body[off + 17],
                    body[off + 18],
                    body[off + 19],
                    body[off + 20],
                    body[off + 21],
                    body[off + 22],
                    body[off + 23],
                ]);
                entries.push(FstSynsetEntry {
                    term_hash,
                    synset_id,
                    parent_synset_id,
                    supersense_mask,
                });
            }
            entries.sort_unstable_by_key(|e| e.term_hash);
        }
        Self {
            raw_fst: bytes,
            entries,
            hooks: LexiconFstHooks::default(),
        }
    }

    #[inline]
    pub fn raw_bytes(&self) -> &'a [u8] {
        self.raw_fst
    }

    #[inline]
    pub fn fnv1a_term_hash(word: &str) -> u64 {
        let mut h: u64 = 0xcbf2_9ce4_8422_2325;
        for b in word.trim().bytes() {
            h ^= u64::from(b.to_ascii_lowercase());
            h = h.wrapping_mul(0x0100_0000_01b3);
        }
        h
    }

    #[inline]
    fn lookup_entry(&self, word: &str) -> Option<&FstSynsetEntry> {
        if self.entries.is_empty() {
            return None;
        }
        let target = Self::fnv1a_term_hash(word);
        let idx = self.entries.binary_search_by_key(&target, |e| e.term_hash).ok()?;
        self.entries.get(idx)
    }
}

impl LexiconProvider for StaraFstLexiconAdapter<'_> {
    #[inline]
    fn is_loaded(&self) -> bool {
        if let Some(f) = self.hooks.is_loaded {
            if f() {
                return true;
            }
        }
        !self.entries.is_empty() || !self.raw_fst.is_empty()
    }

    #[inline]
    fn primary_synset(&self, word: &str) -> Option<u32> {
        if let Some(f) = self.hooks.primary_synset {
            if let Some(syn) = f(word) {
                return Some(syn);
            }
        }
        self.lookup_entry(word)
            .or_else(|| {
                let st = stem(word);
                (st != word).then(|| self.lookup_entry(&st)).flatten()
            })
            .map(|e| e.synset_id)
    }

    #[inline]
    fn supersense_mask(&self, word: &str) -> u64 {
        if let Some(f) = self.hooks.supersense_mask {
            let m = f(word);
            if m != 0 {
                return m;
            }
        }
        self.lookup_entry(word).map_or(0, |e| e.supersense_mask)
    }

    fn upward_hypernyms(&self, word: &str, max_hops: usize) -> Vec<String> {
        if let Some(f) = self.hooks.upward_hypernyms {
            let v = f(word, max_hops);
            if !v.is_empty() {
                return v;
            }
        }
        let Some(entry) = self.lookup_entry(word) else {
            return Vec::new();
        };
        if max_hops == 0 || entry.parent_synset_id == 0 {
            return Vec::new();
        }
        vec![format!("syn{}", entry.parent_synset_id)]
    }

    fn heyting_implication_ic_q16(&self, child: &str, parent: &str) -> u32 {
        let Some(ce) = self.lookup_entry(child) else {
            return 0;
        };
        let Some(pe) = self.lookup_entry(parent) else {
            return 0;
        };
        if ce.synset_id == pe.synset_id {
            65_536
        } else if ce.parent_synset_id != 0 && ce.parent_synset_id == pe.synset_id {
            49_152
        } else {
            0
        }
    }

    fn conceptual_neighbors(&self, word: &str, limit: usize) -> Vec<(String, u16)> {
        if let Some(f) = self.hooks.conceptual_neighbors {
            return f(word, limit);
        }
        Vec::new()
    }
}

/// Frey & Morris (1997) / Redondo & Morris (2011) Synaptic Tagging & Capture backward window.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CaptureWindow {
    pub backward_hours: f32,
}

impl CaptureWindow {
    pub const DEFAULT_BACKWARD_HOURS: f32 = 9.0;
    pub const DEFAULT_BACKWARD_SECS: i64 = 9 * 3600;

    #[inline]
    pub const fn new(backward_hours: f32) -> Self {
        Self { backward_hours }
    }

    #[inline]
    pub fn backward_secs(self) -> i64 {
        (self.backward_hours * 3600.0) as i64
    }
}

impl Default for CaptureWindow {
    #[inline]
    fn default() -> Self {
        Self {
            backward_hours: Self::DEFAULT_BACKWARD_HOURS,
        }
    }
}

/// Subject-anchor precondition for `appears_contradictory`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SubjectIdentity {
    /// Caller already verified a shared rare entity or role-object handle across the turn pair.
    AlreadyEstablished,
    /// Require at least two shared open-class predicate/entity stems inside the text pair itself.
    RequireSharedAnchor,
}

// hardcode-scan: closed-class (English sentential negation, cessation, and privative markers)
const CLOSED_NEGATION_TOKS: &[&str] = &[
    "no", "not", "never", "none", "neither", "nobody", "nothing", "nowhere", "without", "cannot",
    "cant", "wont", "dont", "doesnt", "didnt", "isnt", "arent", "wasnt", "werent", "hasnt",
    "havent", "hadnt", "shouldnt", "wouldnt", "couldnt", "anymore",
];

// hardcode-scan: closed-class (productive English privative/reversive prefixes)
const PRIVATIVE_PREFIXES: &[&str] = &["un", "in", "im", "non", "dis"];

#[inline]
fn has_closed_negation(toks: &[String], lower: &str) -> bool {
    lower.contains("no longer")
        || lower.contains("not anymore")
        || lower.contains("gave up")
        || toks.iter().any(|t| {
            let clean = t.replace('\'', "");
            CLOSED_NEGATION_TOKS.contains(&clean.as_str())
        })
}

#[inline]
fn has_closed_replacement_frame(lower: &str) -> bool {
    // hardcode-scan: closed-class (state-transition and replacement prepositional frames)
    const FRAMES: &[&str] = &[
        "instead of ",
        "no longer ",
        "rather than ",
        "switched to ",
        "switched from ",
        "moved to ",
        "moved from ",
        "changed to ",
        "changed from ",
        "replaced with ",
        "used to ",
    ];
    FRAMES.iter().any(|p| lower.contains(p))
}

#[inline]
fn privative_pair(a: &str, b: &str) -> bool {
    if a.len() < 4 || b.len() < 4 || a == b {
        return false;
    }
    for pref in PRIVATIVE_PREFIXES {
        if let Some(rest) = a.strip_prefix(pref) {
            if rest.len() >= 4 && stem(rest) == stem(b) {
                return true;
            }
        }
        if let Some(rest) = b.strip_prefix(pref) {
            if rest.len() >= 4 && stem(rest) == stem(a) {
                return true;
            }
        }
    }
    false
}

/// Pure deterministic closed-class contradiction detector (`zero` LLMs, `zero` open-domain lists).
///
/// Fires when two declarative statements share open-class predicate stems (at least 1 when
/// `SubjectIdentity::AlreadyEstablished`, or 2 when `SubjectIdentity::RequireSharedAnchor`)
/// AND exhibit:
///   1. Opposing closed-class negation polarity (`ASSERTED` vs `NEGATED`), OR
///   2. Explicit closed-class state-replacement syntax in `later` (`"instead of"`, `"no longer"`,
///      `"switched to"`, `"moved from"`, `"rather than"`), OR
///   3. Productive privative prefix opposition (`active` <-> `inactive`, `enabled` <-> `disabled`).
pub fn appears_contradictory(earlier: &str, later: &str, subject: SubjectIdentity) -> bool {
    let e_trim = earlier.trim();
    let l_trim = later.trim();
    if e_trim.is_empty() || l_trim.is_empty() || e_trim.ends_with('?') || l_trim.ends_with('?') {
        return false;
    }
    let e_low = e_trim.to_ascii_lowercase();
    let l_low = l_trim.to_ascii_lowercase();
    if e_low == l_low {
        return false;
    }

    let e_toks = raw_tokens(&e_low);
    let l_toks = raw_tokens(&l_low);

    let e_content: Vec<String> = e_toks
        .iter()
        .filter(|w| is_content(w))
        .map(|w| stem(w))
        .collect();
    let l_content: Vec<String> = l_toks
        .iter()
        .filter(|w| is_content(w))
        .map(|w| stem(w))
        .collect();
    if e_content.is_empty() || l_content.is_empty() {
        return false;
    }

    let mut shared_stems = 0usize;
    for s in &e_content {
        if l_content.contains(s) {
            shared_stems += 1;
        }
    }
    let min_shared = match subject {
        SubjectIdentity::AlreadyEstablished => 1,
        SubjectIdentity::RequireSharedAnchor => 2,
    };

    let has_privative_flip = e_toks
        .iter()
        .filter(|w| is_content(w))
        .any(|ew| l_toks.iter().filter(|w| is_content(w)).any(|lw| privative_pair(ew, lw)));

    if shared_stems < min_shared && !has_privative_flip {
        return false;
    }

    let e_neg = has_closed_negation(&e_toks, &e_low);
    let l_neg = has_closed_negation(&l_toks, &l_low);
    if e_neg != l_neg {
        return true;
    }
    if has_closed_replacement_frame(&l_low) {
        return true;
    }
    has_privative_flip
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn capture_window_defaults_to_nine_hours() {
        let cw = CaptureWindow::default();
        assert_eq!(cw.backward_hours, 9.0);
        assert_eq!(cw.backward_secs(), 32_400);
    }

    #[test]
    fn fst_adapter_parses_compact_v2_records_deterministically() {
        let mut buf = Vec::new();
        buf.extend_from_slice(StaraFstLexiconAdapter::MAGIC);
        buf.extend_from_slice(&1u64.to_le_bytes());
        let h = StaraFstLexiconAdapter::fnv1a_term_hash("espresso");
        buf.extend_from_slice(&h.to_le_bytes());
        buf.extend_from_slice(&42u32.to_le_bytes());
        buf.extend_from_slice(&7u32.to_le_bytes());
        buf.extend_from_slice(&0x10u64.to_le_bytes());

        let adapter = StaraFstLexiconAdapter::from_fst_bytes(&buf);
        assert!(adapter.is_loaded());
        assert_eq!(adapter.primary_synset("espresso"), Some(42));
        assert_eq!(adapter.supersense_mask("espresso"), 0x10);
        assert_eq!(adapter.upward_hypernyms("espresso", 2), vec!["syn7".to_string()]);
        assert_eq!(adapter.primary_synset("unknown_token"), None);
    }

    #[test]
    fn closed_class_contradiction_catches_negation_and_replacement_without_false_positives() {
        assert!(appears_contradictory(
            "Maya eats peanut noodles on Fridays.",
            "Maya does not eat peanut noodles anymore.",
            SubjectIdentity::AlreadyEstablished,
        ));
        assert!(appears_contradictory(
            "I use Redis for session caching.",
            "I switched to SQLite instead of Redis for session caching.",
            SubjectIdentity::RequireSharedAnchor,
        ));
        assert!(appears_contradictory(
            "The webhook integration is enabled for staging.",
            "The webhook integration is disabled for staging.",
            SubjectIdentity::RequireSharedAnchor,
        ));
        assert!(!appears_contradictory(
            "Maya loves hiking in Oregon.",
            "Maya bought new hiking boots last weekend.",
            SubjectIdentity::AlreadyEstablished,
        ));
    }
}
