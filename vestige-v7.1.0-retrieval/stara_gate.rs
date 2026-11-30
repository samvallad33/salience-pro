//! STARA 5-Gate Precision & Silence Funnel (`evaluate_stara_surfacing_q16`) +
//! `VestigeSessionState` persistent incremental WASM session indexer.
//!
//! Enforces Sam's Zero-False-Positive Companion Law using strictly `Q16.16` integer arithmetic,
//! Shtok Normalized Query Commitment (NQC), Strata Live-Leaf supersession, and 64-bit Bloom
//! standing-rule separation:
//! - **Gate 1**: Hard `PremiseCoverage` (`ABSTAIN` or `open_circuit` `< 4_096 Q16`) -> `Silent`.
//! - **Gate 2**: Selective Entity / `star_bit` Anchor Guard (`t_exact_mask[t0] & topical_mask == 0`
//!               and empty witness spine) -> `Silent`.
//! - **Gate 3**: Strata Live-Leaf & Discourse-Echo Veto (`turn_is_superseded` swaps to live leaf
//!               or abstains if retracted; vetoes backchannels, pure info questions, discourse
//!               closures, and status decoys).
//! - **Gate 4**: Shtok NQC Commitment (`nqc_q16 > 16_384`) & `1.15x` Rank-1 Margin
//!               (`t0_q16 * 20 >= t1_q16 * 23`, unless unique `star_bit` or condition-matched
//!               standing rule) -> `Silent` on flat noise ties.
//! - **Gate 5**: Stratified Standing-Rule Separation (only surface `standing_rules` passing
//!               64-bit `standing_register` Bloom + `rule_condition_matches`).

use crate::retrieval::fusion::kemeny_mrf::ieee754_bits_to_q16;
use crate::retrieval::fusion::pit_commensuration_q16::channel_nqc_weight_q16;
use crate::retrieval::graph::ghostcurrent_mdl_q16::GROUND_FLOOR_Q16;
use crate::retrieval::graph::supersession::turn_is_superseded;
use crate::retrieval::seating::habitus_energy_q16::{
    is_discourse_closure_or_meta_echo, is_status_metric_decoy,
};
use crate::retrieval::*;
use serde::Serialize;

/// Minimum Shtok Normalized Query Commitment (`0.25` in `Q16.16`) required to break silence.
pub const STARA_MIN_NQC_Q16: u64 = 16_384;

/// Minimum GhostCurrent Kirchhoff sink absorption (`0.0625` in `Q16.16`) before open-circuit veto.
pub const STARA_OPEN_CIRCUIT_FLOOR_Q16: u64 = GROUND_FLOOR_Q16;

/// Binary verdict of the 5-Gate STARA Precision & Silence Funnel.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum SurfacedDecision {
    Silent {
        gate: u8,
        reason: &'static str,
    },
    Surfaced {
        primary_turn_id: Option<String>,
        live_leaf_swapped: bool,
    },
}

/// Full proof-carrying output of `evaluate_stara_surfacing_q16`.
#[derive(Debug, Clone, Serialize)]
pub struct StaraSurfacingDecision {
    pub decision: SurfacedDecision,
    pub silent: bool,
    pub gate: u8,
    pub reason: &'static str,
    pub turns: Vec<RankedItem>,
    pub sessions: Vec<RankedItem>,
    pub standing_rules: Vec<RankedItem>,
    pub nqc_q16: u64,
    pub top0_q16: u64,
    pub top1_q16: u64,
    pub star_bit: u64,
    pub live_leaf_swapped: bool,
}

impl StaraSurfacingDecision {
    #[inline]
    pub fn is_silent(&self) -> bool {
        self.silent
    }

    fn silent(
        gate: u8,
        reason: &'static str,
        nqc_q16: u64,
        top0_q16: u64,
        top1_q16: u64,
        star_bit: u64,
    ) -> Self {
        Self {
            decision: SurfacedDecision::Silent { gate, reason },
            silent: true,
            gate,
            reason,
            turns: Vec::new(),
            sessions: Vec::new(),
            standing_rules: Vec::new(),
            nqc_q16,
            top0_q16,
            top1_q16,
            star_bit,
            live_leaf_swapped: false,
        }
    }
}

