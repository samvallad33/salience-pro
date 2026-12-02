//! Zero-copy WordNet 3.1 + Corpus IC + Top-K Sparse PPMI + Levenshtein d=1 FST Lexicon.
//!
//! Compiles 117,000+ WordNet stems, Resnik Corpus Information Content (`IC = -ln P(c)`),
//! hypernym/troponym DAG parents, and top-16 sparse PPMI bridge edges (WordNet +
//! ConceptNet 5.7 + Roget 1911) into a single ~3.8 MB raw binary (`stara-lexicon-v2.bin`).
//!
//! Queries run 100% safe zero-copy directly over `&'static [u8]` + `fst::Map`
//! with zero `unsafe`, zero JSON parsing, and zero heap allocations on lookup.

use fst::automaton::Levenshtein;
use fst::{IntoStreamer, Map, Streamer};
use std::collections::HashSet;
use std::sync::OnceLock;

pub const LEXICON_MAGIC: u32 = 0x5354_4C32; // "STL2"
const HEADER_LEN: usize = 36;
const TERM_BYTES: usize = 16;
const PPMI_BYTES: usize = 6;
const SYNSET_BYTES: usize = 10;

#[derive(Debug, Clone, Copy)]
pub struct LexTerm {
    pub ic_u16: u16,
    pub synset_len: u16,
    pub synset_start: u32,
    pub ppmi_start: u32,
    pub ppmi_len: u16,
}

#[derive(Debug, Clone, Copy)]
pub struct PpmiEdge {
    pub target_term_idx: u32,
    pub weight_u16: u16,
}

#[derive(Debug, Clone, Copy)]
pub struct LexSynset {
    pub pos: u8,
    pub ic_u16: u16,
    pub parent_start: u32,
    pub parent_len: u16,
}

pub struct LexiconCompileInput<'a> {
    pub fst_bytes: &'a [u8],
    pub terms: &'a [LexTerm],
    pub term_synsets: &'a [u32],
    pub ppmi_edges: &'a [PpmiEdge],
    pub synsets: &'a [LexSynset],
    pub synset_parents: &'a [u32],
    pub term_str_offsets: &'a [u32],
    pub term_str_pool: &'a [u8],
}

struct LexiconView {
    bytes: Box<[u8]>,
    fst_range: (usize, usize),
    terms_start: usize,
    term_count: usize,
    term_synsets_start: usize,
    term_synset_count: usize,
    ppmi_start: usize,
    ppmi_count: usize,
    synsets_start: usize,
    synset_count: usize,
    parents_start: usize,
    parent_count: usize,
    str_offsets_start: usize,
    str_offset_count: usize,
    str_pool_start: usize,
    str_pool_len: usize,
}

static LEXICON_V2: OnceLock<LexiconView> = OnceLock::new();

#[inline]
fn read_u16(buf: &[u8], off: usize) -> Option<u16> {
    let slice: [u8; 2] = buf.get(off..off + 2)?.try_into().ok()?;
    Some(u16::from_le_bytes(slice))
}

#[inline]
fn read_u32(buf: &[u8], off: usize) -> Option<u32> {
    let slice: [u8; 4] = buf.get(off..off + 4)?.try_into().ok()?;
    Some(u32::from_le_bytes(slice))
}

