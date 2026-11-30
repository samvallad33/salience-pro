//! Pure deterministic `Q16.16` integer `@1` & `@5` Condorcet turn/session gatekeeper.
//!
//! Zero learned weights, zero GBDT trees, zero vectors, zero LLMs:
//! 1. `QueryAt1Spec` + `build_query_at1_spec`: deterministic query entity, speaker, temporal,
//!    and WordNet/GeoNames/Wikidata answer-slot compilation,
//! 2. `eval_li_roth_turn`: Li & Roth (COLING 2002) fine answer-type congruence in integer math,
//! 3. HabitusMem (`2611.25855`) + MINDSET (`2610.08586`) scope-energy Rank-1 re-seating,
//! 4. `apply_anonymous_dialogue_at1_condorcet_q16`: 5-ballot Condorcet tournament (`Q16.16`)
//!    serving all dialogue callers cleanly without learned tree ensembles.

use crate::retrieval::fusion::kemeny_mrf::{ieee754_bits_to_q16, shannon_ic_q16};
use crate::retrieval::*;
use chrono::Datelike;
#[cfg(not(target_arch = "wasm32"))]
use std::io::Write;
#[cfg(not(target_arch = "wasm32"))]
use std::sync::OnceLock;

/// Feature vector dimensionality constant retained for Schulze beatpath ballot helpers.
pub const N_AT1_FEATS: usize = 48;

/// Unit `1.0` in `Q16.16` fixed-point representation.
const Q16_ONE_I64: i64 = 65_536;

#[cfg(not(target_arch = "wasm32"))]
fn at1_feat_dump_path() -> Option<&'static str> {
    static PATH: OnceLock<Option<String>> = OnceLock::new();
    PATH.get_or_init(|| {
        std::env::var("VESTIGE_AT1_FEAT_DUMP")
            .ok()
            .filter(|s| !s.trim().is_empty())
    })
    .as_deref()
}

#[cfg(not(target_arch = "wasm32"))]
fn maybe_dump_at1_condorcet(
    ix: &Index,
    q: &Query,
    final_turn_indices: &[usize],
    final_session_indices: &[usize],
) {
    let Some(dump_path) = at1_feat_dump_path() else {
        return;
    };
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(dump_path)
    {
        let rec = serde_json::json!({
            "query": q.text,
            "first_sess": ix.session_ids.first().map(String::as_str).unwrap_or(""),
            "n_sessions": ix.session_ids.len(),
            "n_turns": ix.turns.len(),
            "final_turn_ids": final_turn_indices.iter().map(|&ti| ix.turns[ti].id.as_str()).collect::<Vec<_>>(),
            "final_sess_ids": final_session_indices.iter().map(|&si| ix.session_ids[si].as_str()).collect::<Vec<_>>(),
        });
        let _ = writeln!(file, "{rec}");
    }
}