#[inline]
fn compute_turn_exact_mask(ix: &Index, plan: &QueryPlan, ti: usize) -> u64 {
    let Some(tr) = ix.turns.get(ti) else {
        return 0;
    };
    let bag = ix.turn_own_bags.get(ti);
    let mut mask = 0u64;
    for qt in &plan.terms {
        if !qt.exact_hit {
            continue;
        }
        let Some(g) = qt.group else {
            continue;
        };
        if g >= 64 {
            continue;
        }
        let in_turn = tr.content.contains(&qt.id)
            || bag.is_some_and(|b| {
                b.tf[0].get(&qt.id).copied().unwrap_or(0.0) > 0.0
                    || b.tf[1].get(&qt.id).copied().unwrap_or(0.0) > 0.0
            });
        if in_turn {
            mask |= 1u64 << g;
        }
    }
    mask
}

#[inline]
fn compute_topical_and_star_masks(ix: &Index, plan: &QueryPlan) -> (u64, u64) {
    let mut speaker_names: DetHashSet<String> = DetHashSet::default();
    for tr in ix.turns.iter().take(128) {
        let sp = tr.speaker.trim();
        if !sp.is_empty() && !sp.eq_ignore_ascii_case("user") && !sp.eq_ignore_ascii_case("assistant") {
            speaker_names.insert(sp.to_ascii_lowercase());
        }
    }
    let mut topical_mask = 0u64;
    let mut star_bit = 0u64;
    let mut best_df = u32::MAX;
    for qt in &plan.terms {
        let Some(g) = qt.group else {
            continue;
        };
        if g >= 64 {
            continue;
        }
        let g_word = plan.groups.get(g).map(String::as_str).unwrap_or("");
        if g_word.is_empty() || g_word.starts_with('\u{1}') || speaker_names.contains(g_word) {
            continue;
        }
        topical_mask |= 1u64 << g;
        if qt.exact_hit {
            let df = ix.s_stats.df.get(&qt.id).copied().unwrap_or(u32::MAX);
            if df > 0 && df < best_df {
                best_df = df;
                star_bit = 1u64 << g;
            }
        }
    }
    if topical_mask == 0 {
        for (g, gw) in plan.groups.iter().enumerate().take(64) {
            if !gw.starts_with('\u{1}') {
                topical_mask |= 1u64 << g;
            }
        }
    }
    (topical_mask, star_bit)
}

/// True when a superseding leaf purely retracts/cancels an earlier state without asserting
/// a positive replacement fact (`modality_mask & 0x02 != 0` with cessation cues and no `"instead"`/`"switched to"`).
fn turn_is_pure_retraction(ix: &Index, ti: usize) -> bool {
    let Some(tr) = ix.turns.get(ti) else {
        return true;
    };
    if (tr.modality_mask & 0x02) == 0 {
        return false;
    }
    let low = tr.body_for_headers.to_ascii_lowercase();
    // hardcode-scan: closed-class (affirmative replacement prepositions vs pure cessation adverbs)
    let has_positive_replacement = low.contains("switched to ")
        || low.contains("moved to ")
        || low.contains("changed to ")
        || low.contains("instead of ")
        || low.contains("rather than ")
        || low.contains("replaced with ");
    if has_positive_replacement {
        return false;
    }
    low.contains("no longer")
        || low.contains("not anymore")
        || low.contains("anymore")
        || low.contains("never mind")
        || low.contains("false alarm")
        || low.contains("outgrew")
        || low.contains("cleared up")
        || low.contains("stopped ")
        || low.contains("quit ")
}

/// Follows forward supersession edges (`t_new.supersedes_turns.contains(&cur)`) up to 16 hops
/// to resolve a superseded turn to its newest live leaf, or `None` if retracted/dead-end.
fn resolve_live_leaf_turn(ix: &Index, start_ti: usize) -> Option<(usize, bool)> {
    if !turn_is_superseded(ix, start_ti) {
        return (!turn_is_pure_retraction(ix, start_ti)).then_some((start_ti, false));
    }
    let mut cur = start_ti;
    for _ in 0..16 {
        let next_opt = (cur + 1..ix.turns.len())
            .rev()
            .find(|&cand| ix.turns[cand].supersedes_turns.contains(&cur));
        let Some(next_ti) = next_opt else {
            // Marked superseded (e.g., via Torrens/session edge) with no forward live leaf.
            return None;
        };
        cur = next_ti;
        if !turn_is_superseded(ix, cur) {
            return if turn_is_pure_retraction(ix, cur) {
                None
            } else {
                Some((cur, cur != start_ti))
            };
        }
    }
    None
}