/// Serialize a compiled lexicon into the zero-copy `STL2` binary format.
pub fn encode_lexicon_v2(input: &LexiconCompileInput<'_>) -> Vec<u8> {
    let total_len = HEADER_LEN
        + input.fst_bytes.len()
        + input.terms.len() * TERM_BYTES
        + input.term_synsets.len() * 4
        + input.ppmi_edges.len() * PPMI_BYTES
        + input.synsets.len() * SYNSET_BYTES
        + input.synset_parents.len() * 4
        + input.term_str_offsets.len() * 4
        + input.term_str_pool.len();
    let mut out = Vec::with_capacity(total_len);
    out.extend_from_slice(&LEXICON_MAGIC.to_le_bytes());
    out.extend_from_slice(&(input.fst_bytes.len() as u32).to_le_bytes());
    out.extend_from_slice(&(input.terms.len() as u32).to_le_bytes());
    out.extend_from_slice(&(input.term_synsets.len() as u32).to_le_bytes());
    out.extend_from_slice(&(input.ppmi_edges.len() as u32).to_le_bytes());
    out.extend_from_slice(&(input.synsets.len() as u32).to_le_bytes());
    out.extend_from_slice(&(input.synset_parents.len() as u32).to_le_bytes());
    out.extend_from_slice(&(input.term_str_offsets.len() as u32).to_le_bytes());
    out.extend_from_slice(&(input.term_str_pool.len() as u32).to_le_bytes());

    out.extend_from_slice(input.fst_bytes);
    for t in input.terms {
        out.extend_from_slice(&t.ic_u16.to_le_bytes());
        out.extend_from_slice(&t.synset_len.to_le_bytes());
        out.extend_from_slice(&t.synset_start.to_le_bytes());
        out.extend_from_slice(&t.ppmi_start.to_le_bytes());
        out.extend_from_slice(&t.ppmi_len.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
    }
    for &sid in input.term_synsets {
        out.extend_from_slice(&sid.to_le_bytes());
    }
    for e in input.ppmi_edges {
        out.extend_from_slice(&e.target_term_idx.to_le_bytes());
        out.extend_from_slice(&e.weight_u16.to_le_bytes());
    }
    for s in input.synsets {
        out.push(s.pos);
        out.push(0);
        out.extend_from_slice(&s.ic_u16.to_le_bytes());
        out.extend_from_slice(&s.parent_start.to_le_bytes());
        out.extend_from_slice(&s.parent_len.to_le_bytes());
    }
    for &pid in input.synset_parents {
        out.extend_from_slice(&pid.to_le_bytes());
    }
    for &off in input.term_str_offsets {
        out.extend_from_slice(&off.to_le_bytes());
    }
    out.extend_from_slice(input.term_str_pool);
    out
}

/// Initialize the global zero-copy FST lexicon from `stara-lexicon-v2.bin` bytes.
pub fn init_lexicon_v2(bytes: Vec<u8>) -> Result<(usize, usize), String> {
    if bytes.len() < HEADER_LEN {
        return Err("Lexicon binary too small".into());
    }
    let magic = read_u32(&bytes, 0).ok_or("Missing magic")?;
    if magic != LEXICON_MAGIC {
        return Err("Lexicon archive magic mismatch".into());
    }
    let fst_len = read_u32(&bytes, 4).ok_or("Missing fst_len")? as usize;
    let term_count = read_u32(&bytes, 8).ok_or("Missing term_count")? as usize;
    let term_synset_count = read_u32(&bytes, 12).ok_or("Missing term_synset_count")? as usize;
    let ppmi_count = read_u32(&bytes, 16).ok_or("Missing ppmi_count")? as usize;
    let synset_count = read_u32(&bytes, 20).ok_or("Missing synset_count")? as usize;
    let parent_count = read_u32(&bytes, 24).ok_or("Missing parent_count")? as usize;
    let str_offset_count = read_u32(&bytes, 28).ok_or("Missing str_offset_count")? as usize;
    let str_pool_len = read_u32(&bytes, 32).ok_or("Missing str_pool_len")? as usize;

    let fst_start = HEADER_LEN;
    let terms_start = fst_start.checked_add(fst_len).ok_or("Overflow fst")?;
    let term_synsets_start = terms_start
        .checked_add(term_count.checked_mul(TERM_BYTES).ok_or("Overflow terms")?)
        .ok_or("Overflow terms")?;
    let ppmi_start = term_synsets_start
        .checked_add(term_synset_count.checked_mul(4).ok_or("Overflow ts")?)
        .ok_or("Overflow ts")?;
    let synsets_start = ppmi_start
        .checked_add(ppmi_count.checked_mul(PPMI_BYTES).ok_or("Overflow ppmi")?)
        .ok_or("Overflow ppmi")?;
    let parents_start = synsets_start
        .checked_add(synset_count.checked_mul(SYNSET_BYTES).ok_or("Overflow synsets")?)
        .ok_or("Overflow synsets")?;
    let str_offsets_start = parents_start
        .checked_add(parent_count.checked_mul(4).ok_or("Overflow parents")?)
        .ok_or("Overflow parents")?;
    let str_pool_start = str_offsets_start
        .checked_add(str_offset_count.checked_mul(4).ok_or("Overflow offsets")?)
        .ok_or("Overflow offsets")?;
    let expected_end = str_pool_start.checked_add(str_pool_len).ok_or("Overflow pool")?;

    if bytes.len() < expected_end {
        return Err(format!(
            "Truncated lexicon binary: got {} expected {}",
            bytes.len(),
            expected_end
        ));
    }

    let _map = Map::new(&bytes[fst_start..terms_start])
        .map_err(|e| format!("Invalid FST byte slice: {e}"))?;

    let _ = LEXICON_V2.get_or_init(|| LexiconView {
        bytes: bytes.into_boxed_slice(),
        fst_range: (fst_start, terms_start),
        terms_start,
        term_count,
        term_synsets_start,
        term_synset_count,
        ppmi_start,
        ppmi_count,
        synsets_start,
        synset_count,
        parents_start,
        parent_count,
        str_offsets_start,
        str_offset_count,
        str_pool_start,
        str_pool_len,
    });
    Ok((term_count, synset_count))
}

pub fn is_loaded() -> bool {
    LEXICON_V2.get().is_some()
}

fn view_and_map() -> Option<(&'static LexiconView, Map<&'static [u8]>)> {
    let view = LEXICON_V2.get()?;
    let fst_slice = view.bytes.get(view.fst_range.0..view.fst_range.1)?;
    let map = Map::new(fst_slice).ok()?;
    Some((view, map))
}

impl LexiconView {
    #[inline]
    fn term(&self, idx: usize) -> Option<LexTerm> {
        if idx >= self.term_count {
            return None;
        }
        let off = self.terms_start + idx * TERM_BYTES;
        Some(LexTerm {
            ic_u16: read_u16(&self.bytes, off)?,
            synset_len: read_u16(&self.bytes, off + 2)?,
            synset_start: read_u32(&self.bytes, off + 4)?,
            ppmi_start: read_u32(&self.bytes, off + 8)?,
            ppmi_len: read_u16(&self.bytes, off + 12)?,
        })
    }

    #[inline]
    fn synset(&self, idx: usize) -> Option<LexSynset> {
        if idx >= self.synset_count {
            return None;
        }
        let off = self.synsets_start + idx * SYNSET_BYTES;
        Some(LexSynset {
            pos: *self.bytes.get(off)?,
            ic_u16: read_u16(&self.bytes, off + 2)?,
            parent_start: read_u32(&self.bytes, off + 4)?,
            parent_len: read_u16(&self.bytes, off + 8)?,
        })
    }

    #[inline]
    fn term_synset_at(&self, idx: usize) -> Option<u32> {
        if idx >= self.term_synset_count {
            return None;
        }
        read_u32(&self.bytes, self.term_synsets_start + idx * 4)
    }

    #[inline]
    fn ppmi_at(&self, idx: usize) -> Option<PpmiEdge> {
        if idx >= self.ppmi_count {
            return None;
        }
        let off = self.ppmi_start + idx * PPMI_BYTES;
        Some(PpmiEdge {
            target_term_idx: read_u32(&self.bytes, off)?,
            weight_u16: read_u16(&self.bytes, off + 4)?,
        })
    }

    #[inline]
    fn parent_at(&self, idx: usize) -> Option<u32> {
        if idx >= self.parent_count {
            return None;
        }
        read_u32(&self.bytes, self.parents_start + idx * 4)
    }

    #[inline]
    fn term_str(&self, idx: u32) -> Option<&str> {
        let i = idx as usize;
        if i + 1 >= self.str_offset_count {
            return None;
        }
        let start = read_u32(&self.bytes, self.str_offsets_start + i * 4)? as usize;
        let end = read_u32(&self.bytes, self.str_offsets_start + (i + 1) * 4)? as usize;
        if end > self.str_pool_len || start > end {
            return None;
        }
        std::str::from_utf8(self.bytes.get(self.str_pool_start + start..self.str_pool_start + end)?).ok()
    }
}

/// Exact lookup of a normalized lowercase term/stem. Returns `(term_idx, ic_f32)`.
pub fn lookup_exact(term: &str) -> Option<(u32, f32)> {
    let (view, map) = view_and_map()?;
    let idx = map.get(term)? as u32;
    let entry = view.term(idx as usize)?;
    Some((idx, (entry.ic_u16 as f32) / 1000.0))
}

/// Returns quantized Corpus Information Content (`IC = -ln P(c)`), defaulting to 3.5 for OOV proper nouns.
pub fn corpus_ic(term: &str) -> f32 {
    lookup_exact(term).map(|(_, ic)| ic).unwrap_or(3.5)
}

/// Fuzzy Levenshtein distance-1 lookup directly on the FST automaton for 2 AM typo recovery.
pub fn lookup_fuzzy_d1(term: &str, max_hits: usize) -> Vec<(String, u32, f32)> {
    if term.len() < 4 || max_hits == 0 {
        return Vec::new();
    }
    let Some((view, map)) = view_and_map() else {
        return Vec::new();
    };
    if let Some((idx, ic)) = lookup_exact(term) {
        return vec![(term.to_string(), idx, ic)];
    }
    let Ok(lev) = Levenshtein::new(term, 1) else {
        return Vec::new();
    };
    let mut stream = map.search(lev).into_stream();
    let mut out = Vec::new();
    while let Some((key_bytes, val)) = stream.next() {
        let idx = val as u32;
        if let Ok(key) = std::str::from_utf8(key_bytes) {
            let ic = view
                .term(idx as usize)
                .map(|t| (t.ic_u16 as f32) / 1000.0)
                .unwrap_or(3.5);
            out.push((key.to_string(), idx, ic));
            if out.len() >= max_hits {
                break;
            }
        }
    }
    out.sort_by(|a, b| b.2.partial_cmp(&a.2).unwrap_or(std::cmp::Ordering::Equal));
    out
}

/// Top-K sparse PPMI neighbors `(neighbor_term, weight_u16)` for a term (resolving d=1 typo if needed).
pub fn ppmi_bridges(term: &str, limit: usize) -> Vec<(String, u16)> {
    let Some((view, map)) = view_and_map() else {
        return Vec::new();
    };
    let term_idx = match map.get(term) {
        Some(v) => v as u32,
        None => {
            let fuzzy = lookup_fuzzy_d1(term, 1);
            match fuzzy.first() {
                Some((_, idx, _)) => *idx,
                None => return Vec::new(),
            }
        }
    };
    let Some(entry) = view.term(term_idx as usize) else {
        return Vec::new();
    };
    let start = entry.ppmi_start as usize;
    let len = (entry.ppmi_len as usize).min(limit);
    let mut out = Vec::with_capacity(len);
    for i in 0..len {
        if let Some(edge) = view.ppmi_at(start + i)
            && let Some(target) = view.term_str(edge.target_term_idx)
        {
            out.push((target.to_string(), edge.weight_u16));
        }
    }
    out
}

/// Primary synset index for a term (highest-IC synset sense).
pub fn primary_synset(term: &str) -> Option<u32> {
    let (view, map) = view_and_map()?;
    let idx = map.get(term)? as usize;
    let entry = view.term(idx)?;
    let start = entry.synset_start as usize;
    let len = entry.synset_len as usize;
    (0..len)
        .filter_map(|i| view.term_synset_at(start + i))
        .max_by_key(|&sid| view.synset(sid as usize).map(|s| s.ic_u16).unwrap_or(0))
}

fn collect_ancestors(view: &LexiconView, start_synsets: &[u32], max_hops: usize) -> HashSet<u32> {
    let mut seen: HashSet<u32> = start_synsets.iter().copied().collect();
    let mut frontier: Vec<u32> = start_synsets.to_vec();
    for _ in 0..max_hops {
        let mut next = Vec::new();
        for sid in frontier {
            if let Some(syn) = view.synset(sid as usize) {
                let p_start = syn.parent_start as usize;
                let p_len = syn.parent_len as usize;
                for i in 0..p_len {
                    if let Some(pid) = view.parent_at(p_start + i)
                        && seen.insert(pid)
                    {
                        next.push(pid);
                    }
                }
            }
        }
        if next.is_empty() {
            break;
        }
        frontier = next;
    }
    seen
}

/// Compute lowest common hypernym/troponym subsumer IC between two terms (e.g. "laid" <-> "job").
/// Returns `Some((lcs_synset_idx, resnik_ic))` if a non-trivial ancestor (`IC >= 2.0`) is shared.
pub fn shared_hypernym_ic(term_a: &str, term_b: &str) -> Option<(u32, f32)> {
    let (view, map) = view_and_map()?;
    let idx_a = map.get(term_a)? as usize;
    let idx_b = map.get(term_b)? as usize;
    let ta = view.term(idx_a)?;
    let tb = view.term(idx_b)?;
    let syn_a: Vec<u32> = (0..ta.synset_len as usize)
        .filter_map(|i| view.term_synset_at(ta.synset_start as usize + i))
        .collect();
    let syn_b: Vec<u32> = (0..tb.synset_len as usize)
        .filter_map(|i| view.term_synset_at(tb.synset_start as usize + i))
        .collect();

    let anc_a = collect_ancestors(view, &syn_a, 3);
    let anc_b = collect_ancestors(view, &syn_b, 3);

    let mut best: Option<(u32, f32)> = None;
    for sid in anc_a.intersection(&anc_b) {
        if let Some(syn) = view.synset(*sid as usize) {
            let ic = (syn.ic_u16 as f32) / 1000.0;
            if ic >= 2.0 && best.is_none_or(|(_, b_ic)| ic > b_ic) {
                best = Some((*sid, ic));
            }
        }
    }
    best
}

/// All synset IDs for a term (resolving exact or Levenshtein d=1).
pub fn synsets_for_term(term: &str) -> Vec<u32> {
    let Some((view, map)) = view_and_map() else {
        return Vec::new();
    };
    let idx = match map.get(term) {
        Some(v) => v as usize,
        None => {
            let fuzzy = lookup_fuzzy_d1(term, 1);
            match fuzzy.first() {
                Some((_, idx, _)) => *idx as usize,
                None => return Vec::new(),
            }
        }
    };
    let Some(entry) = view.term(idx) else {
        return Vec::new();
    };
    (0..entry.synset_len as usize)
        .filter_map(|i| view.term_synset_at(entry.synset_start as usize + i))
        .collect()
}

/// True only when `term`'s WordNet sense walks strictly UP the hypernym DAG
/// into one of `hypernym`'s own synsets (without expanding `hypernym` upward into broad roots
/// like `substance` or `state` that would false-positive on "coffee" or "lonely").
/// For polysemous everyday words (> 3 senses), restricts strictly to sense #1 (most frequent sense).
pub fn is_strict_hyponym_of(term: &str, hypernym: &str, max_hops: usize) -> bool {
    let Some((view, map)) = view_and_map() else {
        return false;
    };
    let Some(idx_a) = map.get(term) else {
        return false;
    };
    let Some(idx_b) = map.get(hypernym) else {
        return false;
    };
    let Some(ta) = view.term(idx_a as usize) else {
        return false;
    };
    let Some(tb) = view.term(idx_b as usize) else {
        return false;
    };
    let take_a = if ta.synset_len <= 3 {
        ta.synset_len as usize
    } else {
        1
    };
    let seeds_a: Vec<u32> = (0..take_a)
        .filter_map(|i| view.term_synset_at(ta.synset_start as usize + i))
        .collect();
    if seeds_a.is_empty() {
        return false;
    }
    let anc_a = collect_ancestors(view, &seeds_a, max_hops);
    (0..tb.synset_len as usize)
        .filter_map(|i| view.term_synset_at(tb.synset_start as usize + i))
        .any(|target_sid| {
            anc_a.contains(&target_sid)
                && view
                    .synset(target_sid as usize)
                    .is_some_and(|syn| syn.ic_u16 >= 2000)
        })
}