#[cfg(target_arch = "wasm32")]
#[inline]
fn maybe_dump_at1_condorcet(
    _ix: &Index,
    _q: &Query,
    _final_turn_indices: &[usize],
    _final_session_indices: &[usize],
) {
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(in crate::retrieval) enum LocKind {
    None,
    AnyPlace,
    Country,
    State,
    City,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(in crate::retrieval) enum NumKind {
    None,
    QtyOrFreq,
    HowLongDuration,
}

pub(in crate::retrieval) struct QueryAt1Spec {
    has_named_corpus: bool,
    queried_speakers: Vec<String>,
    conjoined_speakers: bool,
    non_sp_mask: u64,
    non_sp_cnt: u32,
    group_ic_q16: Vec<u64>,
    wn_bridge_by_group: Vec<(usize, DetHashSet<u32>)>,
    loc_kind: LocKind,
    time_when: bool,
    num_kind: NumKind,
    hum_who: bool,
    enty_vocab_ids: DetHashSet<u32>,
    enty_head_nouns: Vec<String>,
    geo_class_vocab_ids: DetHashSet<u32>,
    q_years: Vec<i32>,
    q_months: Vec<u32>,
    q_seasons: Vec<&'static str>,
    has_bound_temp_prep: bool,
    past_override: bool,
    q_entity_ids: DetHashSet<u32>,
}

impl QueryAt1Spec {
    pub(in crate::retrieval) fn has_wh_answer_class(&self) -> bool {
        self.loc_kind != LocKind::None
            || self.time_when
            || self.num_kind != NumKind::None
            || self.hum_who
            || !self.enty_head_nouns.is_empty()
    }

    pub(in crate::retrieval) fn virtual_query_vocab_ids(&self) -> Vec<u32> {
        let mut out: Vec<u32> = Vec::new();
        for (_, set) in &self.wn_bridge_by_group {
            for &id in set {
                out.push(id);
            }
        }
        for &id in &self.enty_vocab_ids {
            out.push(id);
        }
        for &id in &self.geo_class_vocab_ids {
            out.push(id);
        }
        for &id in &self.q_entity_ids {
            out.push(id);
        }
        out.sort_unstable();
        out.dedup();
        out
    }
}

// hardcode-scan: closed-class (English cardinal, ordinal, and frequency function words)
const CLOSED_NUMBER_WORDS: &[&str] = &[
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
    "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen",
    "nineteen", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety",
    "hundred", "thousand", "million", "once", "twice", "thrice", "couple", "few", "several",
    "single", "double", "triple", "half", "daily", "weekly", "monthly", "yearly", "annually",
];

// hardcode-scan: closed-class (temporal duration unit nouns for how-long queries)
const CLOSED_DURATION_UNITS: &[&str] = &[
    "second", "seconds", "minute", "minutes", "hour", "hours", "day", "days", "week", "weeks",
    "month", "months", "year", "years", "decade", "decades", "semester", "semesters",
];

// hardcode-scan: closed-class (first-person pronouns for speaker self-report attribution)
const FIRST_PERSON_TOKS: &[&str] = &[
    "i", "i'm", "i've", "i'd", "i'll", "im", "ive", "my", "me", "mine", "myself", "we", "we're",
    "we've", "we'll", "our", "us", "ours",
];

// hardcode-scan: closed-class (second-person pronouns for partner-advice attribution)
const SECOND_PERSON_TOKS: &[&str] = &[
    "you", "your", "yours", "yourself", "you're", "you've", "you'd", "you'll", "youre", "youve",
];

fn season_of_month(month: u32) -> &'static str {
    match month {
        3..=5 => "SP",
        6..=8 => "SU",
        9..=11 => "FA",
        _ => "WI",
    }
}

pub(in crate::retrieval) fn build_query_at1_spec(ix: &Index, plan: &QueryPlan, q: &Query) -> QueryAt1Spec {
    let mut corpus_speakers: Vec<String> = Vec::new();
    for tr in ix.turns.iter().take(96) {
        let sp = tr.speaker.as_str();
        if !sp.is_empty() && sp != "user" && sp != "assistant" {
            let sl = sp.to_ascii_lowercase();
            if !corpus_speakers.contains(&sl) {
                corpus_speakers.push(sl);
            }
        }
    }
    let has_named_corpus = !corpus_speakers.is_empty();
    let nick_bind = ix.nicks.bindings_in(&q.text);
    let cased_words: Vec<&str> = q.text.split_whitespace().collect();
    let is_surname_collision = |sp_low: &str| -> bool {
        cased_words.windows(2).any(|w2| {
            let first = w2[0].trim_matches(|c: char| !c.is_alphanumeric());
            let second = w2[1].trim_matches(|c: char| !c.is_alphanumeric());
            first.eq_ignore_ascii_case(sp_low)
                && second.len() >= 2
                && second.chars().next().is_some_and(char::is_uppercase)
                && !corpus_speakers.iter().any(|s| s.eq_ignore_ascii_case(second))
        })
    };

    let mut queried_speakers: Vec<String> = Vec::new();
    let mut conjoined_speakers = false;
    if has_named_corpus {
        for sp in &corpus_speakers {
            let mentioned = c2_query_mentions_speaker(&q.text, sp)
                || nick_bind.values().any(|full| full.eq_ignore_ascii_case(sp));
            if mentioned && !is_surname_collision(sp) {
                if c2_speaker_conjoined(&q.text, sp) {
                    conjoined_speakers = true;
                }
                if !queried_speakers.contains(sp) {
                    queried_speakers.push(sp.clone());
                }
            }
        }
        if queried_speakers.len() >= 2 {
            conjoined_speakers = true;
        }
    }

    let g_cnt = plan.groups.len().min(64);
    let n_turns = (ix.turns.len() as u32).max(1);
    let mut group_ic_q16 = vec![Q16_ONE_I64 as u64; g_cnt];
    for qt in &plan.terms {
        if let Some(g) = qt.group
            && g < g_cnt
        {
            let df = ix.t_own_stats.df.get(&qt.id).copied().unwrap_or(0);
            let ic = shannon_ic_q16(n_turns, df);
            if ic > group_ic_q16[g] {
                group_ic_q16[g] = ic;
            }
        }
    }

    let mut non_sp_mask: u64 = 0;
    let mut wn_bridge_by_group: Vec<(usize, DetHashSet<u32>)> = Vec::new();
    for (gi, g_word) in plan.groups.iter().take(64).enumerate() {
        let is_sp = corpus_speakers.iter().any(|sp| sp.eq_ignore_ascii_case(g_word))
            || nick_bind.contains_key(g_word.as_str());
        if !is_sp {
            non_sp_mask |= 1u64 << gi;
            let mut bridge_ids: DetHashSet<u32> = DetHashSet::default();
            for (lem, w_u16) in crate::wordnet::full_lexicon_neighbors(g_word) {
                if w_u16 >= 70 {
                    if let Some(id) = ix.vocab.get(lem) {
                        bridge_ids.insert(id);
                    }
                    if lem.is_ascii() && lem.len() >= 7 {
                        for plen in [3usize, 4] {
                            if let Some(pid) = ix.vocab.get(&lem[..plen]) {
                                let pdf = ix.t_own_stats.df.get(&pid).copied().unwrap_or(0);
                                if (1..=8).contains(&pdf) {
                                    bridge_ids.insert(pid);
                                }
                            }
                        }
                    }
                }
            }
            for (cn_lem, _) in crate::conceptnet::two_hop_neighbors(g_word, 20) {
                if let Some(id) = ix.vocab.get(cn_lem) {
                    bridge_ids.insert(id);
                }
            }
            if (1..=5).contains(&crate::wordnet::senses(g_word).len()) {
                for inst in crate::wordnet::class_to_instances(g_word, 2) {
                    if let Some(id) = ix.vocab.get(inst) {
                        bridge_ids.insert(id);
                    }
                    let st = stem(inst);
                    if let Some(sid) = ix.vocab.get(&stem_term(&st)) {
                        bridge_ids.insert(sid);
                    }
                }
            }
            if g_word.is_ascii() && g_word.len() >= 7 {
                for plen in [3usize, 4] {
                    if let Some(pid) = ix.vocab.get(&g_word[..plen]) {
                        let pdf = ix.t_own_stats.df.get(&pid).copied().unwrap_or(0);
                        if (1..=8).contains(&pdf) {
                            bridge_ids.insert(pid);
                        }
                    }
                }
            }
            if !bridge_ids.is_empty() {
                wn_bridge_by_group.push((gi, bridge_ids));
            }
        }
    }

    let q_toks = raw_tokens(&q.text);
    let slots = wh_slots(&q.text);
    let has_phrase = |a: &str, b: &str| q_toks.windows(2).any(|p| p[0] == a && p[1] == b);

    // Extract WH nominal head ("what/which [kind/type/sort of] [mod] <head>")
    let mut wh_heads: Vec<String> = Vec::new();
    for (idx, tok) in q_toks.iter().enumerate() {
        if matches!(tok.as_str(), "what" | "which") {
            let mut j = idx + 1;
            if j + 1 < q_toks.len()
                && matches!(
                    q_toks[j].as_str(),
                    "kind" | "kinds" | "type" | "types" | "sort" | "sorts"
                )
                && q_toks[j + 1] == "of"
            {
                j += 2;
            }
            for cand in q_toks.iter().skip(j).take(2) {
                // hardcode-scan: closed-class (English auxiliaries and determiners terminating WH NP)
                if matches!(
                    cand.as_str(),
                    "did" | "does" | "do" | "is" | "are" | "was" | "were" | "will" | "would"
                        | "could" | "should" | "might" | "may" | "has" | "have" | "had" | "a"
                        | "an" | "the" | "to" | "in" | "on" | "at" | "for" | "from" | "with"
                ) {
                    break;
                }
                if !corpus_speakers.iter().any(|sp| sp.eq_ignore_ascii_case(cand)) && is_content(cand)
                {
                    wh_heads.push(cand.clone());
                }
            }
        }
    }

    let mut loc_kind = if (slots & WH_PLACE) != 0 {
        LocKind::AnyPlace
    } else {
        LocKind::None
    };
    let mut geo_class_vocab_ids: DetHashSet<u32> = DetHashSet::default();
    for h in &wh_heads {
        if !crate::geonames::geo_class_instances(h).is_empty() {
            loc_kind = match h.as_str() {
                "country" | "countries" | "nation" | "nations" | "homeland" => LocKind::Country,
                "state" | "states" | "province" | "provinces" | "region" | "regions" => {
                    LocKind::State
                }
                _ => LocKind::City,
            };
            for inst in crate::geonames::geo_class_instances(h) {
                if let Some(id) = ix.vocab.get(inst) {
                    geo_class_vocab_ids.insert(id);
                }
            }
        }
    }

    let time_when = (slots & WH_TIME) != 0
        || wh_heads.iter().any(|h| {
            matches!(
                h.as_str(),
                "date" | "day" | "month" | "year" | "time" | "season" | "weekend"
            )
        });
    let is_how_long = has_phrase("how", "long");
    let num_kind = if is_how_long {
        NumKind::HowLongDuration
    } else if (slots & WH_QTY) != 0
        || has_phrase("how", "old")
        || has_phrase("what", "age")
        || has_phrase("how", "far")
    {
        NumKind::QtyOrFreq
    } else {
        NumKind::None
    };
    let hum_who = (slots & WH_PERSON) != 0;

    let mut enty_vocab_ids: DetHashSet<u32> = DetHashSet::default();
    let mut enty_head_nouns: Vec<String> = Vec::new();
    if loc_kind == LocKind::None && !time_when && num_kind == NumKind::None && !hum_who {
        for h in &wh_heads {
            if h.len() >= 3 && !crate::wordnet::senses(h).is_empty() {
                enty_head_nouns.push(h.clone());
                for inst in crate::wordnet::class_to_instances(h, 2) {
                    if let Some(id) = ix.vocab.get(inst) {
                        enty_vocab_ids.insert(id);
                    }
                }
                for (nbr, w_u16) in crate::wordnet::full_lexicon_neighbors(h) {
                    if w_u16 >= 72
                        && let Some(id) = ix.vocab.get(nbr)
                    {
                        enty_vocab_ids.insert(id);
                    }
                }
            }
        }
    }

    let mut q_years: Vec<i32> = Vec::new();
    let mut q_months: Vec<u32> = Vec::new();
    let mut q_seasons: Vec<&'static str> = Vec::new();
    for (i, tok) in q_toks.iter().enumerate() {
        if tok.len() == 4
            && tok.bytes().all(|b| b.is_ascii_digit())
            && let Ok(y) = tok.parse::<i32>()
            && (1900..=2099).contains(&y)
            && !q_years.contains(&y)
        {
            q_years.push(y);
        }
        if let Some((m, ambig)) = month_index(tok) {
            let prev = i.checked_sub(1).map(|k| q_toks[k].as_str()).unwrap_or("");
            // hardcode-scan: closed-class (temporal prepositions introducing month names)
            let valid_m = !ambig
                || matches!(
                    prev,
                    "in" | "on" | "of" | "during" | "since" | "before" | "after" | "early" | "late" | "mid" | "last" | "this"
                )
                || q_toks
                    .get(i + 1)
                    .is_some_and(|nx| nx.bytes().all(|b| b.is_ascii_digit()));
            if valid_m && !q_months.contains(&m) {
                q_months.push(m);
            }
        }
        let sc_opt = match tok.as_str() {
            "summer" => Some(("SU", false)),
            "winter" => Some(("WI", false)),
            "autumn" => Some(("FA", false)),
            "spring" => Some(("SP", true)),
            "fall" => Some(("FA", true)),
            _ => None,
        };
        if let Some((sc, ambig_s)) = sc_opt {
            let prev = i.checked_sub(1).map(|k| q_toks[k].as_str()).unwrap_or("");
            let prev2 = i.checked_sub(2).map(|k| q_toks[k].as_str()).unwrap_or("");
            if (!ambig_s
                || matches!(prev, "in" | "during" | "last" | "this" | "every" | "early" | "late")
                || (prev == "the" && matches!(prev2, "in" | "during")))
                && !q_seasons.contains(&sc)
            {
                q_seasons.push(sc);
            }
        }
    }
    let has_bound_temp_prep = q_toks
        .iter()
        .any(|w| matches!(w.as_str(), "before" | "after" | "since" | "until" | "prior" | "between"));
    // hardcode-scan: closed-class (past temporal override adverbs)
    let past_override = q_toks.iter().any(|w| {
        matches!(
            w.as_str(),
            "before" | "previously" | "originally" | "earlier" | "initial" | "initially" | "former" | "formerly"
        )
    }) || has_phrase("used", "to");

    let mut q_entity_ids: DetHashSet<u32> = DetHashSet::default();
    for w in &q_toks {
        if let Some(eid) = ix.vocab.get(&format!("\u{1}ent:{w}")) {
            q_entity_ids.insert(eid);
        }
        if let Some(id) = ix.vocab.get(w) {
            q_entity_ids.insert(id);
        }
    }

    QueryAt1Spec {
        has_named_corpus,
        queried_speakers,
        conjoined_speakers,
        non_sp_mask,
        non_sp_cnt: non_sp_mask.count_ones(),
        group_ic_q16,
        wn_bridge_by_group,
        loc_kind,
        time_when: time_when && !is_how_long,
        num_kind,
        hum_who,
        enty_vocab_ids,
        enty_head_nouns,
        geo_class_vocab_ids,
        q_years,
        q_months,
        q_seasons,
        has_bound_temp_prep,
        past_override,
        q_entity_ids,
    }
}


pub(in crate::retrieval) fn eval_li_roth_turn(ix: &Index, spec: &QueryAt1Spec, ti: usize) -> (i32, i32) {
    let t = &ix.turns[ti];
    let prose = t.body_for_headers.as_str();
    let prose_toks = raw_tokens(prose);

    let has_cardinal = prose_toks
        .iter()
        .any(|w| CLOSED_NUMBER_WORDS.contains(&w.as_str()));
    let has_num_any = t.form_digit || t.has_numeric || has_cardinal;
    let mut dur_exact = 0i32;
    match spec.num_kind {
        NumKind::HowLongDuration => {
            let has_unit_pair = prose_toks.windows(2).any(|p| {
                let n_ok = p[0].bytes().all(|b| b.is_ascii_digit())
                    || CLOSED_NUMBER_WORDS.contains(&p[0].as_str());
                n_ok && CLOSED_DURATION_UNITS.contains(&p[1].as_str())
            }) || prose_toks.iter().any(|w| w == "since");
            dur_exact = if has_unit_pair {
                2
            } else if has_num_any {
                1
            } else {
                -1
            };
        }
        NumKind::QtyOrFreq => {
            dur_exact = if has_num_any { 1 } else { -1 };
        }
        NumKind::None => {}
    }

    let has_any_class = spec.loc_kind != LocKind::None
        || spec.time_when
        || spec.num_kind != NumKind::None
        || spec.hum_who
        || !spec.enty_head_nouns.is_empty();
    if !has_any_class {
        return (0, dur_exact);
    }

    if spec.loc_kind != LocKind::None {
        if !spec.geo_class_vocab_ids.is_empty() {
            let exact_geo = prose_toks.iter().any(|w| {
                ix.vocab
                    .get(w)
                    .is_some_and(|id| spec.geo_class_vocab_ids.contains(&id))
            });
            if exact_geo {
                return (2, dur_exact);
            }
        }
        let any_geo_prose = prose_toks.iter().any(|w| {
            w.len() >= 3
                && !spec.q_entity_ids.contains(&ix.vocab.get(w).unwrap_or(u32::MAX))
                && (!crate::geonames::geo_neighbors(w).is_empty()
                    || crate::wikidata::has_source(w)
                    || crate::wordnet::upward_hypernyms(w, 3)
                        .iter()
                        .any(|&h| matches!(h, "location" | "region" | "structure" | "facility")))
        });
        if any_geo_prose {
            return (2, dur_exact);
        }
        if t.has_spatial || t.form_midcap {
            return (1, dur_exact);
        }
        return (-1, dur_exact);
    }

    if spec.time_when {
        let inline_d = inline_date_tokens(prose);
        if !inline_d.is_empty() || t.form_clock {
            return (2, dur_exact);
        }
        if t.has_temporal {
            return (1, dur_exact);
        }
        return (-1, dur_exact);
    }

    if spec.num_kind != NumKind::None {
        return (dur_exact, dur_exact);
    }

    if spec.hum_who {
        let novel_ent = t
            .entities
            .iter()
            .any(|eid| !spec.q_entity_ids.contains(eid));
        let person_noun = prose_toks.iter().any(|w| {
            w.len() >= 3
                && !spec.q_entity_ids.contains(&ix.vocab.get(w).unwrap_or(u32::MAX))
                && crate::wordnet::upward_hypernyms(w, 3)
                    .iter()
                    .any(|&h| matches!(h, "person" | "relative" | "organization"))
        });
        if novel_ent || person_noun {
            return (2, dur_exact);
        }
        if t.form_midcap || t.form_handle {
            return (1, dur_exact);
        }
        return (-1, dur_exact);
    }

    if !spec.enty_head_nouns.is_empty() {
        let prose_hit = ix.turn_own_bags[ti]
            .tf[0]
            .keys()
            .chain(ix.turn_own_bags[ti].tf[1].keys())
            .any(|id| !spec.q_entity_ids.contains(id) && spec.enty_vocab_ids.contains(id));
        if prose_hit {
            return (2, dur_exact);
        }
        let hyper_hit = prose_toks.iter().any(|w| {
            w.len() >= 3
                && !spec.q_entity_ids.contains(&ix.vocab.get(w).unwrap_or(u32::MAX))
                && spec.enty_head_nouns.iter().any(|hn| {
                    crate::wordnet::upward_hypernyms(w, 4)
                        .iter()
                        .any(|&anc| anc == hn.as_str())
                })
        });
        if hyper_hit {
            return (2, dur_exact);
        }
        let blip_hit = ix.turn_own_bags[ti]
            .tf[2]
            .keys()
            .any(|id| !spec.q_entity_ids.contains(id) && spec.enty_vocab_ids.contains(id));
        if blip_hit {
            return (1, dur_exact);
        }
        return (-1, dur_exact);
    }

    (0, dur_exact)
}


struct AnonCondorcetCtx<'a> {
    ix: &'a Index,
    plan: &'a QueryPlan,
    eff_it: &'a QueryIntent,
    q: &'a Query,
    t_scene: &'a [f32],
    t_own: &'a [f32],
    t_exact_mask: &'a [u64],
    s_score: &'a [f32],
    bridge_boost: &'a [f32],
}