/// Evaluates the 5-Gate STARA Precision & Silence Funnel in deterministic `Q16.16` fixed-point math.
pub fn evaluate_stara_surfacing_q16(
    ix: &Index,
    plan: &QueryPlan,
    res: &RankResult,
) -> StaraSurfacingDecision {
    let (topical_mask, star_bit) = compute_topical_and_star_masks(ix, plan);
    let q_reconstructed = plan.groups.join(" ");
    let q_toks: Vec<String> = plan
        .groups
        .iter()
        .filter(|g| !g.starts_with('\u{1}'))
        .cloned()
        .collect();

    // ---- Gate 5 (pre-evaluated for standing-rule exception in Gate 4):
    //      Stratified Standing-Rule Separation (64-bit Bloom + `rule_condition_matches`) ----
    let mut q_bloom = 0u64;
    let n_docs = (ix.t_own_stats.n as u32).max(1);
    let max_bloom_df = (n_docs / 8).clamp(4, 32);
    for qt in &plan.terms {
        if qt.exact_hit {
            let df = ix.t_own_stats.df.get(&qt.id).copied().unwrap_or(0);
            if df > 0 && df <= max_bloom_df {
                q_bloom |= 1u64 << (qt.id % 64);
            }
        }
    }
    let bloom_passes = ix.standing_register != 0 && (ix.standing_register & q_bloom) != 0;
    let mut gated_standing_rules: Vec<RankedItem> = Vec::new();
    if bloom_passes {
        for sr_item in &res.standing_rules {
            let matched_rule = ix.standing_rules.iter().find(|r| {
                let tid_ok = ix
                    .turns
                    .get(r.turn)
                    .is_some_and(|t| t.id == sr_item.id || ix.session_ids[r.session] == sr_item.session_id);
                tid_ok
                    && !turn_is_superseded(ix, r.turn)
                    && !turn_is_pure_retraction(ix, r.turn)
                    && rule_condition_matches(ix, r, plan, &q_toks)
            });
            if matched_rule.is_some()
                && !gated_standing_rules.iter().any(|x| x.id == sr_item.id)
            {
                gated_standing_rules.push(sr_item.clone());
            }
        }
    }
    let has_cond_standing_rule = !gated_standing_rules.is_empty();

    // ---- Gate 1: Hard PremiseCoverage (`ABSTAIN` or `open_circuit` / `< 4_096 Q16`) ----
    let pc = &res.premise_coverage;
    let open_circuit_low_current = pc.open_circuit
        || (pc.deficit_fired && pc.best_absorbed_q16 < STARA_OPEN_CIRCUIT_FLOOR_Q16);
    if pc.status == "ABSTAIN" || open_circuit_low_current || (res.turns.is_empty() && !has_cond_standing_rule) {
        if has_cond_standing_rule {
            return StaraSurfacingDecision {
                decision: SurfacedDecision::Surfaced {
                    primary_turn_id: None,
                    live_leaf_swapped: false,
                },
                silent: false,
                gate: 5,
                reason: "standing_rule_only",
                turns: Vec::new(),
                sessions: Vec::new(),
                standing_rules: gated_standing_rules,
                nqc_q16: 0,
                top0_q16: 0,
                top1_q16: 0,
                star_bit,
                live_leaf_swapped: false,
            };
        }
        return StaraSurfacingDecision::silent(
            1,
            "premise_abstain_or_open_circuit",
            0,
            0,
            0,
            star_bit,
        );
    }

    let mut turn_id_map: DetHashMap<&str, usize> =
        DetHashMap::with_capacity_and_hasher(ix.turns.len(), Default::default());
    for (ti, tr) in ix.turns.iter().enumerate() {
        turn_id_map.insert(tr.id.as_str(), ti);
    }

    // ---- Gate 2: Selective Entity / `star_bit` Anchor Guard ----
    let Some(first_turn_item) = res.turns.first() else {
        return StaraSurfacingDecision::silent(2, "empty_turn_candidates", 0, 0, 0, star_bit);
    };
    let Some(&t0_raw) = turn_id_map.get(first_turn_item.id.as_str()) else {
        return StaraSurfacingDecision::silent(2, "unindexed_top_turn", 0, 0, 0, star_bit);
    };
    let t0_exact = compute_turn_exact_mask(ix, plan, t0_raw);
    let witness_non_empty = !pc.witness_spine.is_empty();
    if (t0_exact & topical_mask) == 0 && !witness_non_empty && !has_cond_standing_rule {
        return StaraSurfacingDecision::silent(
            2,
            "missing_topical_or_star_anchor",
            0,
            0,
            0,
            star_bit,
        );
    }

    // ---- Gate 3: Strata Live-Leaf & Discourse-Echo Veto ----
    let mut vetted_turns: Vec<(usize, RankedItem)> = Vec::with_capacity(res.turns.len());
    let mut seen_ti: DetHashSet<usize> = DetHashSet::default();
    let mut live_leaf_swapped = false;

    for (rank_pos, item) in res.turns.iter().enumerate() {
        let Some(&orig_ti) = turn_id_map.get(item.id.as_str()) else {
            continue;
        };
        let Some((eff_ti, swapped)) = resolve_live_leaf_turn(ix, orig_ti) else {
            continue;
        };
        let tr = &ix.turns[eff_ti];
        // Veto backchannels, pure info questions, discourse closures, status decoys,
        // and standing policies leaking into the episodic turn channel unless condition-matched.
        if tr.is_backchannel
            || tr.is_pure_info_question
            || tr.is_short_question
            || is_status_metric_decoy(&tr.body_for_headers)
            || is_discourse_closure_or_meta_echo(ix, eff_ti, &q_reconstructed)
        {
            continue;
        }
        if tr.is_standing_policy
            && !ix
                .standing_rules
                .iter()
                .any(|r| r.turn == eff_ti && rule_condition_matches(ix, r, plan, &q_toks))
        {
            continue;
        }
        if !seen_ti.insert(eff_ti) {
            continue;
        }
        if swapped && rank_pos == 0 {
            live_leaf_swapped = true;
        }
        let eff_item = if swapped {
            let ex_mask = compute_turn_exact_mask(ix, plan, eff_ti);
            RankedItem {
                id: tr.id.clone(),
                session_id: ix.session_ids[tr.session].clone(),
                score: item.score,
                matched: matched_words(plan, ex_mask),
            }
        } else {
            item.clone()
        };
        vetted_turns.push((eff_ti, eff_item));
    }

    if vetted_turns.is_empty() {
        if has_cond_standing_rule {
            return StaraSurfacingDecision {
                decision: SurfacedDecision::Surfaced {
                    primary_turn_id: None,
                    live_leaf_swapped: false,
                },
                silent: false,
                gate: 5,
                reason: "standing_rule_only",
                turns: Vec::new(),
                sessions: Vec::new(),
                standing_rules: gated_standing_rules,
                nqc_q16: 0,
                top0_q16: 0,
                top1_q16: 0,
                star_bit,
                live_leaf_swapped: false,
            };
        }
        return StaraSurfacingDecision::silent(
            3,
            "superseded_retracted_or_discourse_veto",
            0,
            0,
            0,
            star_bit,
        );
    }

    // Re-verify Gate 2 on post-Gate-3 Slot 0 in case original `t0` was vetoed:
    let t0_eff = vetted_turns[0].0;
    let t0_eff_exact = compute_turn_exact_mask(ix, plan, t0_eff);
    if (t0_eff_exact & topical_mask) == 0 && !witness_non_empty && !has_cond_standing_rule {
        return StaraSurfacingDecision::silent(
            2,
            "post_veto_head_missing_topical_anchor",
            0,
            0,
            0,
            star_bit,
        );
    }

    // ---- Gate 4: Shtok NQC Commitment (`nqc_q16 > 16_384`) & `1.15x` Rank-1 Margin ----
    let mut raw_q16: Vec<u64> = res
        .turns
        .iter()
        .map(|t| ieee754_bits_to_q16(t.score.max(0.0).to_bits()))
        .filter(|&v| v > 0)
        .collect();
    // When a corpus has untaken background turns (`ix.turns.len() > raw_q16.len()`), include one
    // ambient noise baseline slot (`1 Q16`) so a sharp 1-or-2 hit peak against a quiet store reflects
    // true corpus dispersion while a flat multi-turn tie remains `<= 16_384`.
    if !raw_q16.is_empty() && raw_q16.len() < 4 && ix.turns.len() > raw_q16.len() {
        let pad = (ix.turns.len() - raw_q16.len()).min(3);
        for _ in 0..pad {
            raw_q16.push(1);
        }
    }
    let nqc_q16 = channel_nqc_weight_q16(&raw_q16, 5);
    let t0_q16 = ieee754_bits_to_q16(vetted_turns[0].1.score.max(0.0).to_bits());
    let s0_eff = ix.turns[t0_eff].session;
    // Compare Rank-1 against the strongest competing turn from a distinct episode/session
    // (or Rank-2 turn if single-session store) so same-episode Q/A dyad mates don't self-veto!
    let t1_q16 = vetted_turns
        .iter()
        .skip(1)
        .find(|&&(ti, _)| ix.turns[ti].session != s0_eff || ix.session_turns.len() == 1)
        .map(|(_, item)| ieee754_bits_to_q16(item.score.max(0.0).to_bits()))
        .unwrap_or(0);

    let unique_star_bit = star_bit != 0
        && (t0_eff_exact & star_bit) != 0
        && !vetted_turns
            .iter()
            .skip(1)
            .any(|&(ti, _)| ix.turns[ti].session != s0_eff && (compute_turn_exact_mask(ix, plan, ti) & star_bit) != 0);

    let t0_is_cond_rule = ix.turns[t0_eff].is_standing_policy
        && ix
            .standing_rules
            .iter()
            .any(|r| r.turn == t0_eff && rule_condition_matches(ix, r, plan, &q_toks));

    let margin_ok = t0_q16 > 0
        && (t1_q16 == 0
            || t0_q16.saturating_mul(20) >= t1_q16.saturating_mul(23)
            || unique_star_bit
            || has_cond_standing_rule
            || t0_is_cond_rule);
    let nqc_ok = nqc_q16 > STARA_MIN_NQC_Q16 || unique_star_bit || has_cond_standing_rule || t0_is_cond_rule;

    if !nqc_ok || !margin_ok {
        if has_cond_standing_rule {
            return StaraSurfacingDecision {
                decision: SurfacedDecision::Surfaced {
                    primary_turn_id: None,
                    live_leaf_swapped: false,
                },
                silent: false,
                gate: 5,
                reason: "standing_rule_only",
                turns: Vec::new(),
                sessions: Vec::new(),
                standing_rules: gated_standing_rules,
                nqc_q16,
                top0_q16: t0_q16,
                top1_q16: t1_q16,
                star_bit,
                live_leaf_swapped: false,
            };
        }
        return StaraSurfacingDecision::silent(
            4,
            "flat_nqc_or_rank1_margin_tie",
            nqc_q16,
            t0_q16,
            t1_q16,
            star_bit,
        );
    }

    let final_turns: Vec<RankedItem> = vetted_turns.into_iter().map(|(_, item)| item).collect();
    let surfaced_sess_ids: DetHashSet<&str> =
        final_turns.iter().map(|t| t.session_id.as_str()).collect();
    let final_sessions: Vec<RankedItem> = res
        .sessions
        .iter()
        .filter(|s| s.score > 0.0 && surfaced_sess_ids.contains(s.id.as_str()))
        .cloned()
        .collect();
    let primary_turn_id = final_turns.first().map(|t| t.id.clone());

    StaraSurfacingDecision {
        decision: SurfacedDecision::Surfaced {
            primary_turn_id,
            live_leaf_swapped,
        },
        silent: false,
        gate: 5,
        reason: "surfaced",
        turns: final_turns,
        sessions: final_sessions,
        standing_rules: gated_standing_rules,
        nqc_q16,
        top0_q16: t0_q16,
        top1_q16: t1_q16,
        star_bit,
        live_leaf_swapped,
    }
}

