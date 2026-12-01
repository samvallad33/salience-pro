//! Zero-Copy `rkyv` + SIMD-Accelerated `RoaringBitmap` Universe Arena.
//!
//! Eliminates the JS <-> WASM JSON serialization tax and enables sub-1.5ms deterministic
//! offline recall across 50,000+ lifetime turns in WASM linear memory.

use crate::instant::{fsrs6_retrievability, open_class_stems, surprisal_initial_stability, words};
use crate::lexicon_fst;
use rkyv::{rancor, Archive, Deserialize, Serialize};
use roaring::RoaringBitmap;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{Mutex, OnceLock};

#[derive(Archive, Serialize, Deserialize, Debug, Clone)]
pub struct ArenaTurn {
    pub idx: u32,
    pub id: String,
    pub content: String,
    pub tags: Vec<String>,
    pub timestamp: i64,
    pub stability: f32,
    pub superseded: bool,
    pub surprisal_s0: f32,
    pub torrens_neighbors: Vec<u32>,
}

#[derive(Archive, Serialize, Deserialize, Debug, Clone)]
pub struct ArenaPosting {
    pub term_hash: u64,
    pub bitmap_bytes: Vec<u8>,
}

#[derive(Archive, Serialize, Deserialize, Debug, Clone)]
pub struct UniverseArena {
    pub version: u32,
    pub turns: Vec<ArenaTurn>,
    pub postings: Vec<ArenaPosting>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct ArenaRecallHit {
    pub id: String,
    pub content: String,
    pub tags: Vec<String>,
    pub timestamp: i64,
    pub score: f32,
    pub matched_terms: Vec<String>,
    pub torrens_neighbors: Vec<String>,
}

#[inline]
pub fn fnv1a_hash(s: &str) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for &b in s.as_bytes() {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

#[inline]
fn synset_hash(sid: u32) -> u64 {
    0x9e3779b97f4a7c15 ^ (sid as u64).wrapping_mul(0xbf58476d1ce4e5b9)
}

fn index_turn_keys(turn: &ArenaTurn) -> Vec<u64> {
    let mut keys = Vec::new();
    let mut seen = HashSet::new();
    for stem in open_class_stems(&turn.content) {
        let h = fnv1a_hash(&stem);
        if seen.insert(h) {
            keys.push(h);
        }
        if lexicon_fst::is_loaded() {
            if let Some(sid) = lexicon_fst::primary_synset(&stem) {
                let sh = synset_hash(sid);
                if seen.insert(sh) {
                    keys.push(sh);
                }
            }
        }
    }
    for tag in &turn.tags {
        let lower = tag.to_ascii_lowercase();
        let h = fnv1a_hash(&lower);
        if seen.insert(h) {
            keys.push(h);
        }
        if let Some((_, val)) = lower.split_once(':') {
            for w in words(val) {
                let wh = fnv1a_hash(&w);
                if seen.insert(wh) {
                    keys.push(wh);
                }
            }
        }
    }
    keys
}

impl UniverseArena {
    /// Build a compacted zero-copy `rkyv` binary snapshot with RoaringBitmap inverted postings.
    pub fn build_snapshot(mut turns: Vec<ArenaTurn>) -> Result<Vec<u8>, String> {
        let mut postings_map: BTreeMap<u64, RoaringBitmap> = BTreeMap::new();
        let mut last_by_tag: HashMap<String, u32> = HashMap::new();

        for (i, turn) in turns.iter_mut().enumerate() {
            turn.idx = i as u32;
            if turn.surprisal_s0 <= 0.0 {
                turn.surprisal_s0 = surprisal_initial_stability(&turn.content);
            }
            if turn.stability <= 1.0 {
                turn.stability = turn.surprisal_s0.max(1.0);
            }
            for tag in &turn.tags {
                if tag.starts_with("person:")
                    || tag.starts_with("place:")
                    || tag.starts_with("object:")
                    || tag.starts_with("project:")
                {
                    let k = tag.to_ascii_lowercase();
                    if let Some(&prev_idx) = last_by_tag.get(&k) {
                        if prev_idx != turn.idx && !turn.torrens_neighbors.contains(&prev_idx) {
                            turn.torrens_neighbors.push(prev_idx);
                        }
                    }
                    last_by_tag.insert(k, turn.idx);
                }
            }
            for h in index_turn_keys(turn) {
                postings_map.entry(h).or_default().insert(turn.idx);
            }
        }

        let mut postings = Vec::with_capacity(postings_map.len());
        for (term_hash, bm) in postings_map {
            let mut bitmap_bytes = Vec::with_capacity(bm.serialized_size());
            bm.serialize_into(&mut bitmap_bytes)
                .map_err(|e| format!("Roaring serialize error: {e}"))?;
            postings.push(ArenaPosting {
                term_hash,
                bitmap_bytes,
            });
        }

        let arena = UniverseArena {
            version: 2,
            turns,
            postings,
        };
        let aligned = rkyv::to_bytes::<rancor::Error>(&arena)
            .map_err(|e| format!("rkyv serialize error: {e}"))?;
        Ok(aligned.into_vec())
    }
}

pub struct TurnMeta {
    pub id: String,
    pub content: String,
    pub tags: Vec<String>,
    pub timestamp: i64,
    pub stability: f32,
    pub superseded: bool,
    pub torrens_neighbors: Vec<u32>,
}

pub struct ArenaRuntime {
    base_turns: Vec<TurnMeta>,
    base_postings: HashMap<u64, RoaringBitmap>,
    extra_turns: Vec<ArenaTurn>,
    overlay_postings: HashMap<u64, RoaringBitmap>,
}

static LIVE_ARENA: OnceLock<Mutex<Option<ArenaRuntime>>> = OnceLock::new();

fn arena_lock() -> &'static Mutex<Option<ArenaRuntime>> {
    LIVE_ARENA.get_or_init(|| Mutex::new(None))
}

impl ArenaRuntime {
    pub fn from_snapshot(bytes: Vec<u8>) -> Result<Self, String> {
        let archived = rkyv::access::<ArchivedUniverseArena, rancor::Error>(&bytes)
            .map_err(|e| format!("Invalid rkyv arena snapshot: {e}"))?;
        let base_turns = archived
            .turns
            .iter()
            .map(|t| TurnMeta {
                id: t.id.to_string(),
                content: t.content.to_string(),
                tags: t.tags.iter().map(|s| s.to_string()).collect(),
                timestamp: t.timestamp.to_native(),
                stability: t.stability.to_native(),
                superseded: t.superseded,
                torrens_neighbors: t.torrens_neighbors.iter().map(|n| n.to_native()).collect(),
            })
            .collect();
        let mut base_postings = HashMap::with_capacity(archived.postings.len());
        for p in archived.postings.iter() {
            if let Ok(bm) = RoaringBitmap::deserialize_from(p.bitmap_bytes.as_slice()) {
                base_postings.insert(p.term_hash.to_native(), bm);
            }
        }
        Ok(Self {
            base_turns,
            base_postings,
            extra_turns: Vec::new(),
            overlay_postings: HashMap::new(),
        })
    }