// hardcode-scan: closed-class (revision, state-update, and correction markers)
const CLOSED_REVISION_CUES: &[&str] = &[
    "actually",
    "instead",
    "anymore",
    "switched",
    "changed",
    "updated",
    "updating",
    "revised",
    "adjusted",
    "increased",
    "decreased",
    "extended",
    "replaced",
    "postponed",
    "rescheduled",
];

fn turn_has_revision_cue(text: &str) -> bool {
    let low = text.to_ascii_lowercase();
    if low.contains("no longer") || low.contains("instead of") || low.contains("rather than") {
        return true;
    }
    raw_tokens(&low)
        .iter()
        .any(|w| CLOSED_REVISION_CUES.contains(&w.as_str()))
}

fn turns_share_rare_slot_anchor(ix: &Index, t_a: usize, t_b: usize) -> bool {
    let ns = ix.session_turns.len().max(1);
    let hub_df = ((ns / 3).clamp(4, 32)) as u32;
    let a = &ix.turns[t_a];
    let b = &ix.turns[t_b];
    if a.entities.iter().any(|e| {
        b.entities.contains(e) && ix.s_stats.df.get(e).copied().unwrap_or(0) <= hub_df
    }) {
        return true;
    }
    a.content.iter().any(|c| {
        b.content.contains(c) && (1..=hub_df).contains(&ix.s_stats.df.get(c).copied().unwrap_or(0))
    })
}

