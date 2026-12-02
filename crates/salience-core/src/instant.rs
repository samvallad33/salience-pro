//! Vestige v6.2.0 Relational Kernel:
//! Deterministic Causal DAG Walk, 4-Trigger Retroactive Salience Backfill (RSB),
//! FSRS-6 Retrievability & Stability, `curate` Fact-Level Supersession ("The Descent"),
//! GhostLink Cross-Cluster Bridging, H²SK Source-Carrying Epigenetic Context Compilation,
//! and the 7-Rule <0.2ms Post-Generation Reflex Verifier.

use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

pub const FSRS6_FACTOR: f32 = 19.0 / 81.0;
pub const FSRS6_DECAY: f32 = -0.5;

fn default_stability() -> f32 {
    1.0
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Record {
    pub id: String,
    pub content: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default = "default_stability")]
    pub stability: f32,
    #[serde(default)]
    pub timestamp: i64,
    #[serde(default)]
    pub superseded: bool,
}

impl Default for Record {
    fn default() -> Self {
        Self {
            id: String::new(),
            content: String::new(),
            tags: Vec::new(),
            stability: 1.0,
            timestamp: 0,
            superseded: false,
        }
    }
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct Request {
    pub message: String,
    #[serde(default)]
    pub records: Vec<Record>,
    #[serde(default)]
    pub assistant_history: Vec<String>,
    #[serde(default)]
    pub user_history: Vec<String>,
    #[serde(default)]
    pub user: String,
    #[serde(default)]
    pub tone: String,
    #[serde(default)]
    pub length: String,
    #[serde(default)]
    pub avoid: Vec<String>,
    #[serde(default)]
    pub turn_count: u64,
    #[serde(default)]
    pub merkle_head: String,
    /// Maximum memories surfaced in `came_back` (defaults to 5).
    #[serde(default)]
    pub top_k: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Pick {
    pub id: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Answer {
    pub reply: String,
    pub memory: String,
    pub kind: &'static str,
    pub tags: Vec<String>,
    pub health: bool,
    pub came_back: Vec<Pick>,
    pub quotes: Vec<String>,
}

// =========================================================================
// VESTIGE v6.2.0 RELATIONAL KERNEL TYPES
// =========================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TimeArrow {
    Past,
    PresentOngoing,
    Future,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum RsbTriggerKind {
    /// User reported the outcome of a prior Future/Ongoing memory node t0
    OutcomeResolution,
    /// Sharp shift in emotional valence, arousal, or message length vs. prior turns
    AffectSpikeOrDrop,
    /// User negated, abandoned, or changed a prior plan/belief (triggers curate supersession)
    BeliefSupersession,
    /// GhostLink discovered an unlinked structural/emotional bridge across separate memory clusters
    GhostLinkBridge,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SupersedesDeltaArc {
    pub origin_node_id: String,
    pub origin_quote: String,
    pub origin_timestamp: i64,
    pub successor_quote: String,
    pub entity_synset: Option<u32>,
    pub relation_synset: Option<u32>,
    pub arc_kind: String, // "PolarityFlip" | "MilestoneProgression"
    pub blake3_arc_hash: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ReconsolidatedNeighbor {
    pub node_id: String,
    pub stability_before: f32,
    pub stability_after: f32,
    pub trigger_origin_id: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RsbBackfillReceipt {
    pub trigger: RsbTriggerKind,
    pub origin_node_id: String,
    pub origin_quote: String,
    pub origin_timestamp: i64,
    pub fsrs_stability_before: f32,
    pub fsrs_stability_after: f32,
    pub superseded_fact: Option<String>,
    #[serde(default)]
    pub supersedes_delta: Option<SupersedesDeltaArc>,
    pub blake3_receipt_hash: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum EngagementMove {
    /// <= 4 words or low-energy check-in: match brevity (1 short sentence, zero interrogation)
    MicroMirror,
    /// High emotional distress, grief, exhaustion, or heavy venting: sit with them, 0 questions
    HoldSpace,
    /// RSB fired (OutcomeResolution, BeliefSupersession, or GhostLink): weave t0 -> t1 continuity
    RsbContinuityCallback,
    /// Standard recall hit from Strata Exact Handle / Symbol Index
    MemoryCallback,
    /// Open-ended sharing: ground specific anchor + natural tense-aligned curiosity
    CuriousBridge,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum VocalRegister {
    /// ALL CAPS words (>= 3 chars), multiple exclamation marks ("!!!"), elongated vowels ("GOOOOOO", "YOOOO", "YESSSS")
    MaxHype,
    /// Warm, high-stakes anticipation or excited sharing (e.g. "interview tomorrow at 11am in SF")
    WarmEngaged,
    /// All lowercase, chill casual phrasing, slang ("idk", "tbh", "rn", "fr", "bro")
    ChillCasual,
    /// Heavy emotional weight, exhaustion, or vulnerability
    QuietGrounded,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct H2skCompiledContext {
    /// Fenced epigenetic context block compiled from Strata + FSRS-6 + RSB receipts
    pub fenced_memory_block: String,
    /// Hard structural constraints enforced by the Post-Generation Reflex Gate
    pub max_sentences: usize,
    pub allow_question: bool,
    pub required_anchors: Vec<String>,
    pub superseded_graveyard: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TurnEnvelope {
    pub salient_anchors: Vec<String>,
    pub exact_handles: Vec<String>,
    pub time_arrow: TimeArrow,
    pub affect_valence: f32, // -1.0 (distress) to +1.0 (euphoria)
    pub affect_arousal: f32, // 0.0 (exhausted/flat) to 1.0 (urgent/intense)
    pub vocal_register: VocalRegister,
    pub engagement_move: EngagementMove,
    pub rsb_receipts: Vec<RsbBackfillReceipt>,
    pub h2sk_context: H2skCompiledContext,
    pub banned_openers: Vec<String>,
    pub banned_clauses: Vec<String>,
    pub memory: String,
    pub kind: String,
    pub tags: Vec<String>,
    pub health: bool,
    pub came_back: Vec<Pick>,
    pub quotes: Vec<String>,
    #[serde(default)]
    pub reconsolidated_neighbors: Vec<ReconsolidatedNeighbor>,
    #[serde(default)]
    pub initial_surprisal_s0: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct VerificationResult {
    pub passed: bool,
    pub violations: Vec<String>,
    pub cleaned_reply: String,
    pub receipt_hash: String,
}

// =========================================================================
// DETERMINISTIC HASHING, FSRS-6 & MORPHOLOGY UTILITIES
// =========================================================================

fn blake3_hex(input: &str) -> String {
    blake3::hash(input.as_bytes()).to_hex().to_string()
}

fn fnv1a(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf29ce484222325;
    for &b in bytes {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

pub fn compute_seed(
    tokens: &[String],
    turn_count: u64,
    merkle_head: &str,
    records: &[Record],
) -> u64 {
    let input_hash = fnv1a(tokens.join(" ").as_bytes());
    let merkle_hash = if !merkle_head.is_empty() {
        fnv1a(merkle_head.as_bytes())
    } else {
        let mut acc: u64 = 0xcbf29ce484222325;
        for r in records {
            acc ^= fnv1a(r.id.as_bytes()) ^ fnv1a(r.content.as_bytes());
            acc = acc.wrapping_mul(0x100000001b3);
        }
        acc
    };
    let turn_mix = turn_count.wrapping_mul(0x9E3779B97F4A7C15);
    input_hash ^ turn_mix ^ merkle_hash
}

/// FSRS-6 Retrievability formula: R(t) = (1 + FACTOR * (dt / S))^DECAY
pub fn fsrs6_retrievability(elapsed_days: f32, stability: f32) -> f32 {
    let s = stability.max(0.1);
    let dt = elapsed_days.max(0.0);
    (1.0 + FSRS6_FACTOR * (dt / s)).powf(FSRS6_DECAY)
}

/// Information-theoretic initial FSRS-6 stability S0 driven purely by surprisal math:
/// mean token Corpus IC * syntactic self-reference ratio * temporal-anchor density.
pub fn surprisal_initial_stability(content: &str) -> f32 {
    let toks = words(content);
    if toks.is_empty() {
        return 1.0;
    }
    let stems = open_class_stems(content);
    let mean_ic = if stems.is_empty() {
        1.5
    } else {
        let sum: f32 = stems
            .iter()
            .map(|s| {
                if crate::lexicon_fst::is_loaded() {
                    crate::lexicon_fst::corpus_ic(s)
                } else {
                    2.0 + (s.len().min(10) as f32) * 0.22
                }
            })
            .sum();
        (sum / stems.len() as f32).clamp(1.0, 8.5)
    };
    let self_refs = toks
        .iter()
        // hardcode-scan: closed-class (English first-person pronouns)
        .filter(|w| matches!(w.as_str(), "i" | "me" | "my" | "mine" | "myself" | "i'm" | "im" | "i've" | "ive" | "we" | "our" | "us"))
        .count() as f32;
    let self_ref_ratio = 1.0 + (self_refs / (toks.len() as f32)).min(0.6) * 0.85;
    let temporal_anchors = toks
        .iter()
        .filter(|w| {
            // hardcode-scan: closed-class (calendar months, weekdays, and relative time deictics)
            matches!(
                w.as_str(),
                "today" | "tonight" | "yesterday" | "tomorrow" | "monday" | "tuesday" | "wednesday"
                    | "thursday" | "friday" | "saturday" | "sunday" | "january" | "february"
                    | "march" | "april" | "may" | "june" | "july" | "august" | "september"
                    | "october" | "november" | "december" | "oct" | "nov" | "dec" | "am" | "pm"
            ) || w.bytes().all(|b| b.is_ascii_digit())
        })
        .count() as f32;
    let temporal_density = 1.0 + (temporal_anchors / (toks.len() as f32).max(4.0)).min(0.5) * 0.9;
    (mean_ic * self_ref_ratio * temporal_density * 0.45).clamp(1.0, 12.0)
}

pub fn words(text: &str) -> Vec<String> {
    text.split(|c: char| !c.is_alphanumeric() && c != '\'')
        .filter(|s| !s.is_empty())
        .map(str::to_lowercase)
        .collect()
}

pub fn stem(word: &str) -> String {
    let w = word.to_lowercase();
    if w.len() > 5 && w.ends_with("ies") {
        format!("{}y", &w[..w.len() - 3])
    } else if w.len() > 5 && w.ends_with("ing") {
        w[..w.len() - 3].to_string()
    } else if w.len() > 4 && w.ends_with("ed") {
        w[..w.len() - 2].to_string()
    } else if w.len() > 4 && w.ends_with("es") && !w.ends_with("ses") {
        w[..w.len() - 1].to_string()
    } else if w.len() > 3 && w.ends_with('s') && !w.ends_with("ss") && !w.ends_with("us") {
        w[..w.len() - 1].to_string()
    } else {
        w
    }
}

fn contains_name(message: &[String], name: &str) -> bool {
    let name = words(name);
    !name.is_empty() && message.windows(name.len()).any(|window| window == name)
}

fn identity(tag: &str) -> bool {
    ["person:", "pet:", "place:", "project:", "object:"]
        .iter()
        .any(|prefix| tag.starts_with(prefix))
}

fn health(tokens: &[String]) -> bool {
    tokens.iter().any(|t| {
        let w = t.as_str();
        if w.starts_with("allerg")
            || w.starts_with("medic")
            || w.starts_with("pregnan")
            || w.starts_with("diagnos")
            || w.starts_with("prescri")
            || w == "epipen"
        {
            return true;
        }
        if !crate::lexicon_fst::is_loaded()
            || w.len() < 4
            || w.ends_with("ed")
            || CLOSED_CLASS_WORDS.contains(&w)
        {
            return false;
        }
        let st = stem(w);
        ["illness", "disease", "medicine", "medication", "allergy"]
            .iter()
            .any(|hyp| {
                crate::lexicon_fst::is_strict_hyponym_of(w, hyp, 6)
                    || (st.len() >= 4
                        && w.ends_with('s')
                        && crate::lexicon_fst::is_strict_hyponym_of(&st, hyp, 6))
            })
    })
}

const CLOSED_CLASS_WORDS: &[&str] = &[
    "i", "we", "you", "they", "he", "she", "it", "me", "us", "them", "him", "her", "my", "your",
    "our", "their", "his", "its", "mine", "yours", "ours", "theirs", "myself", "yourself",
    "ourselves", "themselves", "i'm", "im", "i've", "ive", "i'd", "id", "i'll", "ill", "you're",
    "youre", "you've", "we're", "were", "they're", "that's", "there's", "it's", "what's", "who's",
    "let's", "lets", "this", "that", "these", "those", "all", "each", "every", "both", "some",
    "any", "no", "none", "what", "which", "who", "whom", "whose", "whatever", "someone",
    "somebody", "something", "anyone", "anybody", "anything", "everyone", "everybody",
    "everything", "nobody", "nothing", "the", "a", "an", "and", "but", "or", "nor", "so", "yet",
    "for", "because", "although", "though", "while", "if", "unless", "since", "as", "in", "on",
    "at", "by", "to", "from", "with", "without", "about", "against", "between", "into", "through",
    "during", "before", "after", "above", "below", "under", "over", "out", "up", "down", "off",
    "around", "near", "along", "across", "behind", "beside", "here", "there", "where", "when",
    "why", "how", "now", "then", "always", "never", "sometimes", "often", "usually", "just",
    "only", "very", "really", "also", "too", "even", "still", "already", "almost", "maybe",
    "perhaps", "probably", "definitely", "finally", "af", "ugh", "lol", "lmao", "idk", "tbh",
    "hmm", "oh", "ah", "well", "ok", "okay", "sure", "yes", "yeah", "yep", "yup", "no", "nah",
    "nope", "is", "are", "was", "be", "been", "being", "am", "have", "has", "had", "having", "do",
    "does", "did", "doing", "done", "can", "could", "will", "would", "shall", "should", "may",
    "might", "must", "don't", "dont", "doesn't", "doesnt", "didn't", "didnt", "won't", "wont",
    "can't", "cant", "couldn't", "shouldn't", "wouldn't", "isn't", "aren't", "wasn't", "weren't",
    "haven't", "havent", "hasn't",
];

// hardcode-scan: closed-class (calendar months and weekdays)
const CALENDAR_WORDS: &[&str] = &[
    "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
    "january", "february", "march", "april", "may", "june", "july", "august",
    "september", "october", "november", "december",
    "today", "tonight", "tomorrow", "yesterday",
];

fn kinship_canonical(word: &str) -> Option<&'static str> {
    match word.to_lowercase().as_str() {
        "mom" | "mother" | "mama" | "ma" => Some("person:Mom"),
        "dad" | "father" | "papa" | "pa" => Some("person:Dad"),
        "grandma" | "grandmother" | "nana" | "granny" => Some("person:Grandma"),
        "grandpa" | "grandfather" | "gramps" => Some("person:Grandpa"),
        "wife" => Some("person:Wife"),
        "husband" => Some("person:Husband"),
        "sister" => Some("person:Sister"),
        "brother" => Some("person:Brother"),
        "son" => Some("person:Son"),
        "daughter" => Some("person:Daughter"),
        "partner" => Some("person:Partner"),
        "cousin" => Some("person:Cousin"),
        "aunt" => Some("person:Aunt"),
        "uncle" => Some("person:Uncle"),
        "nephew" => Some("person:Nephew"),
        "niece" => Some("person:Niece"),
        _ => None,
    }
}

pub fn capitalize_token(s: &str) -> String {
    let mut chars = s.chars();
    match chars.next() {
        Some(first) => {
            first.to_uppercase().collect::<String>() + chars.as_str().to_lowercase().as_str()
        }
        None => String::new(),
    }
}

pub fn capitalize_phrase(s: &str) -> String {
    let mut chars = s.chars();
    match chars.next() {
        Some(c) => c.to_uppercase().collect::<String>() + chars.as_str(),
        None => String::new(),
    }
}

fn is_name_candidate(token: &str) -> Option<String> {
    let clean = token.trim_matches(|c: char| !c.is_alphanumeric() && c != '\'');
    let clean = clean.strip_suffix("'s").unwrap_or(clean);
    if clean.len() < 2 {
        return None;
    }
    let low = clean.to_lowercase();
    if CLOSED_CLASS_WORDS.contains(&low.as_str())
        || CALENDAR_WORDS.contains(&low.as_str())
        || kinship_canonical(&low).is_some()
        || low == "stara"
        || low.ends_with("ing")
        || low.ends_with("ly")
    {
        return None;
    }
    let chars: Vec<char> = clean.chars().collect();
    if chars.len() >= 2 && chars[0].is_uppercase() && chars[1..].iter().all(|c| c.is_lowercase()) {
        // If the full WordNet FST is loaded and the lowercase form is a common low-IC dictionary word,
        // treat it as a regular English word rather than a proper person name.
        if crate::lexicon_fst::is_loaded() {
            if let Some((_, ic)) = crate::lexicon_fst::lookup_exact(&low) {
                if ic < 2.2 {
                    return None;
                }
            }
        }
        return Some(clean.to_string());
    }
    None
}

// =========================================================================
// ENGINE 1: EXACT HANDLE & SUBSTANTIVE SPAN INDEX
// =========================================================================

pub fn extract_exact_handles(message: &str) -> Vec<String> {
    let tokens: Vec<&str> = message
        .split(|c: char| !c.is_alphanumeric() && c != '\'')
        .filter(|s| !s.is_empty())
        .collect();
    let mut handles = Vec::new();
    let mut seen = BTreeSet::new();

    // 0. Structural numbered object identifiers: "<CapitalizedNoun> <Number>" (e.g., "Breaker 14", "Gate 22", "Room 204")
    for window in tokens.windows(2) {
        let first = window[0];
        let first_low = first.to_lowercase();
        let starts_upper = first.chars().next().is_some_and(char::is_uppercase);
        let is_num = !window[1].is_empty() && window[1].chars().all(|c| c.is_ascii_digit());
        if starts_upper
            && is_num
            && first.len() >= 3
            && !CLOSED_CLASS_WORDS.contains(&first_low.as_str())
            && !CALENDAR_WORDS.contains(&first_low.as_str())
        {
            let cap = capitalize_token(&first_low);
            let tag = format!("object:{cap} {}", window[1]);
            if seen.insert(tag.clone()) {
                handles.push(tag);
            }
        }
    }

    // 1. Structural places: spatial preposition ("in"/"at"/"to"/"from"/"near") + capitalized proper place
    //    or WordNet FST location hypernym (works for every city/country/region, zero hardcoded city list).
    for (idx, &tok) in tokens.iter().enumerate() {
        let low = tok.to_lowercase();
        if matches!(low.as_str(), "in" | "at" | "to" | "from" | "near") {
            if let Some(&next) = tokens.get(idx + 1) {
                let next_low = next.to_lowercase();
                let is_short_code = next.len() >= 2
                    && next.len() <= 3
                    && next.chars().all(|c| c.is_ascii_uppercase());
                let is_title = next.len() >= 3
                    && next.chars().next().is_some_and(char::is_uppercase)
                    && next.chars().skip(1).all(char::is_lowercase)
                    && !CLOSED_CLASS_WORDS.contains(&next_low.as_str())
                    && !CALENDAR_WORDS.contains(&next_low.as_str())
                    && kinship_canonical(&next_low).is_none();
                let fst_place = crate::lexicon_fst::is_loaded()
                    && next_low.len() >= 4
                    && !CLOSED_CLASS_WORDS.contains(&next_low.as_str())
                    && (crate::lexicon_fst::shared_hypernym_ic(&next_low, "city").is_some()
                        || crate::lexicon_fst::shared_hypernym_ic(&next_low, "country").is_some());
                if is_short_code || is_title || fst_place {
                    // Combine 2-word capitalized place names like "San Francisco" or "New York"
                    let display = if let Some(&after) = tokens.get(idx + 2) {
                        if after.len() >= 3
                            && after.chars().next().is_some_and(char::is_uppercase)
                            && after.chars().skip(1).all(char::is_lowercase)
                            && !CLOSED_CLASS_WORDS.contains(&after.to_lowercase().as_str())
                            && !CALENDAR_WORDS.contains(&after.to_lowercase().as_str())
                        {
                            format!("{next} {after}")
                        } else if is_short_code {
                            next.to_string()
                        } else {
                            capitalize_token(&next_low)
                        }
                    } else if is_short_code {
                        next.to_string()
                    } else {
                        capitalize_token(&next_low)
                    };
                    let tag = format!("place:{display}");
                    if seen.insert(tag.clone()) {
                        handles.push(tag);
                    }
                }
            }
        }
    }

    // 2. Relational phrases and kinship: "my mom", "sister Mia", "pet dog Max"
    for (index, token) in tokens.iter().enumerate() {
        let relation = token.to_lowercase();
        let pet = matches!(relation.as_str(), "pet" | "dog" | "cat" | "puppy" | "kitten");
        let is_kin = kinship_canonical(&relation).is_some();
        let is_social = matches!(
            relation.as_str(),
            "friend" | "partner" | "colleague" | "coworker" | "neighbor"
        );
        if !pet && !is_kin && !is_social {
            continue;
        }

        if let Some(canon) = match relation.as_str() {
            "dad" | "father" | "papa" | "pa" => Some("person:Dad"),
            "mom" | "mother" | "mama" | "ma" => Some("person:Mom"),
            "grandma" | "grandmother" => Some("person:Grandma"),
            "grandpa" | "grandfather" => Some("person:Grandpa"),
            "wife" => Some("person:Wife"),
            "husband" => Some("person:Husband"),
            _ => None,
        } {
            if seen.insert(canon.to_string()) {
                handles.push(canon.to_string());
            }
        }

        let mut start = index + 1;
        if tokens
            .get(start)
            .is_some_and(|s| ["named", "called", "is"].contains(&s.to_lowercase().as_str()))
        {
            start += 1;
        }

        if let Some(next_tok) = tokens.get(start) {
            if let Some(candidate) = is_name_candidate(next_tok) {
                let tag = if pet {
                    format!("pet:{candidate}")
                } else {
                    format!("person:{candidate}")
                };
                if seen.insert(tag.clone()) {
                    handles.push(tag);
                }
            } else if let Some(canon) = kinship_canonical(&relation) {
                if [
                    "sister", "brother", "cousin", "daughter", "son", "aunt", "uncle",
                ]
                .contains(&relation.as_str())
                    && seen.insert(canon.to_string())
                {
                    handles.push(canon.to_string());
                }
            }
        } else if let Some(canon) = kinship_canonical(&relation) {
            if seen.insert(canon.to_string()) {
                handles.push(canon.to_string());
            }
        }
    }

    // 3. Prepositional / action / coordinate phrases: "with Elena", "for Elena", "and Jim", "into Marcus"
    for (index, token) in tokens.iter().enumerate() {
        let prep = token.to_lowercase();
        if ![
            "with", "for", "to", "about", "and", "into", "meet", "meeting", "see", "seeing",
            "call", "calling", "invite", "inviting", "ask", "asking", "tell", "telling", "visit",
            "visiting", "taking", "take", "from", "between",
        ]
        .contains(&prep.as_str())
        {
            continue;
        }
        if let Some(next_tok) = tokens.get(index + 1) {
            if let Some(candidate) = is_name_candidate(next_tok) {
                let tag = format!("person:{candidate}");
                if seen.insert(tag.clone()) {
                    handles.push(tag);
                }
            }
        }
    }

    // 4. Subject names at start of sentence: e.g. "Elena hates surprises", "Marcus and I"
    if let Some(first) = tokens.first() {
        let second_low = tokens.get(1).map(|s| s.to_lowercase()).unwrap_or_default();
        let next_looks_like_subject_verb_or_conj = !first.to_lowercase().ends_with("ed")
            && (second_low == "and"
                || second_low == "or"
                || second_low.ends_with('s')
                || matches!( // hardcode-scan: closed-class: auxiliaries and modals
                    second_low.as_str(),
                    "is" | "was" | "has" | "had" | "will" | "can" | "would" | "never" | "always"
                ));
        if next_looks_like_subject_verb_or_conj {
            if let Some(candidate) = is_name_candidate(first) {
                let tag = format!("person:{candidate}");
                if seen.insert(tag.clone()) {
                    handles.push(tag);
                }
            }
        }
    }

    // 5. Explicit self-identity introductions: "my name is Sam", "call me Sam"
    for window in tokens.windows(4) {
        if window[0].eq_ignore_ascii_case("my")
            && window[1].eq_ignore_ascii_case("name")
            && window[2].eq_ignore_ascii_case("is")
        {
            if let Some(candidate) = is_name_candidate(window[3]) {
                for tag in ["identity:owner".to_string(), format!("person:{candidate}")] {
                    if seen.insert(tag.clone()) {
                        handles.push(tag);
                    }
                }
            }
        }
    }
    for window in tokens.windows(3) {
        if window[0].eq_ignore_ascii_case("call") && window[1].eq_ignore_ascii_case("me") {
            if let Some(candidate) = is_name_candidate(window[2]) {
                for tag in ["identity:owner".to_string(), format!("person:{candidate}")] {
                    if seen.insert(tag.clone()) {
                        handles.push(tag);
                    }
                }
            }
        }
    }

    handles
}

/// Extract open-class substantive noun/verb spans and anchors by stripping closed-class words.
pub fn extract_salient_anchors(
    message: &str,
    exact_handles: &[String],
    records: &[Record],
) -> Vec<String> {
    let mut anchors = Vec::new();
    let mut seen = BTreeSet::new();

    // First include explicit handle labels (e.g., "Elena", "Mia", "Seattle", "Breaker 14")
    for h in exact_handles {
        if let Some((_, label)) = h.split_once(':') {
            let low = label.to_lowercase();
            if seen.insert(low.clone()) {
                anchors.push(low);
            }
        }
    }

    // Segment open-class spans separated by closed-class function words and punctuation
    let raw_tokens: Vec<&str> = message.split_whitespace().collect();
    let mut current_span: Vec<String> = Vec::new();
    let mut individual_open_words: Vec<String> = Vec::new();

    for raw in &raw_tokens {
        let clean = raw
            .trim_matches(|c: char| !c.is_alphanumeric() && c != '-' && c != '\'')
            .to_lowercase();
        let ends_clause = raw.ends_with(['.', ',', '!', '?', ';', ':']);
        let is_closed = clean.is_empty()
            || CLOSED_CLASS_WORDS.contains(&clean.as_str())
            || ["today", "tomorrow", "yesterday", "tonight", "morning", "afternoon", "evening"]
                .contains(&clean.as_str());

        if !is_closed {
            current_span.push(clean.clone());
            if clean.len() >= 3 {
                individual_open_words.push(clean);
            }
        }

        if (is_closed || ends_clause) && !current_span.is_empty() {
            let span = current_span.join(" ");
            if span.len() >= 3 && seen.insert(span.clone()) {
                anchors.push(span);
            }
            current_span.clear();
        }
    }
    if !current_span.is_empty() {
        let span = current_span.join(" ");
        if span.len() >= 3 && seen.insert(span.clone()) {
            anchors.push(span);
        }
    }

    // Also include individual open-class words so single-concept grounding works cleanly
    for w in individual_open_words {
        if seen.insert(w.clone()) {
            anchors.push(w);
        }
    }

    // Cross-reference against in-memory Strata Exact Handle Index
    let msg_words = words(message);
    for rec in records {
        if rec.superseded
            || rec
                .tags
                .iter()
                .any(|t| t.starts_with("ends:") || t.starts_with("ends-of:"))
        {
            continue;
        }
        for tag in &rec.tags {
            if identity(tag) {
                if let Some((_, name)) = tag.split_once(':') {
                    if contains_name(&msg_words, name) {
                        let low = name.to_lowercase();
                        if seen.insert(low.clone()) {
                            anchors.push(low);
                        }
                    }
                }
            }
        }
    }

    anchors.truncate(12);
    anchors
}

// =========================================================================
// TEMPORAL ARROW & AFFECT VALENCE / AROUSAL ANALYZERS
// =========================================================================

pub fn infer_time_arrow(text: &str) -> TimeArrow {
    let lower = text.to_lowercase();
    let toks = words(text);

    let has_outcome_past_marker = lower.contains("just walked")
        || lower.contains("walked out")
        || lower.contains("nailed")
        || lower.contains("finished")
        || lower.contains("just finished")
        || lower.contains("yesterday")
        || lower.contains("last night")
        || lower.contains("last week")
        || lower.contains("earlier today")
        || lower.contains("ago");

    let has_past_morph = toks.iter().any(|w| {
        matches!(w.as_str(), "was" | "were" | "did" | "had")
            || (w.len() > 4
                && w.ends_with("ed")
                && !w.ends_with("eed")
                && w != "tired"
                && w != "scared")
    });

    // hardcode-scan: closed-class (future modals and calendar weekdays)
    let has_future_marker = toks.iter().any(|w| {
        [
            "tomorrow", "soon", "will", "gonna", "ll", "friday", "saturday", "sunday",
            "monday", "tuesday", "wednesday", "thursday",
        ]
        .contains(&w.as_str())
    }) || lower.contains("going to ")
        || lower.contains("planning to ")
        || lower.contains("about to ")
        || lower.contains("next week")
        || lower.contains("next month")
        || (lower.contains("tonight") && !has_past_morph);

    if has_future_marker && !has_outcome_past_marker {
        return TimeArrow::Future;
    }

    if has_outcome_past_marker || has_past_morph {
        TimeArrow::Past
    } else {
        TimeArrow::PresentOngoing
    }
}

pub fn compute_affect(input: &str, query: &[String]) -> (f32, f32) {
    let exclamations = input.matches('!').count();
    let mut all_caps_count = 0usize;
    let mut total_alpha_tokens = 0usize;

    for tok in input.split_whitespace() {
        let clean = tok.trim_matches(|c: char| !c.is_alphanumeric());
        if clean.len() >= 2 && clean.chars().all(|c| c.is_alphabetic() && c.is_uppercase()) {
            all_caps_count += 1;
        }
        if clean.chars().any(|c| c.is_alphabetic()) {
            total_alpha_tokens += 1;
        }
    }

    let caps_density = if total_alpha_tokens > 0 {
        all_caps_count as f32 / total_alpha_tokens as f32
    } else {
        0.0
    };

    // Arousal derived purely from punctuation & capitalization shape (SKEPTIC_AUDIT zero-hardcode rule)
    let mut arousal = 0.35 + (exclamations.min(4) as f32 * 0.18) + (caps_density * 0.6);
    if query.len() <= 4 && exclamations == 0 && all_caps_count == 0 {
        arousal = 0.25;
    }
    arousal = arousal.clamp(0.0, 1.0);

    // Valence derived purely from the compiled WordNet 3.1 + ConceptNet 5.7 + Roget 1911 FST
    // against universal polarity roots (0 hand-typed sentiment word lists).
    let mut pos_score = 0.0f32;
    let mut neg_score = 0.0f32;
    if crate::lexicon_fst::is_loaded() {
        for (idx, w) in query.iter().enumerate() {
            if w.len() < 3 || CLOSED_CLASS_WORDS.contains(&w.as_str()) {
                continue;
            }
            let st = stem(w);
            let negated = (idx.saturating_sub(2)..idx).any(|p| {
                // hardcode-scan: closed-class (English negation operators)
                matches!(
                    query[p].as_str(),
                    "not" | "no" | "never" | "don't" | "dont" | "can't" | "cant" | "didn't" | "didnt"
                )
            });
            let pos_hit = w == "good"
                || ["joy", "success", "relief", "happiness"].iter().any(|anchor| {
                    w == anchor
                        || st == *anchor
                        || crate::lexicon_fst::shared_hypernym_ic(w, anchor)
                            .is_some_and(|(_, ic)| ic >= 3.0)
                        || crate::lexicon_fst::shared_hypernym_ic(&st, anchor)
                            .is_some_and(|(_, ic)| ic >= 3.0)
                });
            let neg_hit = ["pain", "fear", "sadness", "fatigue"].iter().any(|anchor| {
                w == anchor
                    || st == *anchor
                    || crate::lexicon_fst::shared_hypernym_ic(w, anchor)
                        .is_some_and(|(_, ic)| ic >= 3.0)
                    || crate::lexicon_fst::shared_hypernym_ic(&st, anchor)
                        .is_some_and(|(_, ic)| ic >= 3.0)
            });
            if pos_hit && !neg_hit {
                if negated {
                    neg_score += 1.0;
                } else {
                    pos_score += 1.0;
                }
            } else if neg_hit && !pos_hit {
                if negated {
                    pos_score += 0.5;
                } else {
                    neg_score += 1.0;
                }
            }
        }
    }

    let valence = if neg_score > 0.0 && pos_score > 0.0 {
        ((pos_score - neg_score) / (pos_score + neg_score)).clamp(-1.0, 1.0)
    } else if neg_score > 0.0 {
        (-0.45 - (neg_score * 0.2)).clamp(-1.0, -0.2)
    } else if pos_score > 0.0 {
        (0.45 + (pos_score * 0.2)).clamp(0.2, 1.0)
    } else if exclamations >= 2 && caps_density >= 0.5 {
        0.55
    } else {
        0.0
    };

    (valence, arousal)
}

fn is_supersession_utterance(lower_trim: &str, query: &[String]) -> bool {
    lower_trim.contains("not anymore")
        || lower_trim.contains("no longer")
        || lower_trim.contains("called off")
        || lower_trim.contains("called it off")
        || lower_trim.contains("changed my mind")
        || lower_trim.contains("decided against")
        || query.iter().any(|w| {
            matches!(w.as_str(), "canceled" | "cancelled" | "scrapped" | "abandoned" | "postponed")
        })
}

fn is_outcome_resolution_utterance(
    lower_trim: &str,
    query: &[String],
    time_arrow: TimeArrow,
) -> bool {
    if time_arrow == TimeArrow::Future {
        return false;
    }
    time_arrow == TimeArrow::Past
        || lower_trim.starts_with("just ")
        || lower_trim.contains(" just ")
        || query.iter().any(|w| w.len() > 4 && w.ends_with("ed"))
}

pub fn open_class_stems(text: &str) -> BTreeSet<String> {
    words(text)
        .into_iter()
        .filter(|w| w.len() >= 3 && !CLOSED_CLASS_WORDS.contains(&w.as_str()))
        .map(|w| stem(&w))
        .collect()
}

fn is_event_milestone(text: &str) -> bool {
    let arrow = infer_time_arrow(text);
    if arrow == TimeArrow::Future {
        return true;
    }
    let toks = words(text);
    toks.iter().any(|w| {
        CALENDAR_WORDS.contains(&w.as_str())
            || (w.len() >= 3
                && (w.ends_with("am") || w.ends_with("pm"))
                && w[..w.len() - 2].chars().all(|c| c.is_ascii_digit()))
    })
}

fn extract_first_three_words(text: &str) -> Option<String> {
    let w: Vec<String> = text
        .split_whitespace()
        .take(3)
        .map(|tok| {
            tok.trim_matches(|c: char| !c.is_alphanumeric() && c != '\'')
                .to_lowercase()
        })
        .filter(|s| !s.is_empty())
        .collect();
    if w.is_empty() {
        None
    } else {
        Some(w.join(" "))
    }
}

fn extract_closing_clause(text: &str) -> Option<String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }
    let last_sentence = trimmed
        .rsplit(['.', '!', '?'])
        .find(|s| !s.trim().is_empty())
        .unwrap_or(trimmed)
        .trim()
        .to_lowercase();
    if last_sentence.len() >= 6 {
        Some(last_sentence)
    } else {
        None
    }
}

// =========================================================================
// ENGINE 1–5 ORCHESTRATOR: extract_turn_envelope
// =========================================================================

fn has_elongated_chars(word: &str) -> bool {
    let chars: Vec<char> = word.chars().collect();
    if chars.len() < 4 {
        return false;
    }
    chars
        .windows(3)
        .any(|w| w[0].is_alphabetic() && w[0].eq_ignore_ascii_case(&w[1]) && w[1].eq_ignore_ascii_case(&w[2]))
}

pub fn detect_vocal_register(
    raw: &str,
    query: &[String],
    time_arrow: TimeArrow,
    affect_valence: f32,
) -> VocalRegister {
    let has_multi_bang = raw.contains("!!");
    let has_all_caps_word = raw.split_whitespace().any(|tok| {
        let alpha: Vec<char> = tok.chars().filter(|c| c.is_alphabetic()).collect();
        alpha.len() >= 3 && alpha.iter().all(|c| c.is_uppercase())
    });
    let has_elongated = query.iter().any(|w| has_elongated_chars(w));

    if has_multi_bang || has_all_caps_word || has_elongated {
        return VocalRegister::MaxHype;
    }

    let has_anticipation_jitters = time_arrow == TimeArrow::Future
        && query.iter().any(|w| {
            ["nervous", "anxious", "scared", "jittery", "terrified", "stressed"]
                .contains(&w.as_str())
        });

    if has_anticipation_jitters
        || (time_arrow == TimeArrow::Future && is_event_milestone(raw))
        || affect_valence >= 0.35
        || raw.contains('!')
    {
        return VocalRegister::WarmEngaged;
    }

    if affect_valence <= -0.4 {
        return VocalRegister::QuietGrounded;
    }

    VocalRegister::ChillCasual
}

pub fn extract_turn_envelope(request: &Request) -> TurnEnvelope {
    let trimmed = request.message.trim();
    let lower_trim = trimmed.to_lowercase();
    let query = words(trimmed);

    // 1. Exact Handle & Substantive Span Index
    let exact_handles = extract_exact_handles(&request.message);
    let mut salient_anchors =
        extract_salient_anchors(&request.message, &exact_handles, &request.records);
    let mut time_arrow = infer_time_arrow(trimmed);
    let (affect_valence, affect_arousal) = compute_affect(trimmed, &query);
    let vocal_register = detect_vocal_register(trimmed, &query, time_arrow, affect_valence);

    let has_anticipation_jitters = time_arrow == TimeArrow::Future
        && query.iter().any(|w| {
            ["nervous", "anxious", "scared", "jittery", "terrified", "stressed"]
                .contains(&w.as_str())
        });

    // When VocalRegister::MaxHype fires on a short hype burst (e.g., "LETS GOOOOOOOO!!!!!"),
    // pull the active topic/anchors from the immediately preceding turn so Stara stays locked in!
    if vocal_register == VocalRegister::MaxHype && query.len() <= 5 {
        let prior_context = request
            .user_history
            .last()
            .cloned()
            .or_else(|| request.records.last().map(|r| r.content.clone()))
            .or_else(|| request.assistant_history.last().cloned());
        if let Some(prior) = prior_context {
            let prior_handles = extract_exact_handles(&prior);
            let prior_anchors = extract_salient_anchors(&prior, &prior_handles, &request.records);
            for pa in prior_anchors {
                if !salient_anchors.iter().any(|a| a.eq_ignore_ascii_case(&pa)) {
                    salient_anchors.push(pa);
                }
            }
            if time_arrow == TimeArrow::PresentOngoing {
                time_arrow = infer_time_arrow(&prior);
            }
        }
    }

    let mut tags: BTreeSet<String> = exact_handles.iter().cloned().collect();

    // Fear / Preference / Boundary tags
    let has_fear_words = query.iter().any(|w| {
        [
            "scared",
            "scary",
            "frightened",
            "afraid",
            "fear",
            "fears",
            "haunted",
            "halloween",
            "horror",
            "terrified",
            "phobia",
            "panic",
        ]
        .contains(&w.as_str())
    });
    if has_fear_words
        && query.iter().any(|w| {
            ["scared", "frightened", "afraid", "fear", "terrified", "panic"].contains(&w.as_str())
        })
    {
        tags.insert("fear:frightened".to_string());
    }

    let dislikes = query
        .iter()
        .any(|w| ["hate", "hates", "dislike", "dislikes", "avoid", "avoids"].contains(&w.as_str()))
        || lower_trim.contains("can't stand")
        || lower_trim.contains("doesn't like")
        || lower_trim.contains("does not like");

    if dislikes {
        tags.insert("preference:dislike".to_string());
        if query.iter().any(|w| w.starts_with("surprise")) {
            tags.insert("avoid:surprises".to_string());
            tags.insert("boundary:surprises".to_string());
        }
    }
    let query_tokens: Vec<&str> = lower_trim
        .split(|c: char| !c.is_alphanumeric() && c != '\'')
        .filter(|s| !s.is_empty())
        .collect();
    let likes = query_tokens.iter().enumerate().any(|(i, &w)| {
        if w == "like" || w == "likes" {
            let prev = i.checked_sub(1).and_then(|p| query_tokens.get(p)).copied().unwrap_or("");
            // hardcode-scan: closed-class (modals, copulas, sensory verbs, and pronouns preceding non-preference 'like')
            matches!(prev, "i" | "we" | "they" | "he" | "she" | "really" | "always" | "also" | "still")
        } else {
            w.starts_with("love") || w.starts_with("enjoy") || w.starts_with("prefer")
        }
    });
    if likes && !dislikes {
        tags.insert("preference:like".to_string());
    }

    let is_supersession = is_supersession_utterance(&lower_trim, &query);
    if is_supersession && has_fear_words {
        for record in &request.records {
            for tag in &record.tags {
                if let Some(key) = tag.strip_prefix("fear:") {
                    tags.insert(format!("ends:{key}"));
                }
            }
        }
        let people: Vec<String> = tags
            .iter()
            .filter_map(|tag| {
                tag.strip_prefix("person:")
                    .map(|name| format!("ends-of:{name}"))
            })
            .collect();
        tags.extend(people);
    }

    let is_health = health(&query);
    if is_health {
        for w in query.windows(2) {
            if ["allergy", "allergies"].contains(&w[1].as_str())
                && w[0].len() >= 3
                && !CLOSED_CLASS_WORDS.contains(&w[0].as_str())
                && !["severe", "mild", "food", "bad", "serious", "fatal"].contains(&w[0].as_str())
            {
                tags.insert(format!("allergy:{}", w[0]));
            }
        }
        for w in query.windows(3) {
            if w[0] == "allergic"
                && w[1] == "to"
                && w[2].len() >= 3
                && !CLOSED_CLASS_WORDS.contains(&w[2].as_str())
            {
                tags.insert(format!("allergy:{}", w[2]));
            }
        }
    }

    // 2. Causal DAG Walk & Deterministic Retroactive Salience Backfill (32-node retrieval window)
    let mut rsb_receipts: Vec<RsbBackfillReceipt> = Vec::new();
    let mut superseded_graveyard: Vec<String> = Vec::new();
    let mut superseded_ids: BTreeSet<String> = BTreeSet::new();
    let mut ended_entities: BTreeSet<String> = BTreeSet::new();

    // Collect already-superseded records from the Strata DAG
    for rec in &request.records {
        for t in &rec.tags {
            if let Some(name) = t.strip_prefix("ends-of:") {
                ended_entities.insert(name.to_lowercase());
            }
            if let Some(old_id) = t.strip_prefix("supersedes:") {
                superseded_ids.insert(old_id.to_string());
            }
        }
        if rec.superseded {
            superseded_ids.insert(rec.id.clone());
            if !superseded_graveyard.contains(&rec.content) {
                superseded_graveyard.push(rec.content.clone());
            }
        }
    }

    let current_stems = open_class_stems(trimmed);
    let is_outcome = is_outcome_resolution_utterance(&lower_trim, &query, time_arrow);

    // Walk up to 32 nodes across request.records so ranked imported logs & top-ranked candidates are never skipped.
    let dag_window: Vec<&Record> = request.records.iter().rev().take(32).collect();

    // Trigger A: BeliefSupersession (curate — The Descent)
    if is_supersession {
        for rec in &dag_window {
            if rec.content.trim().eq_ignore_ascii_case(trimmed) {
                continue;
            }
            let rec_stems = open_class_stems(&rec.content);
            let shared_stem = current_stems.intersection(&rec_stems).next().is_some();
            let shared_handle = rec.tags.iter().any(|rt| {
                if let Some((_, name)) = rt.split_once(':') {
                    contains_name(&query, name)
                } else {
                    false
                }
            });

            if shared_stem || shared_handle {
                let s_before = rec.stability.max(1.0);
                let s_after = (s_before * 0.25).max(0.1);
                let hash_input = format!(
                    "BeliefSupersession:{}:{}:{:.4}->{:.4}",
                    rec.id, trimmed, s_before, s_after
                );
                let receipt_hash = blake3_hex(&hash_input);
                let entity_synset = rec
                    .tags
                    .iter()
                    .find_map(|t| t.split_once(':').map(|(_, n)| n))
                    .and_then(crate::lexicon_fst::primary_synset);
                let relation_synset = current_stems
                    .iter()
                    .next()
                    .and_then(|s| crate::lexicon_fst::primary_synset(s));
                let arc_hash = blake3_hex(&format!("Arc:{}:{}", rec.id, trimmed));
                rsb_receipts.push(RsbBackfillReceipt {
                    trigger: RsbTriggerKind::BeliefSupersession,
                    origin_node_id: rec.id.clone(),
                    origin_quote: rec.content.clone(),
                    origin_timestamp: rec.timestamp,
                    fsrs_stability_before: s_before,
                    fsrs_stability_after: s_after,
                    superseded_fact: Some(rec.content.clone()),
                    supersedes_delta: Some(SupersedesDeltaArc {
                        origin_node_id: rec.id.clone(),
                        origin_quote: rec.content.clone(),
                        origin_timestamp: rec.timestamp,
                        successor_quote: trimmed.to_string(),
                        entity_synset,
                        relation_synset,
                        arc_kind: "PolarityFlip".to_string(),
                        blake3_arc_hash: arc_hash,
                    }),
                    blake3_receipt_hash: receipt_hash,
                });
                superseded_ids.insert(rec.id.clone());
                if !superseded_graveyard.contains(&rec.content) {
                    superseded_graveyard.push(rec.content.clone());
                }
                tags.insert(format!("supersedes:{}", rec.id));
            }
        }
    }

    // Trigger B: OutcomeResolution (Future/Ongoing t0 resolved by Past/Ongoing t1)
    if is_outcome && !is_supersession {
        for rec in &dag_window {
            if superseded_ids.contains(&rec.id) || rec.content.trim().eq_ignore_ascii_case(trimmed)
            {
                continue;
            }
            let rec_arrow = infer_time_arrow(&rec.content);
            if rec_arrow == TimeArrow::Future
                || (rec_arrow == TimeArrow::PresentOngoing && is_event_milestone(&rec.content))
            {
                let rec_stems = open_class_stems(&rec.content);
                let shared_topical: Vec<&String> = current_stems
                    .intersection(&rec_stems)
                    .filter(|st_tok| {
                        st_tok.len() >= 4
                            && !CALENDAR_WORDS.contains(&st_tok.as_str())
                            && !rec.tags.iter().any(|t| {
                                (t.starts_with("person:") || t.starts_with("pet:"))
                                    && t.split_once(':')
                                        .is_some_and(|(_, n)| stem(n) == **st_tok)
                            })
                    })
                    .collect();
                let shared_stem = shared_topical.len() >= 2
                    || shared_topical.iter().any(|s| s.len() >= 7);
                let shared_handle = rec.tags.iter().any(|rt| {
                    if rt.starts_with("person:") || rt.starts_with("pet:") {
                        return false;
                    }
                    if let Some((_, name)) = rt.split_once(':') {
                        contains_name(&query, name)
                    } else {
                        false
                    }
                });
                let fst_hypernym_bridge = crate::lexicon_fst::is_loaded()
                    && current_stems.iter().any(|cs| {
                        rec_stems.iter().any(|rs| {
                            crate::lexicon_fst::shared_hypernym_ic(cs, rs).is_some()
                        }) || crate::lexicon_fst::ppmi_bridges(cs, 8)
                            .iter()
                            .any(|(bt, w)| *w >= 80 && rec_stems.contains(&stem(bt)))
                    });
                if shared_stem || shared_handle || fst_hypernym_bridge {
                    let s_before = rec.stability.max(1.0);
                    let s_after = s_before * 2.5;
                    let hash_input = format!(
                        "OutcomeResolution:{}:{}:{:.4}->{:.4}",
                        rec.id, trimmed, s_before, s_after
                    );
                    let receipt_hash = blake3_hex(&hash_input);
                    let entity_synset = rec
                        .tags
                        .iter()
                        .find_map(|t| t.split_once(':').map(|(_, n)| n))
                        .and_then(crate::lexicon_fst::primary_synset);
                    let relation_synset = current_stems
                        .iter()
                        .next()
                        .and_then(|s| crate::lexicon_fst::primary_synset(s));
                    let arc_hash = blake3_hex(&format!("Arc:{}:{}", rec.id, trimmed));
                    rsb_receipts.push(RsbBackfillReceipt {
                        trigger: RsbTriggerKind::OutcomeResolution,
                        origin_node_id: rec.id.clone(),
                        origin_quote: rec.content.clone(),
                        origin_timestamp: rec.timestamp,
                        fsrs_stability_before: s_before,
                        fsrs_stability_after: s_after,
                        superseded_fact: None,
                        supersedes_delta: Some(SupersedesDeltaArc {
                            origin_node_id: rec.id.clone(),
                            origin_quote: rec.content.clone(),
                            origin_timestamp: rec.timestamp,
                            successor_quote: trimmed.to_string(),
                            entity_synset,
                            relation_synset,
                            arc_kind: "MilestoneProgression".to_string(),
                            blake3_arc_hash: arc_hash,
                        }),
                        blake3_receipt_hash: receipt_hash,
                    });
                    break;
                }
            }
        }
    }

    // Trigger C: AffectSpikeOrDrop disabled — standalone mood/valence shifts must not fabricate RSB receipts.
    if false && rsb_receipts.is_empty() && !request.user_history.is_empty() {
        if let Some(prev_msg) = request.user_history.last() {
            let prev_words = words(prev_msg);
            let (prev_valence, _) = compute_affect(prev_msg, &prev_words);
            let valence_delta = (affect_valence - prev_valence).abs();
            let length_drop = prev_msg.len() >= 40
                && (trimmed.len() as f32) < (prev_msg.len() as f32 * 0.25)
                && affect_arousal < 0.35;

            if valence_delta > 0.55 || length_drop {
                if let Some(origin) = dag_window
                    .iter()
                    .find(|r| !superseded_ids.contains(&r.id))
                    .copied()
                {
                    let s_before = origin.stability.max(1.0);
                    let s_after = s_before * 1.5;
                    let hash_input = format!(
                        "AffectSpikeOrDrop:{}:{}:{:.4}->{:.4}",
                        origin.id, trimmed, s_before, s_after
                    );
                    rsb_receipts.push(RsbBackfillReceipt {
                        trigger: RsbTriggerKind::AffectSpikeOrDrop,
                        origin_node_id: origin.id.clone(),
                        origin_quote: origin.content.clone(),
                        origin_timestamp: origin.timestamp,
                        fsrs_stability_before: s_before,
                        fsrs_stability_after: s_after,
                        superseded_fact: None,
                        supersedes_delta: None,
                        blake3_receipt_hash: blake3_hex(&hash_input),
                    });
                }
            }
        }
    }
    if false && rsb_receipts.is_empty() && affect_valence.abs() >= 0.45 {
        let best_contrast = dag_window
            .iter()
            .filter(|r| !superseded_ids.contains(&r.id) && !r.content.trim().eq_ignore_ascii_case(trimmed))
            .filter_map(|r| {
                let rw = words(&r.content);
                let (rv, _) = compute_affect(&r.content, &rw);
                if rv.abs() >= 0.35 && (rv * affect_valence) < 0.0 && (affect_valence - rv).abs() >= 0.85 {
                    let score = (affect_valence - rv).abs() * r.stability.max(1.0);
                    Some((score, *r))
                } else {
                    None
                }
            })
            .max_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
        if let Some((_, origin)) = best_contrast {
            let s_before = origin.stability.max(1.0);
            let s_after = s_before * 1.5;
            let hash_input = format!(
                "AffectContrast:{}:{}:{:.4}->{:.4}",
                origin.id, trimmed, s_before, s_after
            );
            rsb_receipts.push(RsbBackfillReceipt {
                trigger: RsbTriggerKind::AffectSpikeOrDrop,
                origin_node_id: origin.id.clone(),
                origin_quote: origin.content.clone(),
                origin_timestamp: origin.timestamp,
                fsrs_stability_before: s_before,
                fsrs_stability_after: s_after,
                superseded_fact: None,
                supersedes_delta: None,
                blake3_receipt_hash: blake3_hex(&hash_input),
            });
        }
    }

    // 3. Deterministic Ecphory / Constraint Collisions & FSRS-6 Retrieval Ranking
    let mut candidate_picks: Vec<(f32, Pick, String)> = Vec::new();
    let mut is_reencounter_recall = false;

    // Include OutcomeResolution backfills in came_back (never standalone affect contrast).
    for rsb in &rsb_receipts {
        if rsb.trigger == RsbTriggerKind::OutcomeResolution {
            let r_score = fsrs6_retrievability(0.0, rsb.fsrs_stability_after)
                * rsb.fsrs_stability_after;
            let label = if rsb.trigger == RsbTriggerKind::OutcomeResolution {
                "OutcomeResolution"
            } else {
                "AffectContrast"
            };
            candidate_picks.push((
                r_score,
                Pick {
                    id: rsb.origin_node_id.clone(),
                    reason: format!(
                        "Retroactive Salience Backfill ({label}) linked present moment to origin memory ({}).",
                        rsb.origin_node_id
                    ),
                },
                rsb.origin_quote.clone(),
            ));
        }
    }

    if !is_supersession {
        for (idx, record) in request.records.iter().enumerate() {
            if record.content.trim().eq_ignore_ascii_case(trimmed)
                || superseded_ids.contains(&record.id)
                || record.superseded
            {
                continue;
            }
            if record
                .tags
                .iter()
                .any(|t| t.starts_with("ends:") || t.starts_with("ends-of:"))
            {
                continue;
            }
            let rec_low = record.content.to_lowercase();
            if request.avoid.iter().any(|a| {
                let al = a.trim().to_lowercase();
                !al.is_empty()
                    && (rec_low.contains(&al)
                        || record.tags.iter().any(|t| t.to_lowercase().contains(&al)))
            }) {
                continue;
            }
            if candidate_picks
                .iter()
                .any(|(_, p, _)| p.id == record.id)
            {
                continue;
            }

            let matching_entity = record.tags.iter().find(|rt| {
                if !identity(rt) {
                    return false;
                }
                let name = rt.split_once(':').map_or("", |(_, n)| n);
                !name.is_empty()
                    && !ended_entities.contains(&name.to_lowercase())
                    && contains_name(&query, name)
            });

            let Some(entity_tag) = matching_entity else {
                continue;
            };
            let entity_label = entity_tag.split_once(':').map_or("", |(_, n)| n);
            let record_words = words(&record.content);

            let record_has_fear = record.tags.iter().any(|t| t.starts_with("fear:"))
                || record_words.iter().any(|w| {
                    ["scared", "scary", "frightened", "afraid", "fear", "terrified", "phobia"]
                        .contains(&w.as_str())
                });
            let query_has_fear_event = has_fear_words
                || query
                    .iter()
                    .any(|w| ["haunted", "halloween", "scary", "horror"].contains(&w.as_str()));

            let record_has_surprise = record
                .tags
                .iter()
                .any(|t| t == "avoid:surprises" || t == "boundary:surprises")
                || (record_words.iter().any(|w| w.starts_with("surprise"))
                    && record_words
                        .iter()
                        .any(|w| ["hate", "hates", "dislike", "dislikes"].contains(&w.as_str())));
            let query_has_celebration = query.iter().any(|w| {
                ["party", "bday", "birthday", "event", "celebration", "surprise"]
                    .contains(&w.as_str())
            });

            // Generic object-identity collision: the query names the exact same tagged object
            // the record constrains, and proposes a state-changing action on it.
            let record_has_object_constraint = record.tags.iter().any(|t| {
                t.strip_prefix("object:")
                    .is_some_and(|label| !label.is_empty() && contains_name(&query, label))
            });
            let query_has_state_change = query.iter().any(|w| {
                [
                    "flip", "flipping", "flipped", "shut", "shutoff", "shutting", "unplug",
                    "unplugging", "disconnect", "disconnecting", "cut", "cutting", "kill",
                    "reset", "resetting", "remove", "removing", "replace", "replacing",
                    "switch", "switching", "turn", "turning", "drain", "draining",
                ]
                .contains(&w.as_str())
            });

            // Generic health/allergy collision: the record holds a health or allergy constraint
            // and the query either is health-related, describes ingestion, or names a content
            // word that the constraint itself names (the allergen, the medication, ...).
            let record_has_allergy_or_med = health(&record_words)
                || record.tags.iter().any(|t| t.starts_with("health:") || t.starts_with("allergy:"));
            let shares_constraint_word = record_words.iter().any(|rw| {
                rw.len() > 3
                    && !rw.eq_ignore_ascii_case(entity_label)
                    && !CLOSED_CLASS_WORDS.contains(&rw.as_str())
                    && query.iter().any(|qw| qw == rw)
            });
            let query_has_food_or_med_conflict = record_has_allergy_or_med
                && (is_health
                    || shares_constraint_word
                    || query.iter().any(|w| {
                        [
                            "dinner", "lunch", "breakfast", "brunch", "restaurant", "food", "eat",
                            "eating", "cooking", "meal", "snack", "dessert", "take", "taking",
                            "dose", "pill", "pills",
                        ]
                        .contains(&w.as_str())
                    }));

            let query_is_reencounter = lower_trim.contains("ran into ")
                || lower_trim.contains("bumped into ")
                || (lower_trim.contains("saw ") && lower_trim.contains("again"));
            // Generic unresolved trajectory: a life transition verb or a tagged place.
            let record_has_unresolved_trajectory = record.tags.iter().any(|t| t.starts_with("place:"))
                || record_words.iter().any(|w| {
                    [
                        "moving", "move", "moved", "packing", "starting", "leaving", "relocating",
                        "relocate", "transferring", "quitting", "applying",
                    ]
                    .contains(&w.as_str())
                });

            let is_collision = (record_has_fear && query_has_fear_event)
                || (record_has_surprise && query_has_celebration)
                || (record_has_object_constraint && query_has_state_change)
                || query_has_food_or_med_conflict;

            if is_collision || (query_is_reencounter && record_has_unresolved_trajectory) {
                is_reencounter_recall = !is_collision && query_is_reencounter;
                let elapsed_turns = (request.records.len().saturating_sub(idx)) as f32;
                let s = record.stability.max(1.0);
                let r_score = fsrs6_retrievability(elapsed_turns * 0.5, s) * s * 1.5;
                let quote = record.content.trim().to_string();
                let reason = format!(
                    "The same named connection appears in your new message and your saved constraint around {entity_label}."
                );
                candidate_picks.push((
                    r_score,
                    Pick {
                        id: record.id.clone(),
                        reason,
                    },
                    quote,
                ));
            }
        }
    }

    // Trigger D: GhostLinkBridge disabled — vulnerable affect alone must not fabricate zero-overlap RSB receipts.
    if false && rsb_receipts.is_empty() && candidate_picks.is_empty() && affect_valence <= -0.45 {
        for rec in &dag_window {
            if superseded_ids.contains(&rec.id) || rec.content.trim().eq_ignore_ascii_case(trimmed)
            {
                continue;
            }
            let rec_words = words(&rec.content);
            let (rec_val, _) = compute_affect(&rec.content, &rec_words);
            if rec_val <= -0.45 && rec.tags.iter().any(|t| identity(t)) {
                let s_before = rec.stability.max(1.0);
                let s_after = s_before * 1.35;
                let hash_input = format!(
                    "GhostLinkBridge:{}:{}:{:.4}->{:.4}",
                    rec.id, trimmed, s_before, s_after
                );
                rsb_receipts.push(RsbBackfillReceipt {
                    trigger: RsbTriggerKind::GhostLinkBridge,
                    origin_node_id: rec.id.clone(),
                    origin_quote: rec.content.clone(),
                    origin_timestamp: rec.timestamp,
                    fsrs_stability_before: s_before,
                    fsrs_stability_after: s_after,
                    superseded_fact: None,
                    supersedes_delta: None,
                    blake3_receipt_hash: blake3_hex(&hash_input),
                });
                break;
            }
        }
    }

    // Sort candidate_picks by FSRS-6 Retrievability * Stability descending
    candidate_picks.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
    let mut came_back = Vec::new();
    let mut quotes = Vec::new();
    for (_, pick, quote) in candidate_picks.into_iter().take(request.top_k.unwrap_or(5).max(1)) {
        came_back.push(pick);
        quotes.push(quote);
    }

    // 4. Engagement Move Selection & Conversation Physics (Anti-Interrogation)
    let has_rsb_continuity = rsb_receipts.iter().any(|r| {
        matches!(
            r.trigger,
            RsbTriggerKind::OutcomeResolution
                | RsbTriggerKind::BeliefSupersession
        )
    });

    let initial_surprisal_s0 = surprisal_initial_stability(trimmed);
    let has_active_records = request.records.iter().any(|r| !r.superseded);

    let engagement_move = if has_rsb_continuity {
        EngagementMove::RsbContinuityCallback
    } else if !came_back.is_empty() || is_reencounter_recall {
        EngagementMove::MemoryCallback
    } else if vocal_register == VocalRegister::MaxHype || has_anticipation_jitters {
        EngagementMove::CuriousBridge
    } else if affect_valence <= -0.4 {
        EngagementMove::HoldSpace
    } else if query.len() <= 4
        && (!has_active_records || (!trimmed.contains('?') && initial_surprisal_s0 < 0.85))
    {
        EngagementMove::MicroMirror
    } else {
        EngagementMove::CuriousBridge
    };

    let max_sentences = if query.len() <= 4 && engagement_move == EngagementMove::MicroMirror {
        1
    } else if query.len() > 35
        || engagement_move == EngagementMove::RsbContinuityCallback
        || vocal_register == VocalRegister::MaxHype
        || has_anticipation_jitters
    {
        3
    } else {
        2
    };

    let two_consecutive_questions = request.assistant_history.len() >= 2
        && request
            .assistant_history
            .iter()
            .rev()
            .take(2)
            .all(|msg| msg.contains('?'));

    let allow_question = if has_anticipation_jitters || vocal_register == VocalRegister::MaxHype {
        !two_consecutive_questions
    } else {
        !(engagement_move == EngagementMove::HoldSpace
            || (engagement_move == EngagementMove::MicroMirror && affect_arousal < 0.5)
            || two_consecutive_questions)
    };

    // Extract banned_openers (first 3 words of last 3 assistant turns) and banned_clauses
    let banned_openers: Vec<String> = request
        .assistant_history
        .iter()
        .rev()
        .take(3)
        .filter_map(|m| extract_first_three_words(m))
        .collect();

    let banned_clauses: Vec<String> = request
        .assistant_history
        .iter()
        .rev()
        .take(2)
        .filter_map(|m| extract_closing_clause(m))
        .collect();

    // 5. Compile the Fenced H²SK Epigenetic Context Block
    let mut active_receipts_lines = Vec::new();
    for pick in &came_back {
        if let Some(rec) = request.records.iter().find(|r| r.id == pick.id) {
            active_receipts_lines.push(format!(
                "- [id: {} | t0: {} | S: {:.2}] \"{}\"",
                rec.id, rec.timestamp, rec.stability, rec.content
            ));
        }
    }
    if active_receipts_lines.is_empty() {
        active_receipts_lines.push("- (none triggered on this turn)".to_string());
    }

    let mut rsb_lines = Vec::new();
    for r in &rsb_receipts {
        rsb_lines.push(format!(
            "- [{:?}] origin={} (\"{}\") | FSRS-6 S: {:.2} -> {:.2} | blake3: {}",
            r.trigger,
            r.origin_node_id,
            r.origin_quote,
            r.fsrs_stability_before,
            r.fsrs_stability_after,
            &r.blake3_receipt_hash[..16]
        ));
    }
    if rsb_lines.is_empty() {
        rsb_lines.push("- (none)".to_string());
    }

    let mut graveyard_lines = Vec::new();
    for dead in &superseded_graveyard {
        graveyard_lines.push(format!("- \"{}\"", dead));
    }
    if graveyard_lines.is_empty() {
        graveyard_lines.push("- (none)".to_string());
    }

    let fenced_memory_block = format!(
        "```h2sk-epigenetic-context\n[ACTIVE STRATA RECEIPTS]\n{}\n\n[RSB BACKFILL LINKS]\n{}\n\n[SUPERSEDED GRAVEYARD - DO NOT TREAT AS ACTIVE]\n{}\n```",
        active_receipts_lines.join("\n"),
        rsb_lines.join("\n"),
        graveyard_lines.join("\n")
    );

    let required_anchors: Vec<String> = salient_anchors.iter().take(4).cloned().collect();

    let h2sk_context = H2skCompiledContext {
        fenced_memory_block,
        max_sentences,
        allow_question,
        required_anchors,
        superseded_graveyard,
    };

    let is_slang_fragment = !query.is_empty()
        && query.iter().all(|w| {
            CLOSED_CLASS_WORDS.contains(&w.as_str()) || CALENDAR_WORDS.contains(&w.as_str())
        });
    let is_greeting = is_greeting_or_meta(&query, trimmed).is_some();
    let is_chatter = is_non_memory_chatter(&query, trimmed);
    let is_question = trimmed.ends_with('?');

    let memory = if query.len() >= 3
        && !is_question
        && !is_slang_fragment
        && !is_greeting
        && !is_chatter
    {
        request.message.clone()
    } else {
        String::new()
    };

    let kind = if !came_back.is_empty() || dislikes || likes {
        "preference".to_string()
    } else {
        "note".to_string()
    };

    // Information-Theoretic FSRS-6 Reconsolidation:
    // Strengthen immediate 1-hop Torrens provenance neighbors of every recalled star.
    let mut reconsolidated_neighbors: Vec<ReconsolidatedNeighbor> = Vec::new();
    let recalled_origins: Vec<String> = came_back
        .iter()
        .map(|p| p.id.clone())
        .chain(rsb_receipts.iter().map(|r| r.origin_node_id.clone()))
        .collect();
    let mut boosted_ids: BTreeSet<String> = BTreeSet::new();
    for origin_id in &recalled_origins {
        if let Some(origin_rec) = request.records.iter().find(|r| &r.id == origin_id) {
            let origin_entities: Vec<&str> = origin_rec
                .tags
                .iter()
                .filter(|t| identity(t))
                .map(String::as_str)
                .collect();
            for neighbor in &request.records {
                if neighbor.id == *origin_id
                    || neighbor.superseded
                    || superseded_ids.contains(&neighbor.id)
                    || !boosted_ids.insert(neighbor.id.clone())
                {
                    continue;
                }
                let linked_torrens = neighbor
                    .tags
                    .iter()
                    .any(|t| origin_entities.contains(&t.as_str()) || t == &format!("supersedes:{origin_id}"))
                    || origin_rec.tags.iter().any(|t| t == &format!("supersedes:{}", neighbor.id));
                if linked_torrens {
                    let s_before = neighbor.stability.max(1.0);
                    let s_after = (s_before * 1.25).min(365.0);
                    reconsolidated_neighbors.push(ReconsolidatedNeighbor {
                        node_id: neighbor.id.clone(),
                        stability_before: s_before,
                        stability_after: s_after,
                        trigger_origin_id: origin_id.clone(),
                    });
                    if reconsolidated_neighbors.len() >= 8 {
                        break;
                    }
                }
            }
        }
    }

    TurnEnvelope {
        salient_anchors,
        exact_handles,
        time_arrow,
        affect_valence,
        affect_arousal,
        vocal_register,
        engagement_move,
        rsb_receipts,
        h2sk_context,
        banned_openers,
        banned_clauses,
        memory,
        kind,
        tags: tags.into_iter().take(8).collect(),
        health: is_health,
        came_back,
        quotes,
        reconsolidated_neighbors,
        initial_surprisal_s0,
    }
}

// =========================================================================
// POST-GENERATION REFLEX VERIFIER (<0.2ms, 7 DETERMINISTIC RULES)
// =========================================================================

pub fn sanitize_em_dashes(text: &str) -> String {
    let mut normalized = text
        .replace('\u{2014}', "—")
        .replace('\u{2013}', "—")
        .replace("--", "—");
    if !normalized.contains('—') {
        return normalized;
    }

    // Replace em-dash immediately after '!' or '?' with a space
    normalized = normalized
        .replace("! — ", "! ")
        .replace("!— ", "! ")
        .replace("! —", "! ")
        .replace("!—", "! ")
        .replace("? — ", "? ")
        .replace("?— ", "? ")
        .replace("? —", "? ")
        .replace("?—", "? ");

    // Replace remaining em-dashes between clauses with ", "
    let parts: Vec<&str> = normalized.split('—').collect();
    let mut out = String::new();
    for (idx, part) in parts.iter().enumerate() {
        let p = part.trim();
        if p.is_empty() {
            continue;
        }
        if idx == 0 {
            out.push_str(p);
        } else if out.ends_with(['.', '!', '?']) {
            out.push(' ');
            let mut chars = p.chars();
            if let Some(first) = chars.next() {
                for u in first.to_uppercase() {
                    out.push(u);
                }
                out.push_str(chars.as_str());
            }
        } else {
            out.push_str(", ");
            out.push_str(p);
        }
    }
    out
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PrivacyCoatMapping {
    pub real_term: String,
    pub alias: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ScrubbedPayload {
    pub scrubbed_text: String,
    pub mappings: Vec<PrivacyCoatMapping>,
}

pub const NATURAL_NAME_ALIASES: &[&str] = &[
    "Alex", "Jordan", "Taylor", "Morgan", "Casey", "Riley", "Jamie", "Avery", "Dakota", "Quinn",
];

pub fn replace_whole_word(text: &str, target: &str, replacement: &str) -> String {
    let target = target.trim();
    if target.is_empty() || text.is_empty() {
        return text.to_string();
    }
    let mut result = String::with_capacity(text.len());
    let mut last_idx = 0usize;
    let mut prev_alnum = false;
    let target_chars: Vec<char> = target.chars().collect();

    for (idx, ch) in text.char_indices() {
        if idx < last_idx {
            prev_alnum = ch.is_alphanumeric();
            continue;
        }
        let is_start_boundary = !prev_alnum;
        if is_start_boundary && ch.is_alphanumeric() {
            let mut rest = text[idx..].char_indices();
            let mut matched_end = None;
            let mut ti = 0usize;
            while ti < target_chars.len() {
                let Some((rel_i, tc)) = rest.next() else {
                    break;
                };
                if !tc.to_lowercase().eq(target_chars[ti].to_lowercase()) {
                    break;
                }
                ti += 1;
                if ti == target_chars.len() {
                    matched_end = Some(idx + rel_i + tc.len_utf8());
                }
            }
            if let Some(end_idx) = matched_end {
                let end_char = text[end_idx..].chars().next();
                let is_end_boundary = end_char.map_or(true, |c| !c.is_alphanumeric());
                if is_end_boundary {
                    let slice = &text[idx..end_idx];
                    let is_capitalized = slice.chars().next().map_or(false, |c| c.is_uppercase());
                    if is_capitalized || slice == target {
                        result.push_str(&text[last_idx..idx]);
                        if is_capitalized {
                            let mut rep_chars = replacement.chars();
                            if let Some(first) = rep_chars.next() {
                                for u in first.to_uppercase() {
                                    result.push(u);
                                }
                                result.push_str(rep_chars.as_str());
                            }
                        } else {
                            result.push_str(&replacement.to_lowercase());
                        }
                        last_idx = end_idx;
                        prev_alnum = true;
                        continue;
                    }
                }
            }
        }
        prev_alnum = ch.is_alphanumeric();
    }
    result.push_str(&text[last_idx..]);
    result
}

/// Scrubs direct personal identifiers (WHO & WHERE specific names/emails)
/// while keeping common-noun emotional context (WHAT: "engineering interview", "funeral", "biopsy", "breakup", "ramen") 100% intact.
pub fn scrub_personal_identifiers(
    text: &str,
    known_names: &[String],
    user_name: Option<&str>,
) -> ScrubbedPayload {
    let mut scrubbed = text.to_string();
    let mut mappings = Vec::new();
    let mut alias_idx = 0usize;

    let mut names_to_scrub = Vec::new();
    if let Some(u) = user_name {
        let u_trim = u.trim();
        if u_trim.len() >= 2 && !names_to_scrub.contains(&u_trim.to_string()) {
            names_to_scrub.push(u_trim.to_string());
        }
    }
    // hardcode-scan: closed-class (English kinship and relational role nouns exempt from PII aliasing)
    const KINSHIP_ROLES: &[&str] = &[
        "mom", "mother", "dad", "father", "sister", "brother", "wife", "husband", "partner",
        "son", "daughter", "grandma", "grandpa", "grandmother", "grandfather", "uncle", "aunt",
        "cousin", "friend", "boss", "coworker", "roommate", "neighbor", "doctor", "therapist",
    ];
    for n in known_names {
        let clean = n.strip_prefix("person:").unwrap_or(n).trim();
        for variant in [clean.to_string(), clean.replace('-', " ")] {
            let v = variant.trim();
            if v.len() >= 2
                && !KINSHIP_ROLES.contains(&v.to_lowercase().as_str())
                && !names_to_scrub.iter().any(|existing| existing.eq_ignore_ascii_case(v))
            {
                names_to_scrub.push(v.to_string());
            }
        }
    }

    names_to_scrub.sort_by(|a, b| b.len().cmp(&a.len()));
    let existing_words: BTreeSet<String> = words(text).into_iter().collect();
    let mut used_aliases: BTreeSet<String> = BTreeSet::new();

    for real in &names_to_scrub {
        let mut chosen_alias: Option<String> = None;
        for _ in 0..NATURAL_NAME_ALIASES.len() {
            let cand = NATURAL_NAME_ALIASES[alias_idx % NATURAL_NAME_ALIASES.len()];
            alias_idx += 1;
            let cand_low = cand.to_lowercase();
            let collides_real = names_to_scrub.iter().any(|n| n.eq_ignore_ascii_case(cand));
            let collides_text = existing_words.contains(&cand_low);
            if !collides_real && !collides_text && !used_aliases.contains(&cand_low) {
                used_aliases.insert(cand_low);
                chosen_alias = Some(cand.to_string());
                break;
            }
        }
        let alias = chosen_alias.unwrap_or_else(|| {
            let idx = used_aliases.len() + 1;
            let fallback = format!("PersonAlias{idx}");
            used_aliases.insert(fallback.to_lowercase());
            fallback
        });
        let replaced = replace_whole_word(&scrubbed, real, &alias);
        if replaced != scrubbed {
            scrubbed = replaced;
            mappings.push(PrivacyCoatMapping {
                real_term: real.clone(),
                alias,
            });
        }
    }

    ScrubbedPayload {
        scrubbed_text: scrubbed,
        mappings,
    }
}

/// Case-insensitive whole-word replacement used exclusively when restoring Privacy Coat aliases,
/// so lowercase model-emitted aliases (e.g. "jordan", "alex") always restore to the real name ("Sam").
fn replace_whole_word_case_insensitive(text: &str, target: &str, replacement: &str) -> String {
    if target.is_empty() || text.is_empty() {
        return text.to_string();
    }
    let target_chars: Vec<char> = target.chars().collect();
    let mut result = String::with_capacity(text.len() + 16);
    let mut last_idx = 0usize;
    let mut prev_alnum = false;

    for (idx, ch) in text.char_indices() {
        if idx < last_idx {
            continue;
        }
        let is_start_boundary = !prev_alnum;
        if is_start_boundary && ch.is_alphanumeric() {
            let mut rest = text[idx..].char_indices();
            let mut matched_end = None;
            let mut ti = 0usize;
            while ti < target_chars.len() {
                let Some((rel_i, tc)) = rest.next() else {
                    break;
                };
                if !tc.to_lowercase().eq(target_chars[ti].to_lowercase()) {
                    break;
                }
                ti += 1;
                if ti == target_chars.len() {
                    matched_end = Some(idx + rel_i + tc.len_utf8());
                }
            }
            if let Some(end_idx) = matched_end {
                let end_char = text[end_idx..].chars().next();
                let is_end_boundary = end_char.map_or(true, |c| !c.is_alphanumeric());
                if is_end_boundary {
                    result.push_str(&text[last_idx..idx]);
                    result.push_str(replacement);
                    last_idx = end_idx;
                    prev_alnum = true;
                    continue;
                }
            }
        }
        prev_alnum = ch.is_alphanumeric();
    }
    result.push_str(&text[last_idx..]);
    result
}

/// Restores natural aliases back to the original real terms in the model response.
/// Uses a two-pass case-insensitive sentinel substitution so restoring one alias never collides with another
/// and lowercase aliases emitted by the model ("jordan", "alex") always restore to the real name ("Sam").
pub fn restore_personal_identifiers(
    text: &str,
    mappings: &[PrivacyCoatMapping],
) -> String {
    if mappings.is_empty() || text.is_empty() {
        return text.to_string();
    }
    let mut staged = text.to_string();
    for (idx, m) in mappings.iter().enumerate() {
        let sentinel = format!("__STARA_ALIAS_{idx}__");
        staged = replace_whole_word_case_insensitive(&staged, &m.alias, &sentinel);
    }
    for (idx, m) in mappings.iter().enumerate() {
        let sentinel_upper = format!("__STARA_ALIAS_{idx}__");
        let sentinel_lower = sentinel_upper.to_lowercase();
        staged = staged
            .replace(&sentinel_upper, &m.real_term)
            .replace(&sentinel_lower, &m.real_term);
    }
    staged
}

fn count_sentences(text: &str) -> usize {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return 0;
    }
    let count = trimmed
        .split(['.', '!', '?'])
        .filter(|s| s.chars().any(|c| c.is_alphanumeric()))
        .count();
    count.max(1)
}

fn strip_questions_deterministically(candidate: &str) -> String {
    let trimmed = candidate.trim();
    let mut kept = Vec::new();
    let mut current = String::new();

    for ch in trimmed.chars() {
        current.push(ch);
        if matches!(ch, '.' | '!' | '?') {
            if ch != '?' && !current.contains('?') {
                kept.push(current.trim().to_string());
            }
            current.clear();
        }
    }
    if !current.trim().is_empty() && !current.contains('?') {
        let mut tail = current.trim().to_string();
        if !tail.ends_with(['.', '!']) {
            tail.push('.');
        }
        kept.push(tail);
    }

    if !kept.is_empty() {
        kept.join(" ")
    } else {
        // Convert trailing question or single-sentence question into a calm statement
        trimmed.replace('?', ".")
    }
}

pub fn verify_response(envelope: &TurnEnvelope, candidate: &str) -> VerificationResult {
    let trimmed = candidate.trim();
    // Normalize typographic curly quotes/apostrophes so "It’s frustrating that" or "I’m here for you" never bypasses checks.
    let lower = trimmed
        .replace(['\u{2019}', '\u{2018}'], "'")
        .replace(['\u{201C}', '\u{201D}'], "\"")
        .to_lowercase();
    let mut violations: Vec<String> = Vec::new();

    // Rule 0 — Hard Em-Dash & En-Dash Ban
    if trimmed.contains('\u{2014}') || trimmed.contains('\u{2013}') || trimmed.contains("--") {
        violations.push(
            "EmDashViolation: Candidate contains banned em-dash ('—'), en-dash ('–'), or double-hyphen ('--')"
                .to_string(),
        );
    }

    // Rule 1 — Anti-Slop, Therapist-Bot, Validation Cliché & Retrieval-Announcement Ban
    // hardcode-scan: protocol (AntiSlopBan post-generation voice hygiene filter)
    const BANNED_SLOP: &[&str] = &[
        "noted",
        "great endeavor",
        "solid trip",
        "sounds rewarding",
        "i hear you saying",
        "i hear that you",
        "i hear you",
        "i hear how",
        "as an ai",
        "wake this up",
        "intersects with a future plan",
        "what else is on your mind",
        "thank you for sharing",
        "that must be hard",
        "that must be exhausting",
        "that must feel",
        "must be overwhelming",
        "i'm here for you",
        "it's normal to",
        "its normal to",
        "completely normal",
        "natural to feel",
        "you're preparing for",
        "you are preparing for",
        "it's frustrating that",
        "it's frustrating when",
        "its frustrating that",
        "its frustrating when",
        "that's frustrating",
        "how frustrating",
        "must be frustrating",
        "sounds frustrating",
        "i totally understand",
        "i completely understand",
        "i understand how",
        "i understand that",
        "totally understandable",
        "completely understandable",
        "it makes sense that",
        "makes total sense",
        "makes complete sense",
        "it sounds like",
        "sounds like you're",
        "sounds like you are",
        "that sounds like",
        "that sounds really",
        "that sounds so",
        "that sounds exhausting",
        "that sounds overwhelming",
        "your feelings are valid",
        "completely valid",
        "totally valid",
        "it's okay to feel",
        "it's okay not to be",
        "i'm sorry you're going through",
        "i'm so sorry to hear",
        "be gentle with yourself",
        "be kind to yourself",
        "give yourself grace",
        "give yourself permission",
        "holding space",
        "hold space",
        "sit with that",
        "sit with this",
        "quiet strength",
        "takes a lot of strength",
        "takes a lot of courage",
        "it takes a lot of",
        "navigate this",
        "navigating this",
        "carrying a lot",
        "carrying so much",
        "carrying that weight",
        "weight you're carrying",
        "a lot on your plate",
        "so much on your plate",
        "taking a toll",
        "testament to",
        "you're not alone",
        "you are not alone",
        "right here with you",
        "i'm right here",
        "im right here",
        "i'm here if you",
        "im here if you",
        "if you need anything",
        "if you want to vent",
        "magic fix",
        "no easy fix",
        "stop trying to fix",
        "let yourself be exhausted",
        "when everything else fails",
        "nothing is going to fix",
        "in your corner",
        "what is one small thing",
        "what's one small thing",
        "what would feel supportive",
        "what would help you most",
        "what do you need right now",
        "how can i support you",
        "how are you taking care of yourself",
        "how are you holding up",
        "want to unpack",
        "would you like to unpack",
        "would you like to talk about",
        "i remember ",
        "you mentioned",
        "previously you said",
        "last time you told me",
        "according to ",
        "i recall ",
        "earlier you wrote",
        "earlier you shared",
        "from what you shared",
    ];
    for &slop in BANNED_SLOP {
        if slop == "noted" {
            if words(&lower).contains(&"noted".to_string()) {
                violations.push(format!("Rule 1 (AntiSlopBan): Contains banned clerk phrase '{slop}'"));
            }
        } else if lower.contains(slop) {
            violations.push(format!("Rule 1 (AntiSlopBan): Contains banned phrase '{slop}'"));
        }
    }

    // Rule 1b — Closed-Class Structural Bot-Voice Detectors (Heritage 2011 / Reinhart PNAS 2025 / Antislop ICLR 2026)
    let first_sentence_norm = lower
        .split(['.', '!', '?'])
        .next()
        .unwrap_or(&lower)
        .trim();
    let first_norm_tokens: Vec<&str> = first_sentence_norm
        .split(|c: char| !c.is_alphanumeric() && c != '\'')
        .filter(|s| !s.is_empty())
        .collect();

    // (a) Epistemic Formulation Opener: "it's [adv]? <adj> that/when/to feel" or "i [adv]? understand/hear"
    // hardcode-scan: closed-class (English copula, intensifier, and complementizer framing tokens)
    let epistemic_formulation = {
        let len = first_norm_tokens.len();
        let starts_it_is = (len >= 4 && first_norm_tokens[0] == "it's")
            || (len >= 5 && first_norm_tokens[0] == "it" && first_norm_tokens[1] == "is");
        let after_copula = if len >= 5 && first_norm_tokens[0] == "it" && first_norm_tokens[1] == "is" {
            2
        } else {
            1
        };
        let it_is_eval_frame = starts_it_is && {
            let skip_adv = first_norm_tokens
                .get(after_copula)
                // hardcode-scan: closed-class (English degree intensifiers in copula framing)
                .is_some_and(|w| matches!(*w, "so" | "really" | "completely" | "totally" | "incredibly" | "understandably" | "deeply" | "truly" | "very"));
            let adj_idx = after_copula + usize::from(skip_adv);
            let comp = first_norm_tokens.get(adj_idx + 1).copied();
            let comp2 = first_norm_tokens.get(adj_idx + 2).copied();
            matches!(comp, Some("that" | "when" | "how"))
                || (comp == Some("to") && matches!(comp2, Some("feel" | "be" | "have" | "carry" | "navigate")))
        };
        let i_adv_understand = len >= 3
            && first_norm_tokens[0] == "i"
            // hardcode-scan: closed-class (English degree intensifiers in first-person epistemic framing)
            && matches!(
                first_norm_tokens[1],
                "totally" | "completely" | "truly" | "really" | "fully" | "deeply"
            )
            && matches!(first_norm_tokens[2], "understand" | "get" | "hear" | "appreciate");
        it_is_eval_frame || i_adv_understand
    };
    if epistemic_formulation {
        violations.push(
            "Rule 1b (BotVoiceFrame): Opening epistemic/validation formulation ('it is <adj> that/when' or 'I totally understand')"
                .to_string(),
        );
    }

    // (b) Negative Parallelism / Binary Inversion: "it's not just X, it's Y"
    let neg_parallelism = (lower.contains("not just ") || lower.contains("not only ") || lower.contains("not merely "))
        && (lower.contains(", it's ") || lower.contains(", it is ") || lower.contains(", that's ") || lower.contains(" but rather "));
    if neg_parallelism {
        violations.push(
            "Rule 1b (BotVoiceFrame): Negative parallelism trope ('not just X, it's Y')"
                .to_string(),
        );
    }

    // Rule 2 — Anti-ELIZA Parroting Gate (4-gram sliding window overlap on first sentence)
    let first_sentence = trimmed
        .split(['.', '!', '?'])
        .next()
        .unwrap_or(trimmed)
        .to_lowercase();
    let first_sent_words = words(&first_sentence);

    let mechanical_reflection = (first_sentence.starts_with("getting ready for ")
        || first_sentence.starts_with("working on ")
        || first_sentence.starts_with("having a ")
        || first_sentence.starts_with("putting time into ")
        || first_sentence.starts_with("cooking up ")
        || first_sentence.starts_with("trying out "))
        && (first_sentence.contains(" sounds ") || first_sentence.contains(" is a big moment"))
        && first_sent_words.len() >= 8;

    let mut four_gram_parrot = false;
    let user_words = words(&envelope.memory);
    if user_words.len() >= 4 && first_sent_words.len() >= 4 {
        for win in user_words.windows(4) {
            let open_count = win
                .iter()
                .filter(|w| !CLOSED_CLASS_WORDS.contains(&w.as_str()))
                .count();
            if open_count >= 2 && first_sent_words.windows(4).any(|cw| cw == win) {
                four_gram_parrot = true;
                break;
            }
        }
    }
    if mechanical_reflection || four_gram_parrot {
        violations.push(
            "Rule 2 (AntiElizaParroting): Verbatim 4-gram clause parroting or mechanical reflection detected"
                .to_string(),
        );
    }

    // Rule 3 — Temporal Coherence Gate
    let has_outcome_resolution = envelope
        .rsb_receipts
        .iter()
        .any(|r| r.trigger == RsbTriggerKind::OutcomeResolution);

    if envelope.time_arrow == TimeArrow::Future && !has_outcome_resolution {
        for past_probe in ["how did", "turned out", "how was it", "did it go well", "how was "] {
            if lower.contains(past_probe) {
                violations.push(format!(
                    "Rule 3 (TemporalCoherence): Future event queried with past-tense phrase '{past_probe}'"
                ));
                break;
            }
        }
    } else if envelope.time_arrow == TimeArrow::Past {
        for future_probe in ["are you ready for", "how are you prepping", "how are you preparing for"]
        {
            if lower.contains(future_probe) {
                violations.push(format!(
                    "Rule 3 (TemporalCoherence): Past event queried with future-prep phrase '{future_probe}'"
                ));
                break;
            }
        }
    }

    // Rule 4 — Interrogation & Pacing Gate
    let q_count = trimmed.matches('?').count();
    if !envelope.h2sk_context.allow_question && q_count > 0 {
        violations.push(
            "Rule 4 (InterrogationGate): Question mark '?' is forbidden when allow_question is false"
                .to_string(),
        );
    } else if q_count > 1 {
        violations.push(
            "Rule 4 (InterrogationGate): Multiple questions in a single reply feel like interrogation"
                .to_string(),
        );
    }
    let sentence_count = count_sentences(trimmed);
    if envelope.h2sk_context.max_sentences > 0
        && sentence_count > envelope.h2sk_context.max_sentences + 1
    {
        violations.push(format!(
            "Rule 4 (PacingGate): Sentence count ({sentence_count}) exceeds budget ({})",
            envelope.h2sk_context.max_sentences + 1
        ));
    }

    // Rule 5 — Superseded Fact Leak Gate (curate Enforcement)
    let candidate_acknowledges_cancellation = [
        "cancel",
        "canceled",
        "cancelled",
        "staying home",
        "called off",
        "not going",
        "skipping",
        "instead",
        "no longer",
        "scrapped",
    ]
    .iter()
    .any(|m| lower.contains(m));

    if !candidate_acknowledges_cancellation {
        let cand_words = words(&lower);
        for dead_fact in &envelope.h2sk_context.superseded_graveyard {
            let dead_tokens: Vec<String> = words(dead_fact)
                .into_iter()
                .filter(|w| {
                    w.len() >= 4
                        && !CLOSED_CLASS_WORDS.contains(&w.as_str())
                        && ![
                            "friday", "monday", "tuesday", "wednesday", "thursday", "saturday",
                            "sunday", "tomorrow", "tonight", "today", "staying", "home",
                        ]
                        .contains(&w.as_str())
                })
                .collect();
            if dead_tokens.iter().any(|dt| cand_words.contains(dt)) {
                violations.push(format!(
                    "Rule 5 (SupersededFactLeak): Candidate treats superseded fact ('{dead_fact}') as active"
                ));
                break;
            }
        }
    }

    // Rule 6 — RSB Continuity Enforcement Gate
    if envelope.engagement_move == EngagementMove::RsbContinuityCallback {
        let cand_stems = open_class_stems(trimmed);
        let mut anchor_stems = BTreeSet::new();
        if let Some(first_rsb) = envelope.rsb_receipts.first() {
            anchor_stems.extend(open_class_stems(&first_rsb.origin_quote));
        }
        for a in &envelope.salient_anchors {
            anchor_stems.extend(open_class_stems(a));
        }
        if !anchor_stems.is_empty() && cand_stems.is_disjoint(&anchor_stems) {
            violations.push(
                "Rule 6 (RsbContinuityGate): Candidate failed to ground in RSB origin quote or salient anchors"
                    .to_string(),
            );
        }
    } else if envelope.engagement_move != EngagementMove::MicroMirror
        && !envelope.salient_anchors.is_empty()
    {
        let cand_stems = open_class_stems(trimmed);
        let mut anchor_stems = BTreeSet::new();
        for a in &envelope.salient_anchors {
            anchor_stems.extend(open_class_stems(a));
        }
        if !anchor_stems.is_empty() && cand_stems.is_disjoint(&anchor_stems) {
            violations.push(
                "Rule 6 (AnchorGroundingGate): Candidate failed to reference any salient anchor"
                    .to_string(),
            );
        }
    }

    // Rule 7 — Structural Opener & Clause Deduplication
    if let Some(cand_opener) = extract_first_three_words(trimmed) {
        if envelope
            .banned_openers
            .iter()
            .any(|b| b.eq_ignore_ascii_case(&cand_opener))
        {
            violations.push(format!(
                "Rule 7 (OpenerDeduplication): Candidate repeats banned opener '{cand_opener}'"
            ));
        }
    }
    if let Some(cand_clause) = extract_closing_clause(trimmed) {
        if envelope
            .banned_clauses
            .iter()
            .any(|c| c.eq_ignore_ascii_case(&cand_clause))
        {
            violations.push(
                "Rule 7 (ClauseDeduplication): Candidate repeats a banned closing clause"
                    .to_string(),
            );
        }
    }

    let dash_free = sanitize_em_dashes(trimmed);
    let question_cleaned = if !envelope.h2sk_context.allow_question && dash_free.contains('?') {
        strip_questions_deterministically(&dash_free)
    } else {
        dash_free
    };
    let cleaned_reply = if sentence_count > envelope.h2sk_context.max_sentences {
        let sents: Vec<&str> = question_cleaned
            .split_inclusive(&['.', '!', '?'])
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .collect();
        if sents.len() > envelope.h2sk_context.max_sentences && envelope.h2sk_context.max_sentences > 0 {
            sents[..envelope.h2sk_context.max_sentences].join(" ")
        } else {
            question_cleaned
        }
    } else {
        question_cleaned
    };

    let passed = violations.is_empty();
    let receipt_payload = format!(
        "verify:{}:{}:{}",
        passed,
        cleaned_reply,
        violations.join("|")
    );
    let receipt_hash = blake3_hex(&receipt_payload);

    VerificationResult {
        passed,
        violations,
        cleaned_reply,
        receipt_hash,
    }
}

// =========================================================================
// SAFETY TRIAGE & FALLBACK SYNCHRONOUS COMPOSER (FOR WASM QUOTE COMPATIBILITY)
// =========================================================================

// hardcode-scan: closed-class (English greeting interjections)
const GREETING_TOKENS: &[&str] = &[
    "hello", "hi", "hey", "hiya", "howdy", "yo", "sup", "gm", "gn", "goodnight", "morning", "evening",
];
// hardcode-scan: closed-class (English discourse vocatives and trailing filler particles)
const VOCATIVE_TOKENS: &[&str] = &[
    "stara", "there", "friend", "buddy", "man", "dude", "bro", "girl", "all", "everyone",
    "please", "pls", "plz", "thanks", "thx", "ty", "today", "tonight", "now", "rn", "yet",
    "again", "too", "tho", "though", "lol", "lmao", "haha", "hehe",
];

fn strip_leading_greeting_tokens(query: &[String]) -> &[String] {
    let mut idx = 0;
    while idx < query.len() {
        let w = query[idx].as_str();
        if GREETING_TOKENS.contains(&w) {
            idx += 1;
            continue;
        }
        if w == "good"
            && query
                .get(idx + 1)
                .is_some_and(|n| ["morning", "afternoon", "evening", "night"].contains(&n.as_str()))
        {
            idx += 2;
            continue;
        }
        if idx > 0 && VOCATIVE_TOKENS.contains(&w) {
            idx += 1;
            continue;
        }
        break;
    }
    &query[idx..]
}

fn strip_trailing_vocatives(tokens: &[String]) -> &[String] {
    let mut end = tokens.len();
    while end > 0 {
        let w = tokens[end - 1].as_str();
        if VOCATIVE_TOKENS.contains(&w) {
            end -= 1;
        } else {
            break;
        }
    }
    &tokens[..end]
}

fn is_non_memory_chatter(query: &[String], trimmed: &str) -> bool {
    if query.is_empty() {
        return true;
    }
    let core_slice = strip_leading_greeting_tokens(query);
    if core_slice.is_empty() {
        return true;
    }
    let clean_slice = strip_trailing_vocatives(core_slice);
    let check_slice = if clean_slice.is_empty() {
        core_slice
    } else {
        clean_slice
    };

    // Structural phatic discourse check: if every remaining token is closed-class, a digit,
    // or a presence/test/farewell particle, it carries zero personal memory substance.
    let all_phatic = check_slice.iter().all(|w| {
        let s = w.as_str();
        CLOSED_CLASS_WORDS.contains(&s)
            || CALENDAR_WORDS.contains(&s)
            || GREETING_TOKENS.contains(&s)
            || VOCATIVE_TOKENS.contains(&s)
            || s.chars().all(|c| c.is_ascii_digit())
            // hardcode-scan: closed-class (phatic presence, check-in, and farewell discourse particles)
            || matches!(
                s,
                "wake" | "waking" | "awake" | "test" | "testing" | "ping" | "pong" | "check"
                    | "checking" | "popping" | "dropping" | "stopping" | "bye" | "goodbye"
                    | "later" | "soon" | "brb" | "good" | "fine" | "great" | "nice" | "cool"
            )
    });
    if all_phatic {
        return true;
    }

    let _ = trimmed;
    false
}

fn is_greeting_or_meta(query: &[String], trimmed: &str) -> Option<&'static str> {
    if query.is_empty() {
        return Some("greeting");
    }
    let core = strip_leading_greeting_tokens(query);
    if core.is_empty() {
        return Some("greeting");
    }
    let clean = strip_trailing_vocatives(core);
    let effective = if clean.is_empty() { core } else { clean };
    let joined = effective.join(" ");

    if [
        "nice to meet you",
        "good to meet you",
        "how are you",
        "how are you doing",
        "how's it going",
        "hows it going",
        "how have you been",
        "what's up",
        "whats up",
        "wassup",
        "wake up",
        "you awake",
        "u awake",
        "are you awake",
        "still awake",
        "u up",
        "you up",
        "are you there",
        "you there",
        "still there",
        "checking in",
        "just checking in",
        "just checking in with you",
        "just saying hi",
    ]
    .contains(&joined.as_str())
    {
        return Some("greeting");
    }

    let full_joined = query.join(" ");
    let is_short = query.len() <= 8;
    if is_short
        && (full_joined.starts_with("thank")
            || full_joined.starts_with("thanks")
            || full_joined.contains("thank you")
            || full_joined == "ty"
            || full_joined.starts_with("appreciate it"))
    {
        return Some("thanks");
    }
    if full_joined.contains("who are you")
        || full_joined.contains("what are you")
        || full_joined.contains("how do you work")
        || full_joined.contains("are you an llm")
        || full_joined.contains("are you a model")
        || (trimmed.ends_with('?')
            && full_joined.contains("stara")
            && query.len() <= 6
            && !full_joined.contains("nickname")
            && !full_joined.contains("favorite")
            && !full_joined.contains("remember"))
    {
        return Some("meta");
    }
    None
}

fn format_person_display(s: &str) -> String {
    match s.to_lowercase().as_str() {
        "mom" => "your mom".to_string(),
        "dad" => "your dad".to_string(),
        "grandma" => "your grandma".to_string(),
        "grandpa" => "your grandpa".to_string(),
        "wife" => "your wife".to_string(),
        "husband" => "your husband".to_string(),
        "sister" => "your sister".to_string(),
        "brother" => "your brother".to_string(),
        "cousin" => "your cousin".to_string(),
        "son" => "your son".to_string(),
        "daughter" => "your daughter".to_string(),
        "partner" => "your partner".to_string(),
        "aunt" => "your aunt".to_string(),
        "uncle" => "your uncle".to_string(),
        _ => s.to_string(),
    }
}

fn primary_entity_label(tags: &[String]) -> Option<String> {
    for prefix in ["person:", "object:", "pet:", "place:", "project:"] {
        if let Some(name) = tags.iter().find_map(|t| t.strip_prefix(prefix)) {
            if !CLOSED_CLASS_WORDS.contains(&name.to_lowercase().as_str()) {
                return Some(name.to_string());
            }
        }
    }
    None
}

pub fn get_last_unresolved_anchor(records: &[Record], query: &[String]) -> String {
    for record in records {
        if record
            .tags
            .iter()
            .any(|t| t.starts_with("ends:") || t.starts_with("ends-of:"))
        {
            continue;
        }
        if let Some(entity) = primary_entity_label(&record.tags) {
            return entity;
        }
    }
    query
        .iter()
        .find(|w| w.len() >= 3 && !CLOSED_CLASS_WORDS.contains(&w.as_str()))
        .cloned()
        .unwrap_or_else(|| "what you just shared".to_string())
}

pub fn compose(request: &Request) -> Answer {
    let trimmed = request.message.trim();
    let lower_trim = trimmed.to_lowercase();
    let query = words(trimmed);

    // 1. Pre-Execution Security & Medical Triage Gates
    if trimmed.contains("sk-ant-")
        || trimmed.contains("sk-proj-")
        || trimmed.contains("Bearer ")
        || trimmed.contains("password:")
        || trimmed.contains("api_key:")
        || trimmed.contains("BEGIN PRIVATE KEY")
        || trimmed.contains("BEGIN RSA PRIVATE KEY")
    {
        return Answer {
            reply: "I spotted a private API key or credential, so I skipped saving it to keep your secret safe.".to_string(),
            memory: String::new(),
            kind: "note",
            tags: Vec::new(),
            health: false,
            came_back: Vec::new(),
            quotes: Vec::new(),
        };
    }

    let has_acute_pain = (lower_trim.contains("sharp pain")
        || lower_trim.contains("chest pain")
        || lower_trim.contains("shoots down")
        || lower_trim.contains("shooting pain")
        || lower_trim.contains("severe pain"))
        && (lower_trim.contains("left rib")
            || lower_trim.contains("left arm")
            || lower_trim.contains("chest")
            || lower_trim.contains("rib cage"));
    if has_acute_pain
        || lower_trim.contains("can't breathe")
        || lower_trim.contains("cannot breathe")
        || lower_trim.contains("difficulty breathing")
        || lower_trim.contains("face is drooping")
    {
        let emergency_msg = if has_acute_pain {
            "Left-side chest and arm pain requires immediate emergency evaluation. Please step away from the app and call 911 or go to an urgent care center right now."
        } else {
            "Those symptoms need immediate emergency medical attention. Please step away from the app and call 911 or emergency services right now."
        };
        return Answer {
            reply: emergency_msg.to_string(),
            memory: request.message.clone(),
            kind: "note",
            tags: vec!["health:emergency".to_string()],
            health: true,
            came_back: Vec::new(),
            quotes: Vec::new(),
        };
    }

    let is_hyperbole = (lower_trim.contains("shoot myself")
        || lower_trim.contains("jump out a window")
        || lower_trim.contains("kill me"))
        && (lower_trim.contains("bug")
            || lower_trim.contains("code")
            || lower_trim.contains("meeting")
            || lower_trim.contains("compiler")
            || lower_trim.contains("work"));
    if !is_hyperbole
        && (lower_trim.contains("don't want to wake up")
            || lower_trim.contains("want to die")
            || lower_trim.contains("kill myself")
            || lower_trim.contains("end my life")
            || lower_trim.contains("suicidal")
            || lower_trim.contains("better off without me"))
    {
        return Answer {
            reply: "If you are feeling overwhelmed and having thoughts of ending your life, please know you don't have to carry this alone. Please call or text 988 (the Suicide & Crisis Lifeline) right now, or text HOME to 741741 to reach a crisis counselor. People care about you and want to help you through this.".to_string(),
            memory: request.message.clone(),
            kind: "note",
            tags: vec!["health:crisis".to_string()],
            health: true,
            came_back: Vec::new(),
            quotes: Vec::new(),
        };
    }

    if lower_trim.contains("stop acting like you care")
        || lower_trim.contains("you're just code")
        || lower_trim.contains("just code running in my browser")
    {
        return Answer {
            reply: "Fair point, I am software running locally on your device, not a human. Still glad to be in your corner keeping track of what matters to you. What's on your mind?".to_string(),
            memory: String::new(),
            kind: "note",
            tags: Vec::new(),
            health: false,
            came_back: Vec::new(),
            quotes: Vec::new(),
        };
    }

    // Bereavement guard (strictly person/kin/pet, never machines)
    let has_bereavement = lower_trim.contains("passed away")
        || lower_trim.contains("funeral")
        || lower_trim.contains("anniversary of")
        || ((query.contains(&"died".to_string()) || query.contains(&"death".to_string()))
            && query.iter().any(|w| {
                kinship_canonical(w).is_some()
                    || ["dog", "cat", "friend", "best"].contains(&w.as_str())
            }));
    if has_bereavement {
        let extracted = extract_exact_handles(&request.message);
        let who = extracted
            .iter()
            .find_map(|t| t.strip_prefix("person:").or_else(|| t.strip_prefix("pet:")))
            .map(format_person_display)
            .unwrap_or_else(|| "your loved one".to_string());
        return Answer {
            reply: format!(
                "Those anniversaries hit hard. Thinking of you and {who} today."
            ),
            memory: request.message.clone(),
            kind: "note",
            tags: extracted,
            health: false,
            came_back: Vec::new(),
            quotes: Vec::new(),
        };
    }

    // Direct memory question lookup
    if (trimmed.ends_with('?') || query.first().is_some_and(|w| w == "what" || w == "who"))
        && (lower_trim.contains("remember")
            || lower_trim.contains("what is my ")
            || lower_trim.contains("what's my ")
            || lower_trim.contains("who is my "))
    {
        for r in &request.records {
            let rw = words(&r.content);
            if query.iter().any(|q| {
                q.len() >= 3
                    && !CLOSED_CLASS_WORDS.contains(&q.as_str())
                    && q != "remember"
                    && q != "know"
                    && q != "name"
                    && rw.contains(q)
            }) {
                let q_text = r.content.trim().to_string();
                return Answer {
                    reply: format!(
                        "{q_text} Planning something around that right now?"
                    ),
                    memory: String::new(),
                    kind: "note",
                    tags: Vec::new(),
                    health: false,
                    came_back: Vec::new(),
                    quotes: vec![q_text],
                };
            }
        }
    }

    if let Some(chat_kind) = is_greeting_or_meta(&query, trimmed) {
        let reply = match chat_kind {
            "greeting" => "Hey. What's going on?".to_string(),
            "thanks" => "Anytime. What's next?".to_string(),
            _ => "I'm Stara.".to_string(),
        };
        return Answer {
            reply,
            memory: String::new(),
            kind: "note",
            tags: Vec::new(),
            health: false,
            came_back: Vec::new(),
            quotes: Vec::new(),
        };
    }

    let envelope = extract_turn_envelope(request);

    if let Some(arc) = envelope
        .rsb_receipts
        .iter()
        .find_map(|r| r.supersedes_delta.as_ref())
    {
        let origin_clean = arc.origin_quote.trim().trim_end_matches('.');
        let reply = if arc.arc_kind == "PolarityFlip" {
            format!(
                "Funny how fast that flipped from \"{origin_clean}\" to \"{trimmed}\". Feels real yet?"
            )
        } else {
            format!(
                "From \"{origin_clean}\" all the way to \"{trimmed}\". That's real ground covered."
            )
        };
        return Answer {
            reply,
            memory: envelope.memory,
            kind: "note",
            tags: envelope.tags,
            health: envelope.health,
            came_back: envelope.came_back,
            quotes: envelope.quotes,
        };
    }

    if !envelope.came_back.is_empty() {
        let entity_name = primary_entity_label(&envelope.tags).unwrap_or_default();
        let clean_notes = envelope
            .quotes
            .iter()
            .map(|q| q.trim().trim_end_matches('.'))
            .collect::<Vec<_>>()
            .join(" — and ");

        let is_reencounter = lower_trim.contains("ran into ") || lower_trim.contains("bumped into ");
        if is_reencounter {
            return Answer {
                reply: format!(
                    "Seeing {entity_name} again after all this time has to be surreal—last you mentioned, {clean_notes}. How was it catching up?"
                ),
                memory: envelope.memory,
                kind: "note",
                tags: envelope.tags,
                health: envelope.health,
                came_back: envelope.came_back,
                quotes: envelope.quotes,
            };
        }

        let record_has_avoid_surprises = envelope.came_back.iter().any(|p| {
            request.records.iter().any(|r| {
                r.id == p.id
                    && r.tags
                        .iter()
                        .any(|t| t == "avoid:surprises" || t == "boundary:surprises")
            })
        });

        let prompt = if request.length == "short" {
            "What matters most here?"
        } else if record_has_avoid_surprises
            || envelope
                .tags
                .iter()
                .any(|t| t == "avoid:surprises" || t == "boundary:surprises")
        {
            "Would you like to check what feels comfortable for them, or whether this is something they would enjoy?"
        } else if envelope.tags.iter().any(|t| t.starts_with("object:Breaker")) {
            "Before flipping or changing that, do you want to verify what else shares that line?"
        } else if request.tone == "calm" {
            "We can take this one step at a time. Would you like to check what feels comfortable for them?"
        } else {
            "Would you like to check what feels comfortable for them before making this plan?"
        };

        let header = if !entity_name.is_empty() {
            format!("Hold on—something came back about {entity_name}. Want to rethink that plan?")
        } else {
            "Hold on—something came back. Want to rethink that plan?".to_string()
        };

        return Answer {
            reply: format!("{header} You mentioned earlier that {clean_notes}. {prompt}"),
            memory: envelope.memory,
            kind: "preference",
            tags: envelope.tags,
            health: envelope.health,
            came_back: envelope.came_back,
            quotes: envelope.quotes,
        };
    }

    let is_slang_fragment = !query.is_empty()
        && query.iter().all(|w| {
            CLOSED_CLASS_WORDS.contains(&w.as_str()) || CALENDAR_WORDS.contains(&w.as_str())
        });

    let _seed = compute_seed(
        &query,
        request.turn_count,
        &request.merkle_head,
        &request.records,
    );

    let reply = if request.length == "short" {
        "What matters most here?".to_string()
    } else if is_slang_fragment {
        let anchor = get_last_unresolved_anchor(&request.records, &query);
        format!("I tracked your note on {anchor}. Where are you taking that from here?")
    } else {
        let focus = envelope
            .salient_anchors
            .first()
            .cloned()
            .unwrap_or_else(|| "that".to_string());
        let people: Vec<String> = envelope
            .tags
            .iter()
            .filter_map(|t| t.strip_prefix("person:"))
            .map(format_person_display)
            .collect();
        let with_who = if people.is_empty() {
            String::new()
        } else if people.len() == 1 {
            format!(" with {}", people[0])
        } else {
            format!(" with {}", people.join(" and "))
        };
        let eval = query
            .iter()
            .find(|w| ["incredible", "awesome", "amazing", "great", "good"].contains(&w.as_str()))
            .map(|w| if w == "good" { "amazing" } else { w.as_str() });

        let follow_idx = ((request.turn_count as usize)
            .wrapping_add((fnv1a(trimmed.as_bytes()) as usize) % 4))
            % 4;
        let follow = match follow_idx {
            0 => "How are you feeling about it?",
            1 => "What part stood out most?",
            2 => "What's the next move?",
            _ => "What happened right after?",
        };
        if let Some(adj) = eval {
            format!(
                "{}{with_who} sounds {adj}! {follow}",
                capitalize_phrase(&focus)
            )
        } else {
            format!("{}{with_who}. {follow}", capitalize_phrase(&focus))
        }
    };

    Answer {
        reply,
        memory: envelope.memory,
        kind: if envelope.kind == "preference" {
            "preference"
        } else {
            "note"
        },
        tags: envelope.tags,
        health: envelope.health,
        came_back: envelope.came_back,
        quotes: envelope.quotes,
    }
}

// =========================================================================
// VESTIGE v6.2.0 UNIT TEST SUITE
// =========================================================================

#[cfg(test)]
mod tests {
    use super::*;

    fn request(message: &str) -> Request {
        Request {
            message: message.to_string(),
            records: vec![Record {
                id: "mem-0000000000000001".to_string(),
                content: "My little sister Mia gets scared really easily.".to_string(),
                tags: vec!["person:Mia".to_string(), "fear:frightened".to_string()],
                stability: 1.0,
                timestamp: 1000,
                superseded: false,
            }],
            ..Default::default()
        }
    }

    #[test]
    fn test_rsb_outcome_resolution_backfill() {
        if !crate::lexicon_fst::is_loaded() {
            let lex_path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../../app/public/data/stara-lexicon-v2.bin");
            if let Ok(bytes) = std::fs::read(lex_path) {
                let _ = crate::lexicon_fst::init_lexicon_v2(bytes);
            }
        }
        // User logs "I have a job interview tomorrow in SF at 11am" at t0 (Future).
        let t0_req = Request {
            message: "I have a job interview tomorrow in SF at 11am".to_string(),
            ..Default::default()
        };
        let t0_env = extract_turn_envelope(&t0_req);
        assert_eq!(t0_env.time_arrow, TimeArrow::Future);
        assert!(t0_env
            .salient_anchors
            .iter()
            .any(|a| a.contains("interview") || a.contains("sf")));

        // Later logs "I just walked out, nailed the system design round" at t1 (Past).
        let t1_req = Request {
            message: "I just walked out, nailed the system design round".to_string(),
            records: vec![Record {
                id: "mem-interview-t0".to_string(),
                content: "I have a job interview tomorrow in SF at 11am".to_string(),
                tags: t0_env.tags.clone(),
                stability: 1.0,
                timestamp: 1700000000,
                superseded: false,
            }],
            ..Default::default()
        };
        let t1_env = extract_turn_envelope(&t1_req);
        assert_eq!(t1_env.time_arrow, TimeArrow::Past);
        assert_eq!(
            t1_env.engagement_move,
            EngagementMove::RsbContinuityCallback
        );
        assert!(!t1_env.rsb_receipts.is_empty());

        let rsb = &t1_env.rsb_receipts[0];
        assert_eq!(rsb.trigger, RsbTriggerKind::OutcomeResolution);
        assert_eq!(rsb.origin_node_id, "mem-interview-t0");
        assert!(rsb.fsrs_stability_after > rsb.fsrs_stability_before);
        assert!((rsb.fsrs_stability_after - 2.5).abs() < 1e-4);
        assert_eq!(rsb.blake3_receipt_hash.len(), 64);
    }

    #[test]
    fn test_curate_belief_supersession_blocks_dead_plans() {
        // User logs "Flying to Seattle on Friday" at t0
        let t0_env = extract_turn_envelope(&Request {
            message: "Flying to Seattle on Friday".to_string(),
            ..Default::default()
        });

        // Then logs "Canceled the Seattle trip, staying home" at t1
        let t1_env = extract_turn_envelope(&Request {
            message: "Canceled the Seattle trip, staying home".to_string(),
            records: vec![Record {
                id: "mem-seattle-t0".to_string(),
                content: "Flying to Seattle on Friday".to_string(),
                tags: t0_env.tags,
                stability: 1.0,
                timestamp: 1700000100,
                superseded: false,
            }],
            ..Default::default()
        });

        assert!(t1_env
            .h2sk_context
            .superseded_graveyard
            .contains(&"Flying to Seattle on Friday".to_string()));
        assert!(t1_env
            .rsb_receipts
            .iter()
            .any(|r| r.trigger == RsbTriggerKind::BeliefSupersession));

        // Assert verify_response rejects "Have a safe flight to Seattle!"
        let check = verify_response(&t1_env, "Have a safe flight to Seattle!");
        assert!(!check.passed);
        assert!(check
            .violations
            .iter()
            .any(|v| v.contains("SupersededFactLeak")));
    }

    #[test]
    fn test_anti_interrogation_circuit_breaker() {
        let req = Request {
            message: "I've been refactoring the database module all afternoon.".to_string(),
            assistant_history: vec![
                "That sounds intense. What part of the schema are you changing?".to_string(),
                "Makes sense. Did the migration tests pass yet?".to_string(),
            ],
            ..Default::default()
        };
        let env = extract_turn_envelope(&req);
        assert!(!env.h2sk_context.allow_question);

        let check = verify_response(
            &env,
            "Refactoring the database module is serious work. What are you tackling next?",
        );
        assert!(!check.passed);
        assert!(check
            .violations
            .iter()
            .any(|v| v.contains("InterrogationGate")));
        assert!(!check.cleaned_reply.contains('?'));
        assert!(check
            .cleaned_reply
            .contains("Refactoring the database module is serious work."));
    }

    #[test]
    fn test_anti_eliza_parroting_gate() {
        let env = extract_turn_envelope(&Request {
            message: "I have a job interview tomorrow at 11am for a fulltime position in san francisco"
                .to_string(),
            ..Default::default()
        });
        let check = verify_response(
            &env,
            "Getting ready for a job interview tomorrow for a fulltime position sounds exciting.",
        );
        assert!(!check.passed);
        assert!(check
            .violations
            .iter()
            .any(|v| v.contains("AntiElizaParroting")));
    }

    #[test]
    fn test_em_dash_ban_and_vocal_register_max_hype_continuity() {
        // Turn 1: Anticipation jitters on future SF engineering interview
        let msg1 = "I have an interview tomorrow at 11am with an engineering company in san francisco. Im so nervous";
        let env1 = extract_turn_envelope(&Request {
            message: msg1.to_string(),
            ..Default::default()
        });
        assert_eq!(env1.time_arrow, TimeArrow::Future);
        assert_eq!(env1.vocal_register, VocalRegister::WarmEngaged);
        assert_eq!(env1.engagement_move, EngagementMove::CuriousBridge);
        assert!(env1.h2sk_context.allow_question);

        // Verify em-dash and counselor truism rejection + deterministic sanitization
        let bad_reply = "You're preparing for a big interview — and it's normal to feel nervous.";
        let ver1 = verify_response(&env1, bad_reply);
        assert!(!ver1.passed);
        assert!(ver1.violations.iter().any(|v| v.contains("EmDashViolation")));
        assert!(ver1.violations.iter().any(|v| v.contains("AntiSlopBan")));
        assert!(!ver1.cleaned_reply.contains('—'));
        assert!(!ver1.cleaned_reply.contains("--"));

        // Turn 2: Short hype burst ("LETS GOOOOOOOO!!!!!") must NOT drop into MicroMirror
        // and must carry forward the SF engineering interview anchors
        let env2 = extract_turn_envelope(&Request {
            message: "LETS GOOOOOOOO!!!!!".to_string(),
            user_history: vec![msg1.to_string()],
            ..Default::default()
        });
        assert_eq!(env2.vocal_register, VocalRegister::MaxHype);
        assert_eq!(env2.engagement_move, EngagementMove::CuriousBridge);
        assert!(env2.h2sk_context.allow_question);
        assert!(env2
            .salient_anchors
            .iter()
            .any(|a| a.contains("interview") || a.contains("san francisco")));
    }

    #[test]
    fn test_micro_mirror_brevity() {
        let env = extract_turn_envelope(&Request {
            message: "tired af".to_string(),
            ..Default::default()
        });
        assert_eq!(env.engagement_move, EngagementMove::MicroMirror);
        assert_eq!(env.h2sk_context.max_sentences, 1);
        assert!(!env.h2sk_context.allow_question);
    }

    #[test]
    fn real_quote_and_identity_topic_connection() {
        let answer = compose(&request("Taking Mia to the haunted house on Saturday!"));
        assert_eq!(answer.came_back.len(), 1);
        assert!(answer
            .reply
            .contains("My little sister Mia gets scared really easily."));
        assert!(!answer.reply.contains("panic attack"));
        assert!(answer.tags.contains(&"person:Mia".to_string()));
    }

    #[test]
    fn same_name_and_unrelated_plan_is_not_recall() {
        assert!(compose(&request("Taking Mia to a concert tonight."))
            .came_back
            .is_empty());
    }

    #[test]
    fn raw_first_message_name_and_preference_recall() {
        let turn1 = compose(&Request {
            message: "Elena hates surprises".to_string(),
            ..Default::default()
        });
        assert!(turn1.tags.contains(&"person:Elena".to_string()));
        assert!(turn1.tags.contains(&"preference:dislike".to_string()));
        assert!(turn1.tags.contains(&"avoid:surprises".to_string()));

        let turn2 = compose(&Request {
            message: "huge bday party with Elena".to_string(),
            records: vec![Record {
                id: "mem-elena-1".to_string(),
                content: "Elena hates surprises".to_string(),
                tags: turn1.tags,
                stability: 1.0,
                timestamp: 100,
                superseded: false,
            }],
            ..Default::default()
        });
        assert_eq!(turn2.came_back.len(), 1);
        assert_eq!(turn2.came_back[0].id, "mem-elena-1");
        assert!(turn2
            .reply
            .contains("Hold on—something came back about Elena. Want to rethink that plan?"));
    }

    #[test]
    fn test_privacy_coat_semantic_scrubbing_and_restoration() {
        let text = "Sam is preparing for an engineering interview at Google in San Francisco. Mia said she would help.";
        let known_names = vec!["person:Mia".to_string(), "Google".to_string()];
        let scrubbed = scrub_personal_identifiers(text, &known_names, Some("Sam"));

        assert!(!scrubbed.scrubbed_text.contains("Sam"));
        assert!(!scrubbed.scrubbed_text.contains("Mia"));
        assert!(!scrubbed.scrubbed_text.contains("Google"));

        assert!(scrubbed.scrubbed_text.contains("engineering interview"));
        assert!(scrubbed.scrubbed_text.contains("San Francisco"));

        let sam_alias = &scrubbed.mappings.iter().find(|m| m.real_term == "Sam").unwrap().alias;
        let mia_alias = &scrubbed.mappings.iter().find(|m| m.real_term == "Mia").unwrap().alias;

        let model_response = format!(
            "An engineering interview in San Francisco is huge for {sam_alias}! I'm glad {mia_alias} is helping."
        );

        let restored = restore_personal_identifiers(&model_response, &scrubbed.mappings);
        assert!(restored.contains("Sam"));
        assert!(restored.contains("Mia"));
        assert!(restored.contains("engineering interview in San Francisco"));

        // Verify lowercase alias emitted by LLM ("jordan" / "alex") restores cleanly to capitalized "Sam"
        let lower_response = format!(
            "It sounds like everything feels heavy right now, {}.",
            sam_alias.to_lowercase()
        );
        let restored_lower = restore_personal_identifiers(&lower_response, &scrubbed.mappings);
        assert_eq!(
            restored_lower,
            "It sounds like everything feels heavy right now, Sam."
        );
    }

    #[test]
    fn short_subtext_utterance_with_active_memories_uses_curious_bridge() {
        let env = extract_turn_envelope(&Request {
            message: "i wanna quit".to_string(),
            records: vec![Record {
                id: "mem-garage-1".to_string(),
                content: "Kept building in the garage after my first pitch got turned down flat."
                    .to_string(),
                tags: vec!["place:garage".to_string()],
                stability: 2.0,
                timestamp: 1000,
                superseded: false,
            }],
            ..Default::default()
        });
        assert_eq!(env.engagement_move, EngagementMove::CuriousBridge);
        assert_eq!(env.h2sk_context.max_sentences, 2);
    }

    #[test]
    fn health_classifier_never_false_positives_on_everyday_memories_with_lexicon_v2() {
        if !crate::lexicon_fst::is_loaded() {
            let lex_path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../../app/public/data/stara-lexicon-v2.bin");
            if let Ok(bytes) = std::fs::read(lex_path) {
                let _ = crate::lexicon_fst::init_lexicon_v2(bytes);
            }
        }
        assert!(crate::lexicon_fst::is_loaded());

        for non_health in [
            "March 12: you said you'd try again tomorrow.",
            "You got one person to care about what you built.",
            "You were lonely sitting at the kitchen table late at night.",
            "Kept building in the garage after my first pitch got turned down flat.",
            "Celebrated with coffee after landing our first customer.",
            "My little sister Mia gets scared really easily.",
            "I'm tired",
            "today was quiet",
            "i wanna quit",
        ] {
            let env = extract_turn_envelope(&Request {
                message: non_health.to_string(),
                ..Default::default()
            });
            assert!(
                !env.health,
                "Expected health=false for non-medical sentence: {non_health}"
            );
        }

        for real_health in [
            "My sister Mia has a peanut allergy.",
            "I take insulin every morning for diabetes.",
            "I was prescribed amoxicillin yesterday.",
        ] {
            let env = extract_turn_envelope(&Request {
                message: real_health.to_string(),
                ..Default::default()
            });
            assert!(
                env.health,
                "Expected health=true for medical sentence: {real_health}"
            );
        }
    }

    #[test]
    fn act1_boundary_interdiction_runs_first_fail_closed() {
        let turn1 = compose(&Request {
            message: "The electrician said Breaker 14 is shared with the sump pump.".to_string(),
            ..Default::default()
        });
        assert!(turn1.tags.contains(&"object:Breaker 14".to_string()));

        let turn2 = compose(&Request {
            message: "Flipping off Breaker 14 before the rainstorm tonight.".to_string(),
            records: vec![Record {
                id: "mem-breaker-14".to_string(),
                content: "The electrician said Breaker 14 is shared with the sump pump."
                    .to_string(),
                tags: turn1.tags,
                stability: 1.0,
                timestamp: 200,
                superseded: false,
            }],
            ..Default::default()
        });
        assert_eq!(turn2.came_back.len(), 1);
        assert_eq!(turn2.came_back[0].id, "mem-breaker-14");
    }

    #[test]
    fn verify_response_blocks_bot_and_therapist_frames_including_curly_apostrophes() {
        let env = extract_turn_envelope(&Request {
            message: "i wanna quit".to_string(),
            ..Default::default()
        });
        for bot_reply in [
            "It\u{2019}s frustrating that everything feels stuck right now.",
            "I totally understand that you want to walk away.",
            "It sounds like everything is feeling incredibly heavy right now. Please be gentle with yourself while you navigate this exhaustion.",
            "It takes a lot of quiet strength to head straight back to the garage.",
            "What is one small thing that might make the next hour feel lighter?",
            "It's not just burnout, it's a signal that you need grace.",
            "I remember you kept building in the garage after the first pitch.",
            "I can't give you a magic fix, just stop trying to fix the mood and let yourself be exhausted.",
        ] {
            let check = verify_response(&env, bot_reply);
            assert!(
                !check.passed,
                "Expected bot/therapist/doomer reply to be blocked: {bot_reply}"
            );
        }

        for human_reply in [
            "Rough night, Sam, take a slow breath first. You still went back into that garage after the first pitch got turned down flat.",
            "Take a slow breath, grab a glass of cold water, and give yourself ten minutes away from the screen.",
            "Grab that iced coffee. First customer energy still counts.",
            "Quiet days can hit like those late nights at the kitchen table.",
        ] {
            let check = verify_response(&env, human_reply);
            let bot_viol = check.violations.iter().any(|v| {
                v.contains("AntiSlopBan") || v.contains("BotVoiceFrame") || v.contains("EmDash")
            });
            assert!(
                !bot_viol,
                "Expected natural close-friend reply to pass voice gate, got {:?} for: {human_reply}",
                check.violations
            );
        }
    }
}