/// Persistent WASM-safe session state supporting incremental turn/session appends
/// and lazy deterministic index rebuilds across interactive companion turns.
pub struct VestigeSessionState {
    sessions: Vec<Session>,
    params: Params,
    cached_ix: Option<Index>,
    dirty: bool,
}

impl VestigeSessionState {
    pub fn new(params: Params) -> Self {
        Self {
            sessions: Vec::new(),
            params,
            cached_ix: None,
            dirty: true,
        }
    }

    pub fn from_sessions(sessions: Vec<Session>, params: Params) -> Self {
        let ix = build_index(&sessions, &params);
        Self {
            sessions,
            params,
            cached_ix: Some(ix),
            dirty: false,
        }
    }

    /// Appends or replaces a session by `session.id` and marks the index dirty for lazy rebuild.
    pub fn append_session(&mut self, session: Session) {
        if let Some(existing) = self.sessions.iter_mut().find(|s| s.id == session.id) {
            *existing = session;
        } else {
            self.sessions.push(session);
        }
        self.dirty = true;
    }

    /// Appends a single turn onto `session_id` (creating the session if new).
    pub fn append_turn(&mut self, session_id: &str, date: &str, timestamp: i64, turn: Turn) {
        if let Some(existing) = self.sessions.iter_mut().find(|s| s.id == session_id) {
            if existing.date.is_empty() && !date.is_empty() {
                existing.date = date.to_string();
            }
            if existing.timestamp == 0 && timestamp > 0 {
                existing.timestamp = timestamp;
            }
            if let Some(prev) = existing.turns.iter_mut().find(|t| !t.id.is_empty() && t.id == turn.id) {
                *prev = turn;
            } else {
                existing.turns.push(turn);
            }
        } else {
            self.sessions.push(Session {
                id: session_id.to_string(),
                date: date.to_string(),
                timestamp,
                turns: vec![turn],
            });
        }
        self.dirty = true;
    }