/// Deterministic 5-ballot Condorcet `@1` verifier for anonymous User/Assistant dialogues.
/// Strictly reorders within `0..5` (or inserts a latest-leaf revision ahead while keeping `@5`
/// intact) and preserves `@5` membership on Rank-1 user-source recovery.
fn apply_anonymous_dialogue_at1_condorcet_q16(
    ctx: &AnonCondorcetCtx<'_>,
    final_turn_indices: &mut Vec<usize>,
    final_session_indices: &mut Vec<usize>,
    k: usize,
) {
    let w = final_turn_indices.len().min(5);
    if w < 2 {
        return;
    }
    let ix = ctx.ix;
    let spec = build_query_at1_spec(ix, ctx.plan, ctx.q);
    let sight_of = |s: usize| -> u64 {
        let sc = ctx.s_score.get(s).copied().unwrap_or(0.0)
            + ctx.bridge_boost.get(s).copied().unwrap_or(0.0);
        ieee754_bits_to_q16(sc.to_bits())
    };
    let role_ok = |ti: usize| -> bool {
        let tr = &ix.turns[ti];
        if ctx.eff_it.assistant_attribution {
            tr.field == 1
        } else if spec.has_named_corpus && !spec.queried_speakers.is_empty() {
            spec.queried_speakers
                .iter()
                .any(|qs| qs.eq_ignore_ascii_case(&tr.speaker))
                && (!tr.is_question || tr.content.len() >= 6)
        } else {
            tr.field == 0 && (!tr.is_question || tr.content.len() >= 6)
        }
    };
    let self_share_of = |ti: usize| -> u64 {
        let own = ieee754_bits_to_q16(ctx.t_own.get(ti).copied().unwrap_or(0.0).to_bits());
        let scn = ieee754_bits_to_q16(ctx.t_scene.get(ti).copied().unwrap_or(0.0).to_bits()).max(1);
        own.saturating_mul(65_536) / scn
    };

    let mut q_mask_full = 0u64;
    for qt in &ctx.plan.terms {
        if qt.exact_hit
            && let Some(g) = qt.group
            && g < 64
        {
            q_mask_full |= 1u64 << g;
        }
    }

    let q_low = ctx.q.text.trim_start().to_ascii_lowercase();
    let q_toks = raw_tokens(&ctx.q.text);
    let is_history_or_agg = q_low.starts_with("have i ")
        || q_low.starts_with("have we ")
        || q_low.contains("did i ")
        || q_low.contains("did we ")
        || q_toks
            .iter()
            .any(|w| matches!(w.as_str(), "between" | "across" | "compare" | "compared" | "both"));

    // Protect a condition-matched StandingRule OR an active user preference directive already
    // seated at Slot 0 on procedural/advice queries so downstream Condorcet never undoes Wave 3!
    {
        let t0_guard = final_turn_indices[0];
        let t0_cond_rule = ix.turns[t0_guard].is_standing_policy
            && !turn_is_superseded(ix, t0_guard)
            && ix
                .standing_rules
                .iter()
                .any(|r| r.turn == t0_guard && rule_condition_matches(ix, r, ctx.plan, &q_toks));
        let is_adv_or_pref_q = !is_history_or_agg
            && !ctx.eff_it.temporal
            && !ctx.eff_it.is_event_sequence
            && (ctx.eff_it.preference
                || crate::retrieval::seating::constraint_density_q16::is_advice_or_preference_query(
                    &ctx.q.text,
                )
                || q_low.starts_with("can you help me ")
                || q_low.starts_with("can you walk me through")
                || q_low.starts_with("can you show me how")
                || q_low.starts_with("can you explain step by step")
                || q_low.starts_with("i'm planning ")
                || q_low.starts_with("i'm looking ")
                || q_low.starts_with("i'm working on ")
                || q_low.starts_with("i'm trying to ")
                || q_low.starts_with("i'm preparing ")
                || q_low.starts_with("i want to set up "));
        let t0_active_pref = is_adv_or_pref_q
            && ix.preference_directive_turns.contains(&t0_guard)
            && !turn_is_superseded(ix, t0_guard);
        if t0_cond_rule || t0_active_pref {
            return;
        }
    }

    // 0. Session-to-Turn Slot-0 Coherence Sync (`!has_named_speakers_eff`):
    //    When Rank-1 turn `t0` is a stray standing-policy rule on a non-rule query OR belongs
    //    to a lower-ranked session while `final_session_indices[0]`'s turn sits in Slots `1..5`
    //    with comparable/better coverage, seat `final_session_indices[0]`'s turn at Rank 1.
    if let Some(&s_head) = final_session_indices.first() {
        let t0_cur = final_turn_indices[0];
        let t0_is_stray_rule = ix.turns[t0_cur].is_standing_policy
            && !ctx.eff_it.task_under_rules
            && !ix
                .standing_rules
                .iter()
                .any(|r| r.turn == t0_cur && rule_condition_matches(ix, r, ctx.plan, &q_toks));
        if t0_is_stray_rule || ix.turns[t0_cur].session != s_head {
            let own0_c = ieee754_bits_to_q16(ctx.t_own.get(t0_cur).copied().unwrap_or(0.0).to_bits());
            let ex0_c = (ctx.t_exact_mask.get(t0_cur).copied().unwrap_or(0) & q_mask_full).count_ones();
            let mut head_slot: Option<(usize, u32, u64)> = None;
            for (slot, &tc) in final_turn_indices.iter().enumerate().take(w).skip(1) {
                let trc = &ix.turns[tc];
                if trc.is_backchannel || trc.is_standing_policy || turn_is_superseded(ix, tc) {
                    continue;
                }
                if !t0_is_stray_rule && trc.session != s_head {
                    continue;
                }
                if !ctx.eff_it.assistant_attribution
                    && (trc.field != 0 || trc.is_pure_info_question)
                {
                    continue;
                }
                let ownc = ieee754_bits_to_q16(ctx.t_own.get(tc).copied().unwrap_or(0.0).to_bits());
                let exc = (ctx.t_exact_mask.get(tc).copied().unwrap_or(0) & q_mask_full).count_ones();
                let sync_ok = t0_is_stray_rule
                    || (exc >= ex0_c && ownc.saturating_mul(100) >= own0_c.saturating_mul(72))
                    || (exc > ex0_c && ownc > 0);
                if sync_ok && head_slot.is_none_or(|(_, be, bo)| (exc, ownc) > (be, bo)) {
                    head_slot = Some((slot, exc, ownc));
                }
            }
            if let Some((win_slot, _, _)) = head_slot {
                final_turn_indices[..=win_slot].rotate_right(1);
            } else if !ctx.eff_it.assistant_attribution
                && let Some(members) = ix.session_turns.get(s_head)
            {
                let mut best_direct: Option<(usize, u32, u64)> = None;
                for &tc in members {
                    if tc == t0_cur {
                        continue;
                    }
                    let trc = &ix.turns[tc];
                    if trc.field != 0
                        || trc.is_pure_info_question
                        || trc.is_backchannel
                        || trc.is_standing_policy
                        || turn_is_superseded(ix, tc)
                    {
                        continue;
                    }
                    let ownc =
                        ieee754_bits_to_q16(ctx.t_own.get(tc).copied().unwrap_or(0.0).to_bits());
                    let exc =
                        (ctx.t_exact_mask.get(tc).copied().unwrap_or(0) & q_mask_full).count_ones();
                    if exc == 0 {
                        continue;
                    }
                    let sync_ok = t0_is_stray_rule
                        || (exc > ex0_c && ownc > 0);
                    if sync_ok && best_direct.is_none_or(|(_, be, bo)| (exc, ownc) > (be, bo)) {
                        best_direct = Some((tc, exc, ownc));
                    }
                }
                if let Some((win_ti, _, _)) = best_direct {
                    if let Some(pos) = final_turn_indices.iter().position(|&x| x == win_ti) {
                        final_turn_indices.remove(pos);
                    }
                    final_turn_indices.insert(0, win_ti);
                }
            }
        }
    }
    let t0 = final_turn_indices[0];
    let s0 = ix.turns[t0].session;

    // 1. User-Source Recovery over Assistant Echo (`!assistant_attribution`):
    //    When Rank 1 is an assistant turn (`field == 1`) and its preceding same-session user
    //    source (`field == 0`, declarative or substantive multi-clause question) sits inside Top-5,
    //    preferring non-superseded user turns (`>= 28%` own score on immediate parent `pc+1 == p0`),
    //    restore the originating user turn to Rank 1 while preserving Top-5 membership.
    if !ctx.eff_it.assistant_attribution && ix.turns[t0].field == 1 {
        let own0 = ieee754_bits_to_q16(ctx.t_own.get(t0).copied().unwrap_or(0.0).to_bits());
        let ex0 = ctx.t_exact_mask.get(t0).copied().unwrap_or(0) & q_mask_full;
        let pos0 = turn_pos(ix, t0);
        let mut user_src_slot: Option<(usize, bool, u32, u64)> = None;
        for (slot, &tc) in final_turn_indices.iter().enumerate().take(w).skip(1) {
            let trc = &ix.turns[tc];
            let substantive_user = !trc.is_question || trc.content.len() >= 6;
            if trc.field != 0 || !substantive_user || trc.is_backchannel {
                continue;
            }
            if trc.session != s0 && tc + 1 != t0 {
                continue;
            }
            let direct_parent = tc + 1 == t0
                || match (turn_pos(ix, tc), pos0) {
                    (Some(pc), Some(p0)) => pc < p0 && p0 - pc == 1,
                    _ => false,
                };
            let near_prev = direct_parent
                || match (turn_pos(ix, tc), pos0) {
                    (Some(pc), Some(p0)) => pc < p0 && p0 - pc <= 2,
                    _ => false,
                };
            if !near_prev {
                continue;
            }
            let ownc = ieee754_bits_to_q16(ctx.t_own.get(tc).copied().unwrap_or(0.0).to_bits());
            if ownc == 0 {
                continue;
            }
            let exc = ctx.t_exact_mask.get(tc).copied().unwrap_or(0) & q_mask_full;
            let cov_match = (exc & ex0) == ex0
                || ownc.saturating_mul(100) >= own0.saturating_mul(58)
                || (direct_parent
                    && exc != 0
                    && (ownc.saturating_mul(100) >= own0.saturating_mul(25)
                        || exc.count_ones() >= 2));
            if cov_match {
                let fresh = !turn_is_superseded(ix, tc);
                let bits = exc.count_ones();
                if user_src_slot.is_none_or(|(_, bf, bb, bo)| (fresh, bits, ownc) > (bf, bb, bo)) {
                    user_src_slot = Some((slot, fresh, bits, ownc));
                }
            }
        }
        if let Some((win_slot, _, _, _)) = user_src_slot {
            final_turn_indices[..=win_slot].rotate_right(1);
        }
    }

    // 2. Closed-Class Revision-Cue + Latest-Leaf Override at Rank 1 (current-state updates):
    //    When the query asks for current state (`!past_override && !is_history_or_agg`), if a newer
    //    non-superseded user declarative in Top-10 shares the entity/slot signature with `t0` and
    //    either carries a closed-class revision cue or supersedes `t0`, seat the newest leaf at #1.
    let t0_now = final_turn_indices[0];
    let s0_now = ix.turns[t0_now].session;
    let ts0_now = ix.session_ts.get(s0_now).copied().unwrap_or(0);
    if !spec.past_override
        && !ctx.eff_it.is_event_sequence
        && !ctx.eff_it.assistant_attribution
        && !is_history_or_agg
        && final_turn_indices.len() >= 2
    {
        let own0_now = ieee754_bits_to_q16(ctx.t_own.get(t0_now).copied().unwrap_or(0.0).to_bits());
        let sight0_now = sight_of(s0_now);
        let ex0_now = ctx.t_exact_mask.get(t0_now).copied().unwrap_or(0) & q_mask_full;
        let sup0_now = turn_is_superseded(ix, t0_now)
            || ix.torrens_superseded.get(t0_now).copied().unwrap_or(false);
        let top_scan = final_turn_indices.len().min(10);
        let mut best_rev: Option<(bool, usize, usize)> = None;
        for (slot, &tc) in final_turn_indices.iter().enumerate().take(top_scan).skip(1) {
            let trc = &ix.turns[tc];
            let substantive_user = !trc.is_question || trc.content.len() >= 6;
            if trc.field != 0 || !substantive_user || trc.is_backchannel || turn_is_superseded(ix, tc) {
                continue;
            }
            if spec.has_named_corpus && !trc.speaker.eq_ignore_ascii_case(&ix.turns[t0_now].speaker) {
                continue;
            }
            let sc = trc.session;
            let tsc = ix.session_ts.get(sc).copied().unwrap_or(0);
            if tc <= t0_now || sc <= s0_now || (ts0_now > 0 && tsc > 0 && tsc < ts0_now) {
                continue;
            }
            if sight_of(sc).saturating_mul(100) < sight0_now.saturating_mul(75) {
                continue;
            }
            let ownc = ieee754_bits_to_q16(ctx.t_own.get(tc).copied().unwrap_or(0.0).to_bits());
            if ownc == 0 || ownc.saturating_mul(100) < own0_now.saturating_mul(65) {
                continue;
            }
            let exc = ctx.t_exact_mask.get(tc).copied().unwrap_or(0) & q_mask_full;
            let cov_ok = (exc & ex0_now) == ex0_now
                || (exc.count_ones() >= 2 && exc.count_ones() >= ex0_now.count_ones());
            if !cov_ok {
                continue;
            }
            let explicit_sup = trc.supersedes_turns.contains(&t0_now)
                || ix.session_supersedes_back.get(sc).is_some_and(|v| v.contains(&s0_now))
                || sup0_now;
            // #5 Cellular Sheaf Cohomology H^1 + #6 Dempster-Shafer Conflict Mass `K`:
            // When two turns share a rare entity/slot anchor across epochs and yield non-zero
            // sheaf residual + DS conflict (`pair_sheaf_conflict_q16 > Q16/2`), promote the newer gluer.
            let sheaf_ds_conflict = crate::retrieval::graph::sheaf_dempster_q16::pair_sheaf_conflict_q16(ix, t0_now, tc);
            let has_rev_cue = turn_has_revision_cue(&trc.body_for_headers) || sheaf_ds_conflict >= 32_768;
            let same_slot = turns_share_rare_slot_anchor(ix, t0_now, tc);
            if explicit_sup || (has_rev_cue && same_slot) {
                let cand_key = (explicit_sup || has_rev_cue, tc, slot);
                if best_rev.is_none_or(|cur| (cand_key.0, cand_key.1) > (cur.0, cur.1)) {
                    best_rev = Some(cand_key);
                }
            }
        }
        if let Some((_, win_ti, win_slot)) = best_rev {
            let win_sess = ix.turns[win_ti].session;
            if win_slot < 5 {
                final_turn_indices[..=win_slot].rotate_right(1);
            } else {
                // Keep Top-4 incumbents (Slots 0..4) inside Top-5 so All@5 on pairs is preserved.
                final_turn_indices.remove(win_slot);
                final_turn_indices.insert(0, win_ti);
                final_turn_indices.truncate(k.max(5));
            }
            if win_sess != s0_now {
                let sw = final_session_indices.len().min(5);
                if let Some(spos) = final_session_indices[..sw].iter().position(|&s| s == win_sess)
                    && spos > 0
                {
                    final_session_indices[..=spos].rotate_right(1);
                }
            }
            return;
        }
    }

    // 1b. Strict Assistant-Attribution & "did I" User-Attribution Enforcement:
    //     When the query asks `"did you recommend/suggest/..."` (`eff_it.assistant_attribution`)
    //     and a User turn sits at Slot 0, promote a matching Assistant reply from Top-7.
    //     Conversely when the query asks `"did i ..."` and an Assistant turn sits at Slot 0,
    //     promote a matching substantive User turn from Top-6.
    // hardcode-scan: closed-class (assistant recommendation/suggestion speech-act openings)
    let asst_has_rec_act = |body: &str| -> bool {
        let bl = body.to_ascii_lowercase();
        bl.contains("i recommend")
            || bl.contains("i'd recommend")
            || bl.contains("i\u{2019}d recommend")
            || bl.contains("i suggest")
            || bl.contains("i'd suggest")
            || bl.contains("i\u{2019}d suggest")
            || bl.contains("try saying")
            || bl.contains("you could say")
            || bl.contains("you might say")
            || bl.contains("my recommendation")
    };
    if ctx.eff_it.assistant_attribution && ix.turns[t0].field == 0 {
        let own0_a = ieee754_bits_to_q16(ctx.t_own.get(t0).copied().unwrap_or(0.0).to_bits());
        let scan = final_turn_indices.len().min(10);
        let mut best_asst: Option<(bool, u32, u64, usize)> = None;
        for (slot, &tc) in final_turn_indices.iter().enumerate().take(scan).skip(1) {
            let trc = &ix.turns[tc];
            if trc.field != 1 || trc.is_question || trc.is_backchannel {
                continue;
            }
            if sight_of(trc.session).saturating_mul(100) < sight_of(s0).saturating_mul(75) {
                continue;
            }
            let ownc = ieee754_bits_to_q16(ctx.t_own.get(tc).copied().unwrap_or(0.0).to_bits());
            let exc = (ctx.t_exact_mask.get(tc).copied().unwrap_or(0) & q_mask_full).count_ones();
            let in_top2_sess = final_session_indices.iter().take(2).any(|&s| s == trc.session);
            let adj_reply = trc.session == s0 && (tc + 1 == t0 || t0 + 1 == tc);
            let rec_act = asst_has_rec_act(&trc.body_for_headers);
            let score_ok = ownc.saturating_mul(100) >= own0_a.saturating_mul(45)
                || (adj_reply && (exc >= 1 || rec_act));
            if (exc >= 1 || in_top2_sess) && score_ok {
                let key = (rec_act || adj_reply, exc, ownc, slot);
                if best_asst.is_none_or(|b| (key.0, key.1, key.2) > (b.0, b.1, b.2)) {
                    best_asst = Some(key);
                }
            }
        }
        if let Some((_, _, _, win_slot)) = best_asst {
            if win_slot < 5 {
                final_turn_indices[..=win_slot].rotate_right(1);
            } else {
                let win_ti = final_turn_indices.remove(win_slot);
                final_turn_indices.insert(0, win_ti);
                final_turn_indices.truncate(k.max(5));
            }
            return;
        }
        // Check immediate adjacent same-session `field == 1` replies (`t0 - 1` or `t0 + 1`)
        // before broad lexical scan (handles user gratitude/follow-up turns like "Oh, that's perfect!").
        let members_s0 = &ix.session_turns[s0];
        if let Some(pos_t0) = members_s0.iter().position(|&m| m == t0) {
            let mut adj_pick: Option<(bool, u32, u64, usize)> = None;
            for adj_pos in [pos_t0.checked_sub(1), pos_t0.checked_add(1)]
                .into_iter()
                .flatten()
            {
                let Some(&tc) = members_s0.get(adj_pos) else {
                    continue;
                };
                let trc = &ix.turns[tc];
                if trc.field != 1 || trc.is_question || trc.is_backchannel {
                    continue;
                }
                let exc = (ctx.t_exact_mask.get(tc).copied().unwrap_or(0) & q_mask_full).count_ones();
                let scnc = ieee754_bits_to_q16(ctx.t_scene.get(tc).copied().unwrap_or(0.0).to_bits());
                let rec_act = asst_has_rec_act(&trc.body_for_headers);
                if exc >= 1 || rec_act {
                    let key = (rec_act, exc, scnc, tc);
                    if adj_pick.is_none_or(|b| (key.0, key.1, key.2) > (b.0, b.1, b.2)) {
                        adj_pick = Some(key);
                    }
                }
            }
            if let Some((_, _, _, win_ti)) = adj_pick {
                final_turn_indices.retain(|&x| x != win_ti);
                final_turn_indices.insert(0, win_ti);
                final_turn_indices.truncate(k.max(5));
                return;
            }
        }
        // Fallback: scan substantive `field == 1` replies inside Top-2 sessions with WordNet/ConceptNet
        // lexical expansion so paraphrased assistant recommendations ("flow of requests" <-> "rate limits") promote.
        let mut q_lex_asst: Vec<u32> = Vec::new();
        for qw in &ctx.plan.groups {
            if qw.starts_with('\u{1}') || !is_content(qw) {
                continue;
            }
            for (lem, _) in crate::wordnet::full_lexicon_neighbors(qw).into_iter().take(16) {
                if let Some(id) = ix.vocab.get(lem)
                    && !q_lex_asst.contains(&id)
                {
                    q_lex_asst.push(id);
                }
            }
            for (lem, _) in crate::conceptnet::two_hop_neighbors(qw, 8) {
                if let Some(id) = ix.vocab.get(lem)
                    && !q_lex_asst.contains(&id)
                {
                    q_lex_asst.push(id);
                }
            }
        }
        let scn0_a = ieee754_bits_to_q16(ctx.t_scene.get(t0).copied().unwrap_or(0.0).to_bits());
        let mut sess_asst: Option<(bool, u32, usize, u64, usize)> = None;
        for &si in final_session_indices.iter().take(2) {
            if sight_of(si).saturating_mul(100) < sight_of(s0).saturating_mul(65) {
                continue;
            }
            for &tc in &ix.session_turns[si] {
                if tc == t0 {
                    continue;
                }
                let trc = &ix.turns[tc];
                if trc.field != 1 || trc.is_question || trc.is_backchannel {
                    continue;
                }
                let ownc = ieee754_bits_to_q16(ctx.t_own.get(tc).copied().unwrap_or(0.0).to_bits());
                let scnc = ieee754_bits_to_q16(ctx.t_scene.get(tc).copied().unwrap_or(0.0).to_bits());
                let exc = (ctx.t_exact_mask.get(tc).copied().unwrap_or(0) & q_mask_full).count_ones();
                let lex_h = q_lex_asst
                    .iter()
                    .filter(|id| trc.content.contains(id) || trc.feats.iter().any(|f| f.id == **id))
                    .count();
                let rec_act = asst_has_rec_act(&trc.body_for_headers);
                let bridge_ok = exc >= 1 || lex_h >= 1 || rec_act;
                if (bridge_ok && scnc.saturating_mul(100) >= scn0_a.saturating_mul(40))
                    || ownc.saturating_mul(100) >= own0_a.saturating_mul(45)
                {
                    let key = (rec_act, exc, lex_h, scnc.max(ownc), tc);
                    if sess_asst
                        .is_none_or(|b| (key.0, key.1, key.2, key.3) > (b.0, b.1, b.2, b.3))
                    {
                        sess_asst = Some(key);
                    }
                }
            }
        }
        if let Some((_, _, _, _, win_ti)) = sess_asst {
            final_turn_indices.retain(|&x| x != win_ti);
            final_turn_indices.insert(0, win_ti);
            final_turn_indices.truncate(k.max(5));
            return;
        }
    } else if ctx.eff_it.assistant_attribution
        && ix.turns[t0].field == 1
        && (q_low.contains("phrase")
            || q_low.contains("recommend")
            || q_low.contains("suggest"))
        && !asst_has_rec_act(&ix.turns[t0].body_for_headers)
        && !ix.turns[t0].body_for_headers.contains('"')
    {
        let ex0_a = (ctx.t_exact_mask.get(t0).copied().unwrap_or(0) & q_mask_full).count_ones();
        let own0_a = ieee754_bits_to_q16(ctx.t_own.get(t0).copied().unwrap_or(0.0).to_bits());
        let scan = final_turn_indices.len().min(5);
        if let Some(win_slot) = (1..scan).find(|&slot| {
            let tc = final_turn_indices[slot];
            let trc = &ix.turns[tc];
            let exc = (ctx.t_exact_mask.get(tc).copied().unwrap_or(0) & q_mask_full).count_ones();
            let ownc = ieee754_bits_to_q16(ctx.t_own.get(tc).copied().unwrap_or(0.0).to_bits());
            trc.field == 1
                && trc.session == s0
                && !trc.is_question
                && !trc.is_backchannel
                && (asst_has_rec_act(&trc.body_for_headers) || trc.body_for_headers.contains('"'))
                && exc >= ex0_a
                && ownc.saturating_mul(100) >= own0_a.saturating_mul(65)
        }) {
            final_turn_indices[..=win_slot].rotate_right(1);
            return;
        }
    } else if !ctx.eff_it.assistant_attribution
        && (q_low.contains("did i ")
            || q_low.contains("did we ")
            || q_low.contains("have i ")
            || q_low.contains("was i ")
            || q_low.contains("i mentioned")
            || q_low.contains("i told you")
            || q_low.contains("i said ")
            || q_low.contains("i shared"))
        && ix.turns[t0].field == 1
    {
        let own0_u = ieee754_bits_to_q16(ctx.t_own.get(t0).copied().unwrap_or(0.0).to_bits());
        let scan = final_turn_indices.len().min(10);
        let mut best_u: Option<(u32, u64, usize)> = None;
        for (slot, &tc) in final_turn_indices.iter().enumerate().take(scan).skip(1) {
            let trc = &ix.turns[tc];
            if trc.field != 0 || trc.is_backchannel || turn_is_superseded(ix, tc) {
                continue;
            }
            let ownc = ieee754_bits_to_q16(ctx.t_own.get(tc).copied().unwrap_or(0.0).to_bits());
            let exc = (ctx.t_exact_mask.get(tc).copied().unwrap_or(0) & q_mask_full).count_ones();
            if ownc.saturating_mul(100) >= own0_u.saturating_mul(50) {
                let key = (exc, ownc, slot);
                if best_u.is_none_or(|b| (key.0, key.1) > (b.0, b.1)) {
                    best_u = Some(key);
                }
            }
        }
        if let Some((_, _, win_slot)) = best_u {
            if win_slot < 5 {
                final_turn_indices[..=win_slot].rotate_right(1);
            } else {
                let win_ti = final_turn_indices.remove(win_slot);
                final_turn_indices.insert(0, win_ti);
                final_turn_indices.truncate(k.max(5));
            }
            return;
        }
    }

    // Re-read Slot 0 in case User-Source Recovery just restored the user turn.
    let t0 = final_turn_indices[0];
    let s0 = ix.turns[t0].session;

    // Protect a condition-matched standing rule already seated at Slot 0 by Stage 12 Step 2
    // from being evicted by downstream rare-anchor or habitus tie-breakers.
    if ix.turns[t0].is_standing_policy {
        return;
    }

    // 1c. Closed-Class Quantitative Answer-Type Gate (`information_extraction`):
    //     When a quantitative query ("how much/how long/how old/what probability/percentage") seats a
    //     Slot-0 turn lacking digits (or lacking expected currency/duration units), promote the strongest
    //     unit/digit-bearing exact-hit turn from Top-10 or Top-10 sessions (`field == 0`) to Slot 0.
    // hardcode-scan: closed-class (quantitative WH interrogatives & currency/percent/duration format cues)
    let is_quant_ie_q = !ctx.eff_it.is_event_sequence
        && !eff_summary_request(&ctx.q.text)
        && (q_low.starts_with("how much ")
            || q_low.starts_with("how long ")
            || q_low.starts_with("how old ")
            || q_low.starts_with("what probability")
            || q_low.starts_with("what percentage"));
    let want_unit_sym = q_low.contains("cost")
        || q_low.contains("price")
        || q_low.contains("pay")
        || q_low.contains("much")
        || q_low.contains("percentage");
    let want_dur_unit = q_low.starts_with("how long ");
    let t0_body_q = ix.turns[t0].body_for_headers.as_str();
    let t0_low_q = t0_body_q.to_ascii_lowercase();
    let t0_has_digit = t0_body_q.bytes().any(|b| b.is_ascii_digit());
    let has_dur_unit = |s_low: &str| {
        s_low.bytes().any(|b| b.is_ascii_digit())
            && (s_low.contains(" year")
                || s_low.contains(" month")
                || s_low.contains(" week")
                || s_low.contains(" day")
                || s_low.contains(" hour"))
    };
    let t0_missing_quant = !t0_has_digit
        || (want_unit_sym && !(t0_body_q.contains('$') || t0_body_q.contains('%')))
        || (want_dur_unit && !has_dur_unit(&t0_low_q));
    if is_quant_ie_q
        && !ix.turns[t0].is_standing_policy
        && t0_missing_quant
    {
        let own0_q = ieee754_bits_to_q16(ctx.t_own.get(t0).copied().unwrap_or(0.0).to_bits());
        let mut quant_cands: Vec<usize> = final_turn_indices
            .iter()
            .copied()
            .skip(1)
            .take(9)
            .collect();
        for &si in final_session_indices.iter().take(10) {
            for &ti in &ix.session_turns[si] {
                let tr = &ix.turns[ti];
                if ti != t0
                    && tr.field == 0
                    && !tr.is_backchannel
                    && !tr.is_standing_policy
                    && !quant_cands.contains(&ti)
                {
                    quant_cands.push(ti);
                }
            }
        }
        let mut best_quant: Option<(bool, u32, u64, usize)> = None;
        for tc in quant_cands {
            let trc = &ix.turns[tc];
            if trc.is_backchannel || trc.is_standing_policy {
                continue;
            }
            let body = trc.body_for_headers.as_str();
            if !body.bytes().any(|b| b.is_ascii_digit()) {
                continue;
            }
            let body_low = body.to_ascii_lowercase();
            let exc = (ctx.t_exact_mask.get(tc).copied().unwrap_or(0) & q_mask_full).count_ones();
            let ownc = ieee754_bits_to_q16(ctx.t_own.get(tc).copied().unwrap_or(0.0).to_bits());
            let unit_hit = (want_unit_sym && (body.contains('$') || body.contains('%')))
                || (want_dur_unit && has_dur_unit(&body_low));
            let min_own_pct = if unit_hit { 20u64 } else { 45u64 };
            if exc >= 1 && ownc.saturating_mul(100) >= own0_q.saturating_mul(min_own_pct) {
                let key = (unit_hit, exc, ownc, tc);
                if best_quant.is_none_or(|b| (key.0, key.1, key.2) > (b.0, b.1, b.2)) {
                    best_quant = Some(key);
                }
            }
        }
        if let Some((_, _, _, win_ti)) = best_quant {
            let win_sess = ix.turns[win_ti].session;
            if let Some(win_slot) = final_turn_indices.iter().position(|&x| x == win_ti) {
                if win_slot < 5 {
                    final_turn_indices[..=win_slot].rotate_right(1);
                } else {
                    final_turn_indices.remove(win_slot);
                    final_turn_indices.insert(0, win_ti);
                    final_turn_indices.truncate(k.max(5));
                }
            } else {
                final_turn_indices.insert(0, win_ti);
                final_turn_indices.truncate(k.max(5));
            }
            if win_sess != s0 {
                let sw = final_session_indices.len().min(5);
                if let Some(spos) = final_session_indices[..sw].iter().position(|&s| s == win_sess)
                    && spos > 0
                {
                    final_session_indices[..=spos].rotate_right(1);
                }
            }
            return;
        }
    }

    // 1d. Closed-Class Episodic Entity-Rich Extraction Gate (`"what ... did I say/mention/outline"`):
    //     When a factual "did I say/mention" query lands on a low-entity Slot-0 turn (`<= 2` entities)
    //     while a Top-10 or Top-3 session user turn packs rich explicit technologies/entities with strong exact IC,
    //     promote it to Slot 0.
    // hardcode-scan: closed-class (first-person past episodic mention interrogatives)
    let is_entity_ie_q = !ctx.eff_it.temporal
        && !ctx.eff_it.is_event_sequence
        && !ctx.eff_it.assistant_attribution
        && !eff_summary_request(&ctx.q.text)
        && (q_low.contains("did i say")
            || q_low.contains("did i mention")
            || q_low.contains("did i outline")
            || q_low.contains("did i use"));
    if is_entity_ie_q && ix.turns[t0].slot_entities_clean <= 2 {
        let own0_e = ieee754_bits_to_q16(ctx.t_own.get(t0).copied().unwrap_or(0.0).to_bits());
        let mut ent_cands: Vec<usize> = final_turn_indices.iter().copied().skip(1).take(9).collect();
        for &si in final_session_indices.iter().take(3) {
            for &ti in &ix.session_turns[si] {
                let tr = &ix.turns[ti];
                if ti != t0
                    && tr.field == 0
                    && !tr.is_backchannel
                    && !tr.is_standing_policy
                    && !ent_cands.contains(&ti)
                {
                    ent_cands.push(ti);
                }
            }
        }
        let min_ents = ix.turns[t0].slot_entities_clean.saturating_add(2);
        let mut best_ent: Option<(u32, u16, u64, usize)> = None;
        for tc in ent_cands {
            let trc = &ix.turns[tc];
            if trc.field != 0
                || trc.is_backchannel
                || trc.is_standing_policy
                || trc.slot_entities_clean < min_ents
            {
                continue;
            }
            let exc = (ctx.t_exact_mask.get(tc).copied().unwrap_or(0) & q_mask_full).count_ones();
            let ownc = ieee754_bits_to_q16(ctx.t_own.get(tc).copied().unwrap_or(0.0).to_bits());
            if exc >= 2 && ownc.saturating_mul(100) >= own0_e.saturating_mul(60) {
                let key = (exc, trc.slot_entities_clean, ownc, tc);
                if best_ent.is_none_or(|b| (key.0, key.1, key.2) > (b.0, b.1, b.2)) {
                    best_ent = Some(key);
                }
            }
        }
        if let Some((_, _, _, win_ti)) = best_ent {
            let win_sess = ix.turns[win_ti].session;
            if let Some(win_slot) = final_turn_indices.iter().position(|&x| x == win_ti) {
                if win_slot < 5 {
                    final_turn_indices[..=win_slot].rotate_right(1);
                } else {
                    final_turn_indices.remove(win_slot);
                    final_turn_indices.insert(0, win_ti);
                    final_turn_indices.truncate(k.max(5));
                }
            } else {
                final_turn_indices.insert(0, win_ti);
                final_turn_indices.truncate(k.max(5));
            }
            if win_sess != s0 {
                let sw = final_session_indices.len().min(5);
                if let Some(spos) = final_session_indices[..sw].iter().position(|&s| s == win_sess)
                    && spos > 0
                {
                    final_session_indices[..=spos].rotate_right(1);
                }
            }
            return;
        }
    }

    // 2b. Closed-Class Constraint & Directive Density Promotion (#3) + Short Ack-Question Demotion (#6)
    //     + Chronological Latest-State Tie-Break (#9):
    {
        let own0_c = ieee754_bits_to_q16(ctx.t_own.get(t0).copied().unwrap_or(0.0).to_bits());
        let ex0_c = (ctx.t_exact_mask.get(t0).copied().unwrap_or(0) & q_mask_full).count_ones();
        let is_adv = crate::retrieval::seating::constraint_density_q16::is_advice_or_preference_query(&ctx.q.text);
        let d0 = if is_adv {
            crate::retrieval::seating::constraint_density_q16::deontic_directive_density_q16(&ix.turns[t0].body_for_headers)
        } else {
            0
        };
        let t0_ack = crate::retrieval::fusion::summary_silhouette_q16::is_short_ack_question(ix, t0);
        // Exclusive Rare-Anchor Tournament: find ultra-rare exact query anchors (`df <= 2`) missing from `t0`.
        let rare_missing_from_t0: Vec<u32> = ctx
            .plan
            .terms
            .iter()
            .filter(|qt| {
                qt.exact_hit
                    && !ix.turns[t0].content.contains(&qt.id)
                    && ix.t_own_stats.df.get(&qt.id).copied().unwrap_or(99) <= 2
            })
            .map(|qt| qt.id)
            .collect();
        let mut promo_slot: Option<(u8, u64, u32, usize)> = None;
        for (slot, &tc) in final_turn_indices.iter().enumerate().take(w).skip(1) {
            let trc = &ix.turns[tc];
            if trc.field != ix.turns[t0].field
                && (ctx.eff_it.assistant_attribution || trc.field != 0)
            {
                continue;
            }
            if trc.is_backchannel || trc.is_standing_policy || turn_is_superseded(ix, tc) {
                continue;
            }
            let ownc = ieee754_bits_to_q16(ctx.t_own.get(tc).copied().unwrap_or(0.0).to_bits());
            let exc = (ctx.t_exact_mask.get(tc).copied().unwrap_or(0) & q_mask_full).count_ones();
            if ownc == 0 || sight_of(trc.session).saturating_mul(100) < sight_of(s0).saturating_mul(75) {
                continue;
            }
            // Priority 3: Exclusive ultra-rare anchor hit missing from `t0` (e.g. `endpoint`)
            if !rare_missing_from_t0.is_empty()
                && !trc.is_question
                && ownc.saturating_mul(100) >= own0_c.saturating_mul(85)
                && exc >= ex0_c
            {
                let rare_hits = rare_missing_from_t0
                    .iter()
                    .filter(|id| trc.content.contains(id))
                    .count() as u64;
                if rare_hits > 0 && exc >= ex0_c {
                    let key = (4u8, rare_hits, exc, slot);
                    if promo_slot.is_none_or(|b| (key.0, key.1, key.2) > (b.0, b.1, b.2)) {
                        promo_slot = Some(key);
                    }
                    continue;
                }
            }
            // Priority 2 (#3): High deontic constraint density on advice/preference queries
            if is_adv && d0 < 2_500 && !trc.is_question {
                let dc = crate::retrieval::seating::constraint_density_q16::deontic_directive_density_q16(&trc.body_for_headers);
                if dc >= 4_500
                    && ownc.saturating_mul(100) >= own0_c.saturating_mul(65)
                    && exc.saturating_add(1) >= ex0_c
                {
                    let key = (3u8, dc, exc, slot);
                    if promo_slot.is_none_or(|b| (key.0, key.1, key.2) > (b.0, b.1, b.2)) {
                        promo_slot = Some(key);
                    }
                    continue;
                }
            }
            // Priority 1 (#6): Demote short ack/clarification question at Slot 0
            if t0_ack && !trc.is_question && trc.content.len() >= 10 && ownc.saturating_mul(100) >= own0_c.saturating_mul(65) {
                let key = (2u8, ownc, exc, slot);
                if promo_slot.is_none_or(|b| (key.0, key.1, key.2) > (b.0, b.1, b.2)) {
                    promo_slot = Some(key);
                }
                continue;
            }
            // Priority 0 (#9 + Pillar 7a IA-RAG Directional Allen Cone):
            // On temporal directional queries ("before/after/during"), prefer Top-5 turns inside
            // the matching Allen cone; on current-state queries, let fresher assertions break ties.
            let allen_cone = crate::retrieval::graph::temporal_allen::detect_ia_rag_cone(&ctx.q.text);
            if allen_cone != crate::retrieval::graph::temporal_allen::AllenDirCone::None
                && !trc.is_question
                && exc >= ex0_c
                && ownc.saturating_mul(100) >= own0_c.saturating_mul(78)
                && crate::retrieval::graph::temporal_allen::satisfies_ia_rag_cone(ix, allen_cone, t0, tc)
            {
                let key = (2u8, ownc, exc, slot);
                if promo_slot.is_none_or(|b| (key.0, key.1, key.2) > (b.0, b.1, b.2)) {
                    promo_slot = Some(key);
                }
                continue;
            }
            if ctx.eff_it.current_state
                && !spec.past_override
                && !is_history_or_agg
                && !ctx.eff_it.is_event_sequence
                && !ctx.eff_it.assistant_attribution
                && !trc.is_question
                && trc.session > s0
                && ex0_c >= 1
                && exc >= ex0_c
                && ownc.saturating_mul(100) >= own0_c.saturating_mul(88)
            {
                let key = (1u8, trc.session as u64, exc, slot);
                if promo_slot.is_none_or(|b| (key.0, key.1, key.2) > (b.0, b.1, b.2)) {
                    promo_slot = Some(key);
                }
            }
        }
        if let Some((_, _, _, win_slot)) = promo_slot {
            let win_sess = ix.turns[final_turn_indices[win_slot]].session;
            final_turn_indices[..=win_slot].rotate_right(1);
            if win_sess != s0 {
                let sw = final_session_indices.len().min(5);
                if let Some(spos) = final_session_indices[..sw].iter().position(|&s| s == win_sess)
                    && spos > 0
                {
                    final_session_indices[..=spos].rotate_right(1);
                }
            }
            return;
        }
    }

    // Re-read Slot 0 after Step 2b/c/d.
    let t0 = final_turn_indices[0];
    let s0 = ix.turns[t0].session;
    let sight0 = sight_of(s0);

    let (lr0, dur0) = eval_li_roth_turn(ix, &spec, t0);
    let r0 = role_ok(t0);
    let sup0 = turn_is_superseded(ix, t0);
    let own0 = ieee754_bits_to_q16(ctx.t_own.get(t0).copied().unwrap_or(0.0).to_bits());
    let share0 = self_share_of(t0);
    let ent0 = ix.turns[t0].slot_entities_clean;
    let num0 = ix.turns[t0].has_numeric;

    let mut best: Option<(u8, i32, u64, usize)> = None;
    for (slot, &tc) in final_turn_indices.iter().enumerate().take(w).skip(1) {
        let trc = &ix.turns[tc];
        if trc.is_backchannel || turn_is_superseded(ix, tc) {
            continue;
        }
        let sc = trc.session;
        if sight_of(sc).saturating_mul(100) < sight0.saturating_mul(82) {
            continue;
        }
        if ctx.eff_it.current_state && sc < s0 && !sup0 {
            continue;
        }
        let rc = role_ok(tc);
        if r0 && !rc {
            continue;
        }
        let (lrc, durc) = eval_li_roth_turn(ix, &spec, tc);
        let ownc = ieee754_bits_to_q16(ctx.t_own.get(tc).copied().unwrap_or(0.0).to_bits());
        if ownc == 0 {
            continue;
        }
        let sharec = self_share_of(tc);

        // 5 orthogonal deterministic ballots:
        let b1_li_roth = lrc > lr0 || (lrc == lr0 && durc > dur0);
        let b2_role = (rc && !r0)
            || (ix.turns[t0].is_question && !trc.is_question)
            || (sup0 && !turn_is_superseded(ix, tc));
        let b3_self_share = sharec > share0;
        let b4_own = ownc > own0;
        let b5_grounding = trc.slot_entities_clean > ent0
            || (trc.slot_entities_clean == ent0 && trc.has_numeric && !num0);

        let votes = u8::from(b1_li_roth)
            + u8::from(b2_role)
            + u8::from(b3_self_share)
            + u8::from(b4_own)
            + u8::from(b5_grounding);
        let qualified = votes >= 4 || (sup0 && rc && ownc >= own0);
        if !qualified {
            continue;
        }
        let cand = (votes, lrc, ownc, slot);
        let better = best.is_none_or(|cur| {
            (cand.0, cand.1, cand.2, std::cmp::Reverse(cand.3))
                > (cur.0, cur.1, cur.2, std::cmp::Reverse(cur.3))
        });
        if better {
            best = Some(cand);
        }
    }

    if let Some((_, _, _, win_slot)) = best {
        let win_sess = ix.turns[final_turn_indices[win_slot]].session;
        final_turn_indices[..=win_slot].rotate_right(1);
        if win_sess != s0 {
            let sw = final_session_indices.len().min(5);
            if let Some(spos) = final_session_indices[..sw].iter().position(|&s| s == win_sess)
                && spos > 0
            {
                final_session_indices[..=spos].rotate_right(1);
            }
        }
    }
}