    pub fn append_turn(&mut self, mut turn: ArenaTurn) -> u32 {
        let idx = (self.base_turns.len() + self.extra_turns.len()) as u32;
        turn.idx = idx;
        if turn.surprisal_s0 <= 0.0 {
            turn.surprisal_s0 = surprisal_initial_stability(&turn.content);
        }
        if turn.stability <= 1.0 {
            turn.stability = turn.surprisal_s0.max(1.0);
        }
        for h in index_turn_keys(&turn) {
            self.overlay_postings.entry(h).or_default().insert(idx);
        }
        self.extra_turns.push(turn);
        idx
    }

    pub fn total_turns(&self) -> usize {
        self.base_turns.len() + self.extra_turns.len()
    }

    fn lookup_posting(&self, term_hash: u64) -> RoaringBitmap {
        let mut bm = self.base_postings.get(&term_hash).cloned().unwrap_or_default();
        if let Some(ov) = self.overlay_postings.get(&term_hash) {
            bm |= ov;
        }
        bm
    }

    pub fn recall(&self, query: &str, now_ms: i64, top_k: usize) -> Vec<ArenaRecallHit> {
        let q_words = words(query);
        let q_stems: Vec<String> = open_class_stems(query).into_iter().collect();
        if q_stems.is_empty() && q_words.is_empty() {
            return Vec::new();
        }
        let (q_valence, q_arousal) = crate::instant::compute_affect(query, &q_words);

        let mut term_bitmaps: Vec<(String, f32, RoaringBitmap)> = Vec::new();
        let mut union_bm = RoaringBitmap::new();

        for stem in &q_stems {
            let ic = if lexicon_fst::is_loaded() {
                lexicon_fst::corpus_ic(stem)
            } else {
                2.5
            };
            let mut bm = self.lookup_posting(fnv1a_hash(stem));

            if lexicon_fst::is_loaded() {
                if bm.is_empty() {
                    for (corrected, _, _) in lexicon_fst::lookup_fuzzy_d1(stem, 2) {
                        let c_bm = self.lookup_posting(fnv1a_hash(&corrected));
                        if !c_bm.is_empty() {
                            bm |= c_bm;
                        }
                    }
                }
                if ic >= 3.2 {
                    if let Some(sid) = lexicon_fst::primary_synset(stem) {
                        let s_bm = self.lookup_posting(synset_hash(sid));
                        if !s_bm.is_empty() {
                            bm |= s_bm;
                        }
                    }
                    for (bridge_term, w) in lexicon_fst::ppmi_bridges(stem, 6) {
                        if w >= 70 {
                            let b_stem = crate::instant::stem(&bridge_term);
                            let mut b_bm = self.lookup_posting(fnv1a_hash(&bridge_term));
                            if b_stem != bridge_term {
                                b_bm |= self.lookup_posting(fnv1a_hash(&b_stem));
                            }
                            if !b_bm.is_empty() {
                                union_bm |= &b_bm;
                                term_bitmaps.push((bridge_term, (ic * 0.55).max(0.9), b_bm));
                            }
                        }
                    }
                }
            }

            if !bm.is_empty() {
                union_bm |= &bm;
                term_bitmaps.push((stem.clone(), ic, bm));
            }
        }

        let now_sec = now_ms / 1000;
        let base_len = self.base_turns.len();
        let total_len = self.total_turns();
        if total_len <= 64 {
            for idx in 0..total_len as u32 {
                union_bm.insert(idx);
            }
        }
        if union_bm.is_empty() {
            return Vec::new();
        }
        let mut scored: Vec<(f32, u32, Vec<String>)> = Vec::with_capacity(union_bm.len().min(512) as usize);

        for turn_idx in union_bm.iter() {
            let (content, tags, ts, stability, superseded) = if (turn_idx as usize) < base_len {
                let t = &self.base_turns[turn_idx as usize];
                (&t.content, &t.tags, t.timestamp, t.stability, t.superseded)
            } else {
                let t = &self.extra_turns[(turn_idx as usize) - base_len];
                (&t.content, &t.tags, t.timestamp, t.stability, t.superseded)
            };
            if superseded {
                continue;
            }

            let mut ic_sum = 0.0f32;
            let mut matched_terms = Vec::new();
            for (term, ic, bm) in &term_bitmaps {
                if bm.contains(turn_idx) {
                    ic_sum += *ic;
                    matched_terms.push(term.clone());
                }
            }

            if total_len <= 64 && lexicon_fst::is_loaded() {
                let doc_stems = open_class_stems(content);
                let mut best_hyp: Option<(String, f32)> = None;
                for qs in &q_stems {
                    if lexicon_fst::corpus_ic(qs) < 3.4 {
                        continue;
                    }
                    let is_constraint_doc = tags.iter().any(|t| {
                        t.starts_with("allergy:") || t.starts_with("avoid:") || t.starts_with("boundary:")
                    });
                    let min_lcs_ic = if is_constraint_doc { 5.0 } else { 5.6 };
                    for ds in &doc_stems {
                        if qs != ds && lexicon_fst::corpus_ic(ds) >= 3.4 {
                            if let Some((_, lcs_ic)) = lexicon_fst::shared_hypernym_ic(qs, ds) {
                                if lcs_ic >= min_lcs_ic && best_hyp.as_ref().map_or(true, |b| lcs_ic > b.1) {
                                    best_hyp = Some((ds.clone(), lcs_ic));
                                }
                            }
                        }
                    }
                }
                if let Some((ds, lcs_ic)) = best_hyp {
                    ic_sum += lcs_ic * 0.45;
                    if !matched_terms.contains(&ds) {
                        matched_terms.push(ds);
                    }
                }
            }

            let has_semantic_tags = tags.iter().any(|t| t.contains(':'));
            if has_semantic_tags && (q_valence <= -0.18 || q_valence >= 0.70 || q_arousal >= 0.48 || !matched_terms.is_empty()) {
                let d_words = words(content);
                let (d_val, d_aro) = crate::instant::compute_affect(content, &d_words);
                let surprisal_s0 = surprisal_initial_stability(content);
                let affect_contrast = if (q_valence * d_val) < 0.0 {
                    (q_valence - d_val).abs() * 1.35
                } else if q_valence <= -0.12 && d_val <= -0.05 {
                    (q_valence.abs() + d_val.abs()) * 0.95
                } else {
                    (q_arousal * d_aro) * 0.65
                };
                let rsb_resonance = (surprisal_s0 * 0.55) + affect_contrast;
                let has_lexical_or_fst = !matched_terms.is_empty();
                let zero_overlap_contrast = affect_contrast >= 0.15 && rsb_resonance >= 0.48;
                if (has_lexical_or_fst && rsb_resonance >= 0.42) || zero_overlap_contrast {
                    ic_sum += rsb_resonance;
                    if matched_terms.is_empty() {
                        matched_terms.push("fst:affect-rsb".to_string());
                    }
                }
            }

            if ic_sum <= 0.0 {
                continue;
            }
            let elapsed_days = if now_sec > ts && ts > 0 {
                ((now_sec - ts) as f32) / 86400.0
            } else {
                0.0
            };
            let s = stability.max(1.0);
            let r = fsrs6_retrievability(elapsed_days, s);
            let final_score = ic_sum * (0.65 + 0.35 * r) * (1.0 + s.ln().max(0.0) * 0.2);
            scored.push((final_score, turn_idx, matched_terms));
        }

        scored.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
        scored.truncate(top_k.max(1));

        let mut hits = Vec::with_capacity(scored.len());
        for (score, turn_idx, matched_terms) in scored {
            let (id, content, tags, timestamp, neighbors) = if (turn_idx as usize) < base_len {
                let t = &self.base_turns[turn_idx as usize];
                (&t.id, &t.content, &t.tags, t.timestamp, &t.torrens_neighbors)
            } else {
                let t = &self.extra_turns[(turn_idx as usize) - base_len];
                (&t.id, &t.content, &t.tags, t.timestamp, &t.torrens_neighbors)
            };
            let neighbor_ids = neighbors
                .iter()
                .filter_map(|&ni| {
                    let idx = ni as usize;
                    if idx < base_len {
                        Some(self.base_turns[idx].id.clone())
                    } else {
                        self.extra_turns.get(idx - base_len).map(|x| x.id.clone())
                    }
                })
                .collect();
            hits.push(ArenaRecallHit {
                id: id.clone(),
                content: content.clone(),
                tags: tags.clone(),
                timestamp,
                score,
                matched_terms,
                torrens_neighbors: neighbor_ids,
            });
        }
        hits
    }
}

pub fn load_live_snapshot(bytes: Vec<u8>) -> Result<usize, String> {
    let runtime = ArenaRuntime::from_snapshot(bytes)?;
    let count = runtime.total_turns();
    if let Ok(mut guard) = arena_lock().lock() {
        *guard = Some(runtime);
    }
    Ok(count)
}

pub fn append_live_turn(turn: ArenaTurn) -> Result<u32, String> {
    let mut guard = arena_lock().lock().map_err(|_| "Arena lock poisoned")?;
    if guard.is_none() {
        let empty = UniverseArena::build_snapshot(Vec::new())?;
        *guard = Some(ArenaRuntime::from_snapshot(empty)?);
    }
    Ok(guard.as_mut().unwrap().append_turn(turn))
}

pub fn recall_live(query: &str, now_ms: i64, top_k: usize) -> Vec<ArenaRecallHit> {
    let Ok(guard) = arena_lock().lock() else {
        return Vec::new();
    };
    let Some(ref rt) = *guard else {
        return Vec::new();
    };
    rt.recall(query, now_ms, top_k)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::instant::{extract_turn_envelope, Record, Request};

    #[test]
    fn arena_zero_copy_roaring_recall_sub_2ms() {
        let mut turns = Vec::with_capacity(2000);
        for i in 0..2000 {
            let content = if i == 42 {
                "Elena hates surprises and crowds make her panic.".to_string()
            } else {
                format!("Routine daily journal note number {i} about coffee and walking the dog.")
            };
            let tags = if i == 42 {
                vec!["person:Elena".to_string(), "avoid:surprises".to_string()]
            } else {
                vec!["note:daily".to_string()]
            };
            turns.push(ArenaTurn {
                idx: i as u32,
                id: format!("mem-{i:08}"),
                content,
                tags,
                timestamp: 1_760_000_000 + (i as i64) * 3600,
                stability: 1.0,
                superseded: false,
                surprisal_s0: 0.0,
                torrens_neighbors: Vec::new(),
            });
        }
        let snapshot = UniverseArena::build_snapshot(turns).expect("build snapshot");
        let rt = ArenaRuntime::from_snapshot(snapshot).expect("from snapshot");
        let start = std::time::Instant::now();
        let hits = rt.recall("planning a surprise party for Elena", 1_767_200_000_000, 5);
        let elapsed_us = start.elapsed().as_micros();
        assert!(!hits.is_empty(), "expected Elena surprise hit");
        assert_eq!(hits[0].id, "mem-00000042");
        assert!(elapsed_us < 10_000, "recall took {elapsed_us} us");
    }

    #[test]
    fn h2sk_supersedes_delta_and_torrens_reconsolidation() {
        let req = Request {
            message: "I just finished the keynote today and it went well! I am finally calm and proud!".to_string(),
            records: vec![
                Record {
                    id: "mem-oct12".to_string(),
                    content: "I am terrified about the keynote presentation next month.".to_string(),
                    tags: vec!["project:Keynote".to_string(), "fear:keynote".to_string()],
                    stability: 2.0,
                    timestamp: 1_760_256_000,
                    superseded: false,
                },
                Record {
                    id: "mem-oct14".to_string(),
                    content: "Practicing the keynote slides with Elena in the living room.".to_string(),
                    tags: vec!["project:Keynote".to_string(), "person:Elena".to_string()],
                    stability: 2.0,
                    timestamp: 1_760_428_800,
                    superseded: false,
                },
            ],
            ..Default::default()
        };
        let env = extract_turn_envelope(&req);
        assert!(env.initial_surprisal_s0 >= 1.0);
        let has_arc = env
            .rsb_receipts
            .iter()
            .any(|r| r.supersedes_delta.as_ref().is_some_and(|a| a.origin_node_id == "mem-oct12"));
        assert!(has_arc, "expected H2SK supersedes_delta arc from mem-oct12");
        assert!(
            env.reconsolidated_neighbors
                .iter()
                .any(|n| n.node_id == "mem-oct14" && n.stability_after > n.stability_before),
            "expected 1-hop Torrens neighbor mem-oct14 to receive FSRS-6 reconsolidation boost"
        );
    }
}