    #[inline]
    pub fn sessions_len(&self) -> usize {
        self.sessions.len()
    }

    #[inline]
    pub fn turns_len(&self) -> usize {
        self.sessions.iter().map(|s| s.turns.len()).sum()
    }

    pub fn ensure_index(&mut self) -> &Index {
        if self.dirty || self.cached_ix.is_none() {
            self.cached_ix = Some(build_index(&self.sessions, &self.params));
            self.dirty = false;
        }
        self.cached_ix.as_ref().expect("cached_ix initialized")
    }

    pub fn query(&mut self, q: &Query, top_k: usize) -> RankResult {
        let params = self.params;
        let ix = self.ensure_index();
        rank_one(ix, q, &params, top_k)
    }

    pub fn query_stara(&mut self, q: &Query, top_k: usize) -> StaraSurfacingDecision {
        let params = self.params;
        let ix = self.ensure_index();
        let plan = plan_query(ix, q, &params);
        let res = rank_one(ix, q, &params, top_k);
        evaluate_stara_surfacing_q16(ix, &plan, &res)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk_turn(id: &str, role: &str, content: &str) -> Turn {
        Turn {
            id: id.into(),
            role: role.into(),
            content: content.into(),
            links: Vec::new(),
            stability: 1.0,
        }
    }

    #[test]
    fn stara_5_gate_silences_unrelated_chatter_and_surfaces_anchored_live_leaf() {
        let mut state = VestigeSessionState::new(Params::default());
        state.append_turn(
            "s1",
            "2026/02/10 (Tue) 09:00",
            1_770_714_000,
            mk_turn("m1", "user", "Maya has a severe peanut allergy and carries an EpiPen."),
        );
        state.append_turn(
            "s2",
            "2026/02/12 (Thu) 18:00",
            1_770_919_200,
            mk_turn("m2", "user", "We deployed the Rust telemetry service on Tuesday."),
        );

        let silent = state.query_stara(
            &Query {
                text: "Can you help me debug a differential equation?".into(),
                date: String::new(),
            },
            5,
        );
        assert!(silent.is_silent(), "zero-overlap query must stay silent: {silent:?}");
        assert!(silent.turns.is_empty());

        let hit = state.query_stara(
            &Query {
                text: "What allergy does Maya have?".into(),
                date: String::new(),
            },
            5,
        );
        assert!(!hit.is_silent(), "exact entity + topic anchor must surface: {hit:?}");
        assert_eq!(hit.turns[0].id, "m1");
    }

    #[test]
    fn stara_gate4_silences_flat_identical_tie_without_unique_star_bit() {
        let mut state = VestigeSessionState::new(Params::default());
        for i in 0..4 {
            state.append_turn(
                &format!("s{i}"),
                "",
                1000 + i as i64,
                mk_turn(&format!("t{i}"), "user", "Weekly meeting notes scheduled on calendar."),
            );
        }
        let res = state.query_stara(
            &Query {
                text: "Weekly meeting notes".into(),
                date: String::new(),
            },
            5,
        );
        assert!(res.is_silent(), "4-way flat tie must be silenced by Gate 4 NQC/margin: {res:?}");
        assert_eq!(res.gate, 4);
    }
}