/// Runs the deterministic `Q16.16` Habitus + 5-ballot Condorcet gatekeeper across dialogue turns.
pub(in crate::retrieval) fn apply_at1_gatekeeper_q16(
    ix: &Index,
    plan: &QueryPlan,
    eff_it: &QueryIntent,
    q: &Query,
    has_named_speakers_eff: bool,
    is_monologue_corpus: bool,
    pref_on: bool,
    final_turn_indices: &mut Vec<usize>,
    final_session_indices: &mut Vec<usize>,
    t_scene: &[f32],
    t_own: &[f32],
    _t_turn_raw: &[f32],
    _t_bridge: &[f32],
    t_exact_mask: &[u64],
    s_score: &[f32],
    bridge_boost: &[f32],
    k: usize,
) {
    if final_turn_indices.is_empty()
        || is_monologue_corpus
        || eff_it.is_event_sequence
        || eff_summary_request(&q.text)
    {
        return;
    }
    // Pillar 6 (HabitusMem `2611.25855` + MINDSET `2610.08586` Scope Energy Rank-1 Re-Seating):
    // Unlocked specifically on anonymous dialogue `pref_on || task_under_rules` queries where
    // Top-5 near-misses previously stalled because transient debug / assistant turns stole Slot 0.
    if pref_on || eff_it.task_under_rules {
        if !has_named_speakers_eff && final_turn_indices.len() >= 2 {
            let q_low_h = q.text.to_ascii_lowercase();
            // hardcode-scan: closed-class (genuine personal preference/advice openings vs general how-to rules)
            let is_genuine_pref_q = q_low_h.contains("suggest")
                || q_low_h.contains("recommend")
                || q_low_h.contains("prefer")
                || q_low_h.contains("i'd like")
                || q_low_h.contains("i would like")
                || q_low_h.contains("i'm looking")
                || q_low_h.contains("i'm working")
                || q_low_h.contains("i'm planning")
                || q_low_h.contains("can you help me");
            let w = final_turn_indices.len().min(6);
            let t0 = final_turn_indices[0];
            let s0 = ix.turns[t0].session;
            let u0 = crate::retrieval::seating::habitus_energy_q16::habitus_scope_utility_q16(ix, t0, true);
            let d0 = crate::retrieval::seating::constraint_density_q16::deontic_directive_density_q16(
                &ix.turns[t0].body_for_headers,
            );
            let own0 = ieee754_bits_to_q16(t_own.get(t0).copied().unwrap_or(0.0).to_bits());
            let mut q_mask_h = 0u64;
            for qt in &plan.terms {
                if qt.exact_hit
                    && let Some(g) = qt.group
                    && g < 64
                {
                    q_mask_h |= 1u64 << g;
                }
            }
            let ex0 = (t_exact_mask.get(t0).copied().unwrap_or(0) & q_mask_h).count_ones();
            let q_toks_h = raw_tokens(&q.text);
            let t0_cond_matched_rule = ix.turns[t0].is_standing_policy
                && ix.standing_rules.iter().any(|r| {
                    r.turn == t0 && rule_condition_matches(ix, r, plan, &q_toks_h)
                });
            let t0_is_decoy = crate::retrieval::seating::habitus_energy_q16::is_status_metric_decoy(
                &ix.turns[t0].body_for_headers,
            ) || crate::retrieval::seating::habitus_energy_q16::is_discourse_closure_or_meta_echo(
                ix, t0, &q.text,
            );
            let t0_is_active_pref = ix.preference_directive_turns.contains(&t0)
                && !turn_is_superseded(ix, t0);
            let t0_weak_scope = !t0_cond_matched_rule
                && !t0_is_active_pref
                && (ix.turns[t0].field == 1
                    || (u0 < 0 && !ix.turns[t0].is_standing_policy)
                    || crate::retrieval::fusion::summary_silhouette_q16::is_short_ack_question(ix, t0)
                    || (is_genuine_pref_q
                        && (ix.turns[t0].is_standing_policy || t0_is_decoy || ex0 <= 1)))
                && !(ix.turns[t0].is_standing_policy && !is_genuine_pref_q);
            if t0_weak_scope {
                let mut best_h: Option<(i64, u64, u32, usize)> = None;
                for (slot, &tc) in final_turn_indices.iter().enumerate().take(w).skip(1) {
                    let trc = &ix.turns[tc];
                    if trc.field != 0 || trc.is_backchannel || turn_is_superseded(ix, tc) {
                        continue;
                    }
                    if is_genuine_pref_q && trc.is_standing_policy {
                        continue;
                    }
                    if crate::retrieval::seating::habitus_energy_q16::is_status_metric_decoy(&trc.body_for_headers)
                        || crate::retrieval::seating::habitus_energy_q16::is_discourse_closure_or_meta_echo(
                            ix, tc, &q.text,
                        )
                    {
                        continue;
                    }
                    let uc = crate::retrieval::seating::habitus_energy_q16::habitus_scope_utility_q16(ix, tc, true);
                    let beats_stray_policy = is_genuine_pref_q && ix.turns[t0].is_standing_policy;
                    let tc_is_pref = ix.preference_directive_turns.contains(&tc);
                    if !beats_stray_policy && !t0_is_decoy && !tc_is_pref && uc <= u0 {
                        continue;
                    }
                    let dc = crate::retrieval::seating::constraint_density_q16::deontic_directive_density_q16(
                        &trc.body_for_headers,
                    );
                    let ownc = ieee754_bits_to_q16(t_own.get(tc).copied().unwrap_or(0.0).to_bits());
                    let exc = (t_exact_mask.get(tc).copied().unwrap_or(0) & q_mask_h).count_ones();
                    let min_pct = if beats_stray_policy || t0_is_decoy || tc_is_pref { 45 } else { 75 };
                    let deontic_pref_unlock = (ex0 == 0 || beats_stray_policy || t0_is_decoy)
                        && (tc_is_pref || dc >= d0.saturating_add(4_000));
                    let rel_ok = deontic_pref_unlock
                        || (ownc > 0
                            && ownc.saturating_mul(100) >= own0.saturating_mul(min_pct)
                            && exc >= 1
                            && (beats_stray_policy
                                || t0_is_decoy
                                || tc_is_pref
                                || exc >= ex0
                                || dc >= d0.saturating_add(2_500)));
                    if rel_ok {
                        let key = (uc, dc, exc, slot);
                        if best_h.is_none_or(|b| (key.0, key.1, key.2) > (b.0, b.1, b.2)) {
                            best_h = Some(key);
                        }
                    }
                }
                if let Some((_, _, win_exc, win_slot)) = best_h {
                    let win_sess = ix.turns[final_turn_indices[win_slot]].session;
                    // Two-Tier Co-Seating Shield: if Slot 0 holds strong multi-group episodic hits
                    // (`ex0 >= 2`) and winner has 0 exact hits, co-seat at Slot 1 instead of replacing Slot 0.
                    let target_slot = if ex0 >= 2 && win_exc == 0 && !t0_is_decoy && ix.turns[t0].field == 0 {
                        1usize.min(final_turn_indices.len().saturating_sub(1))
                    } else {
                        0usize
                    };
                    if win_slot > target_slot {
                        let win_ti = final_turn_indices.remove(win_slot);
                        final_turn_indices.insert(target_slot, win_ti);
                        final_turn_indices.truncate(k.max(5));
                    }
                    if win_sess != s0 {
                        let sw = final_session_indices.len().min(5);
                        if let Some(spos) = final_session_indices[..sw].iter().position(|&s| s == win_sess)
                            && spos > target_slot
                        {
                            let mv_s = final_session_indices.remove(spos);
                            final_session_indices.insert(target_slot, mv_s);
                        }
                    }
                }
            }
        }
        // Unlock anonymous dialogue Condorcet & IE gates (`1b` Assistant-Attribution, `1c` Quantitative,
        // `1d` Entity-Rich Extraction) when the Slot-0 turn is NOT a protected standing policy.
        // hardcode-scan: closed-class (factual IE quantitative/attribution triggers)
        let q_low_ie = q.text.trim_start().to_ascii_lowercase();
        let run_ie_after_habitus = !has_named_speakers_eff
            && !final_turn_indices
                .first()
                .is_some_and(|&t0| ix.turns[t0].is_standing_policy)
            && (eff_it.assistant_attribution
                || q_low_ie.contains("did i ")
                || q_low_ie.contains("did we ")
                || q_low_ie.contains("have i ")
                || q_low_ie.contains("was i ")
                || q_low_ie.starts_with("how much ")
                || q_low_ie.starts_with("how long ")
                || q_low_ie.starts_with("how old ")
                || q_low_ie.starts_with("what probability")
                || q_low_ie.starts_with("what percentage"));
        if !run_ie_after_habitus {
            return;
        }
    }

    maybe_dump_at1_condorcet(ix, q, final_turn_indices, final_session_indices);

    let condorcet_ctx = AnonCondorcetCtx {
        ix,
        plan,
        eff_it,
        q,
        t_scene,
        t_own,
        t_exact_mask,
        s_score,
        bridge_boost,
    };
    apply_anonymous_dialogue_at1_condorcet_q16(
        &condorcet_ctx,
        final_turn_indices,
        final_session_indices,
        k,
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn closed_revision_cues_reject_ambient_time_words() {
        assert!(turn_has_revision_cue("I switched my diet to vegetarian instead of keto"));
        assert!(turn_has_revision_cue("Actually my weekly quota was updated to 500"));
        assert!(turn_has_revision_cue("I am no longer taking the morning class"));
        assert!(!turn_has_revision_cue("Right now I need to plan my new schedule for May"));
    }

    #[test]
    fn multibyte_utf8_queries_never_panic_in_at1_or_plan() {
        let req = RankRequest {
            sessions: vec![
                Session {
                    id: "s1".into(),
                    date: "2024/03/01 (Fri) 10:00".into(),
                    timestamp: 1000,
                    turns: vec![
                        Turn {
                            id: "t1".into(),
                            role: "Anna".into(),
                            content: "I opened a café on Bäckerstraße and updated my résumé.".into(),
                            ..Default::default()
                        },
                        Turn {
                            id: "t2".into(),
                            role: "Björn".into(),
                            content: "Sounds lovely! Did you visit Kärnten too?".into(),
                            ..Default::default()
                        },
                    ],
                },
                Session {
                    id: "s2".into(),
                    date: "2024/03/05 (Tue) 10:00".into(),
                    timestamp: 2000,
                    turns: vec![Turn {
                        id: "t3".into(),
                        role: "Anna".into(),
                        content: "Yes, we toured Kärnten and Zürich last week.".into(),
                        ..Default::default()
                    }],
                },
            ],
            queries: vec![
                Query { text: "Where did Anna open a café near Bäckerstraße and send her résumé?".into(), date: String::new() },
                Query { text: "What is Björn's nickname in Kärnten?".into(), date: String::new() },
            ],
            top_k: 5,
            params: Params::default(),
        };
        let res = rank(&req);
        assert_eq!(res.results.len(), 2);
        assert_eq!(res.results[0].turns[0].id, "t1");
    }
}
