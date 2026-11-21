//! The paid turn. What the user says becomes a memory with exact identity and attribute tags, why it
//! could matter later and the situations it is about. Those situations gather candidates from the
//! whole store by exact tag (lasting facts they touch, and what Stara filed for them after earlier
//! saves), a judge picks the one that changes what is safe, kind or wise to say, RSB raises exactly
//! that pick with a receipt, and the reply is written from it first. Every memory shown or used comes
//! from the user's own store through its owner.
use crate::owner::{Owner, OwnerError};
use crate::plan::{HeldSave, Save};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::VecDeque;
use std::io::{ErrorKind, Read, Write};
use std::net::{Shutdown, TcpStream, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

pub const MODEL: &str = "claude-haiku-5-5";
/// "Think Harder": paid with credits, never part of the base plan.
pub const DEEP_MODEL: &str = "claude-sonnet-5-5";
/// Server-side refusal fallback for Sonnet 5.5 (`fallbacks: "default"`).
const FALLBACK_BETA: &str = "server-side-fallback-2026-07-01";
const API_VERSION: &str = "2026-10-21";
const DEFAULT_URL: &str = "https://api.anthropic.com";
const MAX_TAG_BYTES: usize = 80;
/// How many exact tag lookups one message makes while the whole-store index is catching up.
const MAX_PROBES: usize = 160;
const MAX_TEXT: usize = 4000;
const MAX_HISTORY: usize = 20;
const MAX_CONTEXT: usize = 12;
/// How many memories about each person or place the message names it reads too, however old.
const NAMED_FOR_MATTERS: usize = 10;
/// How many never-connected memories a turn may bring in through a chain of shared identities.
const MAX_BRIDGES: usize = 2;
/// At most this many meaning tags per message, each way.
const MAX_MEANING: usize = 5;
/// The judge weighs at most this many memories: each costs it a few words of thought. Filings take
/// at most MAX_FILED_CANDIDATES, so dates, what a memory rules out and what Stara knows about the
/// people a message names always have room.
const MAX_CANDIDATES: usize = 16;
const MAX_FILED_CANDIDATES: usize = 4;
/// At most this many memories come back for one message: two concerns can meet one plan (a
/// pregnant guest who also has an allergy), and each is checked.
const MAX_PICKS: usize = 2;
/// A save stores what it is about, so a later fact can find the plans it touches.
pub const SITUATION_PREFIX: &str = "situation:";
/// A filing Stara writes after a save: where the memory could matter later, and why.
pub const FILING_TAG: &str = "companion-filing";
/// The filed memory's id, on its filing.
const FILED_OF: &str = "filed-memory:";
/// A question Stara asked about a word she did not know, and its close once answered or skipped.
const ASKED_TAG: &str = "companion-asked";
const ANSWERED_TAG: &str = "companion-answered";
/// The word an ask was about, and the name it may have meant ("did you mean Kaivon?").
const ASKED_WORD: &str = "asked-word:";
const MAYBE: &str = "maybe:";
/// A word of the person's own, and what it means to them.
const WORD_TAG: &str = "word:";
const MEANS_TAG: &str = "means:";
/// A situation a memory was filed for.
const APPLIES: &str = "applies:";
/// How many memories carrying each needed tag the turn reads, newest first, across the whole store.
const PER_NEED: u8 = 8;
/// Every Companion save carries one handle, `symbol:rsb-<hex>`, so a judged raise can reach exactly
/// that memory: Backfill joins only on exact shared identity tags, and nothing else carries it.
pub const HANDLE_PREFIX: &str = "symbol:rsb-";
/// The link Stara writes when she raises a memory. It is the raise's trigger and holds the reason,
/// so the receipt points at why. It is never a memory the person said.
pub const LINK_TAG: &str = "companion-link";

/// How many of the person's own situations the memory and filing steps see, the most used first.
const MAX_FILED_SHOWN: usize = 80;
/// Stara's own index tags, never shown: every fact about someone (`facts-of:Mia`, or `facts-of:me`
/// for the person themselves), the days a memory falls on (`day:2026-11-03`), the date it comes
/// round every year (`yearly:11-03`), and each thing a filing rules out (`avoid:shellfish`).
const FACTS_OF: &str = "facts-of:";
const DAY: &str = "day:";
const YEARLY: &str = "yearly:";
const AVOID: &str = "avoid:";
/// A fact that ended, in the same hyphen form as `avoid:` (`ends:peanut`).
const ENDS: &str = "ends:";
/// Whose ended fact it is (`ends-of:Maya`, or `ends-of:me`).
const ENDS_OF: &str = "ends-of:";
/// The person themselves, in `facts-of:`.
const ME: &str = "me";
/// Every index tag, kept out of names, topics and chips.
const INDEX: [&str; 6] = [FACTS_OF, DAY, YEARLY, AVOID, ENDS, ENDS_OF];

/// A calendar day as Stara stores it, YYYY-MM-DD, or None.
fn day_of_text(raw: &str) -> Option<String> {
    let d = raw.trim();
    let parts: Vec<&str> = d.split('-').collect();
    let num = |s: &str, len: usize| {
        (s.len() == len && s.bytes().all(|b| b.is_ascii_digit()))
            .then(|| s.parse::<u32>().ok())
            .flatten()
    };
    match parts.as_slice() {
        [y, m, dd]
            if num(y, 4).is_some()
                && num(m, 2).is_some_and(|m| (1..=12).contains(&m))
                && num(dd, 2).is_some_and(|d| (1..=31).contains(&d)) =>
        {
            Some(d.to_string())
        }
        _ => None,
    }
}

/// A day that comes round every year, MM-DD, or None.
fn yearly_of_text(raw: &str) -> Option<String> {
    let d = raw.trim();
    let (m, dd) = d.split_once('-')?;
    let num = |s: &str| {
        (s.len() == 2 && s.bytes().all(|b| b.is_ascii_digit()))
            .then(|| s.parse::<u32>().ok())
            .flatten()
    };
    (num(m).is_some_and(|m| (1..=12).contains(&m))
        && num(dd).is_some_and(|d| (1..=31).contains(&d)))
    .then(|| d.to_string())
}

/// A thing in the form `avoid:` tags hold it: its words in lower case, each plural read as its
/// singular, joined by hyphens ("Hot Tubs" -> hot-tub). Both sides of the join use it.
fn thing_words(raw: &str) -> Vec<String> {
    raw.split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(|w| {
            let w = w.to_lowercase();
            let n = w.chars().count();
            if n > 4 && w.ends_with("ies") {
                format!("{}y", &w[..w.len() - 3])
            } else if n > 4 && w.ends_with("oes") {
                w[..w.len() - 2].to_string()
            } else if n > 3 && w.ends_with('s') && !w.ends_with("ss") && !w.ends_with("us") {
                w[..w.len() - 1].to_string()
            } else {
                w
            }
        })
        .collect()
}

/// The `avoid:` key of a whole thing a filing rules out.
fn thing_key(raw: &str) -> Option<String> {
    let key = thing_words(raw).join("-");
    (key.chars().count() >= 3 && key.len() <= 48).then_some(key)
}

/// Every `avoid:` key a phrase in a message could meet: each run of one to three of its words.
fn thing_keys(raw: &str) -> Vec<String> {
    let words = thing_words(raw);
    let mut keys = Vec::new();
    for len in 1..=3 {
        for run in words.windows(len) {
            let key = run.join("-");
            if key.chars().count() >= 3 && !keys.contains(&key) {
                keys.push(key);
            }
        }
    }
    keys
}
/// Where a filing record writes what its memory rules out, so the reply's check reads it back.
const RULES_OUT: &str = "Rules out: ";

/// What Stara wrote down that a memory rules out when she filed it, by the memory's id.
fn filed_rules(owner: &Owner, id: &str) -> Vec<String> {
    owner
        .newest(&format!("{FILED_OF}{id}"), 1)
        .map(|v| memories_of(&v))
        .unwrap_or_default()
        .first()
        .and_then(|f| f["content"].as_str())
        .map(rules_out_of)
        .unwrap_or_default()
}

/// What a filing record says its memory rules out.
fn rules_out_of(filing: &str) -> Vec<String> {
    filing
        .rsplit_once(RULES_OUT)
        .map(|(_, list)| {
            list.split(',')
                .map(|r| r.trim().trim_end_matches('.').to_string())
                .filter(|r| !r.is_empty())
                .collect()
        })
        .unwrap_or_default()
}

/// A situation in the exact form Stara stores it: the model's own plain words, lower case, joined
/// by hyphens ("sleepover", "trip-abroad", "cooking-for-guests"). Only the form is fixed, never the
/// words, so the same situation written twice is the same tag and a new one can always be named.
fn open_situation(raw: &str) -> Option<String> {
    let mut out = String::new();
    for c in raw.trim().chars().flat_map(char::to_lowercase) {
        if c.is_alphanumeric() {
            out.push(c);
        } else if !out.is_empty() && !out.ends_with('-') {
            out.push('-');
        }
    }
    let out = out.trim_matches('-').to_string();
    let fits = out.chars().count() >= 3 && out.len() <= 48 && out.split('-').count() <= 6;
    fits.then_some(out)
}

/// Whether `tag` is a situation already in that exact form.
fn situation(tag: &str) -> bool {
    open_situation(tag).as_deref() == Some(tag)
}

/// Whether `tag` states a lasting fact about someone: an allergy, their health, a condition, a
/// medicine, a diet or a preference.
pub fn fact(tag: &str) -> bool {
    ATTRIBUTE.iter().any(|p| tag.starts_with(p))
}

/// The lasting facts a memory carries.
fn meanings(memory: &Value) -> Vec<String> {
    memory["tags"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .filter(|t| fact(t))
        .map(str::to_string)
        .collect()
}

/// The situations the person's memories are already filed under, the most used first: the
/// vocabulary Stara grows from their own life, which the memory and filing steps reuse so the same
/// situation always meets the same tag.
fn filed_situations(owner: &Owner) -> Vec<String> {
    let mut counts: std::collections::HashMap<String, u64> = std::collections::HashMap::new();
    {
        let indexes = TAG_INDEXES.get_or_init(Default::default);
        let map = indexes.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(index) = map.get(&owner.port) {
            for (tag, n) in &index.counts {
                if let Some(s) = tag.strip_prefix(APPLIES).filter(|s| situation(s)) {
                    *counts.entry(s.to_string()).or_default() += n;
                }
            }
        }
    }
    if let Some(top) = owner.tag_counts().ok().and_then(|v| v.as_object().cloned()) {
        for (tag, n) in top {
            if let Some(s) = tag.strip_prefix(APPLIES).filter(|s| situation(s)) {
                let n = n.as_u64().unwrap_or(1);
                let seen = counts.entry(s.to_string()).or_default();
                *seen = (*seen).max(n);
            }
        }
    }
    let mut list: Vec<(String, u64)> = counts.into_iter().collect();
    list.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    list.into_iter()
        .take(MAX_FILED_SHOWN)
        .map(|(s, _)| s)
        .collect()
}

/// The person's filed situations written out for a prompt.
fn filed_list(filed: &[String]) -> String {
    if filed.is_empty() {
        "none yet".to_string()
    } else {
        filed.join(", ")
    }
}

/// The model's situations in Stara's exact form, each once, at most `max`.
fn situations_of<'a>(raw: impl IntoIterator<Item = &'a String>, max: usize) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for s in raw.into_iter().filter_map(|s| open_situation(s)) {
        if !out.contains(&s) && out.len() < max {
            out.push(s);
        }
    }
    out
}

/// Whether the person's own message says `quote`: the same words in the same order, whatever the
/// case, spacing or punctuation, a typo the model mended when it quoted still counts, and so does
/// a rewording that keeps every word that carries meaning. A fact about someone is kept only with
/// the words that state it.
fn says(message: &str, quote: &str) -> bool {
    let words = |t: &str| -> Vec<String> {
        t.split(|c: char| !c.is_alphanumeric() && c != '\'')
            .filter(|w| !w.is_empty())
            .map(|w| w.to_lowercase())
            .collect()
    };
    let (said, quote) = (words(message), words(quote));
    let same = |a: &String, b: &String| {
        let (a, b) = (a.replace('\'', ""), b.replace('\'', ""));
        let (m, n) = (a.chars().count(), b.chars().count());
        // Short words must match outright: "can" is never "can't".
        a == b || (m.min(n) >= 5 && edits(&a, &b, typo_budget(m, n)).is_some())
    };
    if quote.is_empty() {
        return false;
    }
    if said
        .windows(quote.len())
        .any(|w| w.iter().zip(&quote).all(|(a, b)| same(a, b)))
    {
        return true;
    }
    // Reworded: every word of four letters or more in the quote is in the message, and there are
    // at least two of them. A fact the message never states always has a word it doesn't say.
    let content: Vec<&String> = quote.iter().filter(|w| w.chars().count() >= 4).collect();
    content.len() >= 2 && content.iter().all(|q| said.iter().any(|w| same(w, q)))
}

/// A memory's own RSB handle, when it was saved with one.
fn handle_of(memory: &Value) -> Option<String> {
    memory["tags"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .find(|t| t.starts_with(HANDLE_PREFIX))
        .map(str::to_string)
}

/// A new, unique handle for a save, from the clock and the memory text.
fn new_handle(memory: &str) -> String {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    memory.hash(&mut hasher);
    crate::plan::now_ms().hash(&mut hasher);
    std::process::id().hash(&mut hasher);
    format!("{HANDLE_PREFIX}{:016x}", hasher.finish())
}

/// What a Talk save is stored with: its tags, the situations it was about, its own RSB handle and the
/// companion tag. A save that waited for Pro is stored the same way when it comes home.
pub(crate) fn save_tags(
    memory: &str,
    tags: &[String],
    situations: &[String],
    index: &[String],
) -> Vec<String> {
    let mut stored = tags.to_vec();
    stored.extend(situations.iter().map(|s| format!("{SITUATION_PREFIX}{s}")));
    stored.extend(index.iter().cloned());
    stored.push(new_handle(memory));
    stored.push(COMPANION_TAG.into());
    stored
}

/// Tags the turn keeps for itself: the handle and the index, never shown or offered as a name.
fn internal(tag: &str) -> bool {
    tag.starts_with(HANDLE_PREFIX) || INDEX.iter().any(|p| tag.starts_with(p))
}

/// A memory whose concern every alternative Stara offers is checked against before the reply is
/// shown: a lasting fact about someone (an allergy, their health, a condition, a medicine or a
/// diet), or one Stara filed with something it rules out.
fn memory_stamp(memory: &Value) -> &str {
    memory
        .get("createdAt")
        .and_then(Value::as_str)
        .or_else(|| memory.get("timestamp").and_then(Value::as_str))
        .unwrap_or("")
}

fn tag_strs(memory: &Value) -> Vec<&str> {
    memory["tags"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect()
}

fn fact_thing_keys(memory: &Value) -> Vec<String> {
    tag_strs(memory)
        .into_iter()
        .filter_map(|tag| {
            let rest = HEALTH
                .iter()
                .chain(["diet:", "preference:"].iter())
                .find_map(|prefix| tag.strip_prefix(prefix))?;
            let rest = rest.split('=').next().unwrap_or(rest);
            let key = thing_words(rest).join("-");
            (!key.is_empty()).then_some(key)
        })
        .collect()
}

/// A lasting fact a later `ends:` memory retired. An ending with no later stamp does not retire it.
fn fact_ended(fact: &Value, endings: &[Value]) -> bool {
    let keys = fact_thing_keys(fact);
    if keys.is_empty() {
        return false;
    }
    // Imports may arrive in any order. Their original validFrom determines
    // whether an ending happened later; ingestion time must not rewrite life.
    let original = |memory: &Value| {
        memory
            .get("validFrom")
            .and_then(Value::as_str)
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| memory_stamp(memory))
            .to_string()
    };
    let at = original(fact);
    endings.iter().any(|end| {
        original(end) > at
            && tag_strs(end).iter().any(|tag| {
                tag.strip_prefix(ENDS).is_some_and(|key| {
                    keys.iter().any(|fact_key| {
                        fact_key == key
                            || fact_key.starts_with(&format!("{key}-"))
                            || key.starts_with(&format!("{fact_key}-"))
                    })
                })
            })
    })
}

/// Someone getting in touch. Used so a promise filed under `hearing-from` can meet "Jake just texted".
fn reached_out(message: &str) -> bool {
    let padded = format!(" {} ", tokens(message).join(" "));
    [
        " texted ",
        " texting ",
        " called ",
        " emailed ",
        " messaged ",
        " reached ",
    ]
    .iter()
    .any(|word| padded.contains(word))
}

/// A pet may have eaten or been hurt by something already in the house. The hazard and the
/// moment share no words, so food memories are offered even when the filing used another name.
fn pet_exposure(message: &str) -> bool {
    let padded = format!(" {} ", tokens(message).join(" "));
    let pet = [" dog ", " cat ", " puppy ", " kitten ", " pet ", " pets "]
        .iter()
        .any(|word| padded.contains(word));
    let event = [
        " pantry ",
        " threw ",
        " throwing ",
        " vomit ",
        " ate ",
        " eaten ",
        " swallowed ",
        " chewed ",
        " sick ",
        " stumbling ",
        " shaking ",
        " panting ",
    ]
    .iter()
    .any(|word| padded.contains(word));
    pet && event
}

fn guarded(memory: &Value) -> bool {
    memory["tags"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .any(|t| fact(t) && !t.starts_with("preference:"))
}

/// What `help` names that the concern rules out: each `rules_out` item it contains as whole words (a
/// plural reads as its singular), leaving out what the person's own message or the memory itself
/// names, since a warning may have to say those.
fn ruled_out_in(help: &str, rules_out: &[String], allowed: &str) -> Vec<String> {
    let words = |text: &str| -> Vec<String> {
        text.split(|c: char| !c.is_alphanumeric())
            .filter(|w| !w.is_empty())
            .map(|w| {
                let w = w.to_lowercase();
                if w.chars().count() > 3 && w.ends_with('s') && !w.ends_with("ss") {
                    w[..w.len() - 1].to_string()
                } else {
                    w
                }
            })
            .collect()
    };
    let has = |hay: &[String], item: &[String]| hay.windows(item.len()).any(|w| w == item);
    let (said, allowed) = (words(help), words(allowed));
    let mut found: Vec<String> = rules_out
        .iter()
        .filter(|item| {
            let item = words(item);
            !item.is_empty() && has(&said, &item) && !has(&allowed, &item)
        })
        .cloned()
        .collect();
    found.dedup();
    found
}

fn identities(memory: &Value) -> Vec<String> {
    memory["tags"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .filter(|t| IDENTITY.iter().any(|p| t.starts_with(p)) && !internal(t))
        .map(str::to_string)
        .collect()
}

/// GhostLink's bridge lens over exact identities: memories two steps from the new save (it shares a
/// person, place or food with a memory that shares another one with them) that share none with the
/// save itself, so they were never connected to it. Walks only typed identity tags, never the
/// companion tag every memory carries, which would join everything to everything. Each bridge keeps
/// its proof: the shared identity, the memory in between, and the identity it passes on.
fn bridges_from(owner: &Owner, id: &str, tags: &[String], persona: &Persona) -> Vec<Bridge> {
    let start: Vec<String> = tags
        .iter()
        .filter(|t| IDENTITY.iter().any(|p| t.starts_with(p)) && !internal(t))
        .cloned()
        .collect();
    let read = |tag: &str, limit: u8| {
        owner
            .newest(tag, limit)
            .map(|v| memories_of(&v))
            .unwrap_or_default()
            .into_iter()
            .filter(|m| !machine(m))
            .filter(|m| {
                !m["content"]
                    .as_str()
                    .is_some_and(|c| names_any(c, &persona.avoid))
            })
            .collect::<Vec<_>>()
    };
    let mut direct: Vec<(String, Value)> = Vec::new();
    for tag in &start {
        for m in read(tag, 12) {
            if m["id"] != id && !direct.iter().any(|(_, d)| d["id"] == m["id"]) {
                direct.push((tag.clone(), m));
            }
        }
    }
    let mut found: Vec<Bridge> = Vec::new();
    for (shared, middle) in &direct {
        for onward in identities(middle)
            .into_iter()
            .filter(|t| !start.contains(t))
        {
            for far in read(&onward, 8) {
                let Some(far_id) = far["id"].as_str() else {
                    continue;
                };
                let connected = far_id == id
                    || direct.iter().any(|(_, d)| d["id"] == far_id)
                    || identities(&far).iter().any(|t| start.contains(t));
                if connected || found.iter().any(|b| b.memory_id == far_id) {
                    continue;
                }
                found.push(Bridge {
                    memory_id: far_id.into(),
                    content: far["content"].as_str().unwrap_or_default().into(),
                    path: vec![
                        shared.clone(),
                        middle["content"].as_str().unwrap_or_default().into(),
                        onward.clone(),
                    ],
                    memory: far.clone(),
                });
                if found.len() == MAX_BRIDGES {
                    return found;
                }
            }
        }
    }
    found
}

/// Tags Backfill joins old and new memories on (vestige-mcp tools/backfill.rs).
pub const IDENTITY: [&str; 6] = ["person:", "place:", "food:", "file:", "service:", "symbol:"];
/// The fact tags that are health details: kept only when the person said yes to that (Persona.health).
pub const HEALTH: [&str; 4] = ["allergy:", "health:", "condition:", "medication:"];

/// Tags that make Backfill fire on save (vestige-core retroactive_backfill.rs).
pub const ATTRIBUTE: [&str; 6] = [
    "allergy:",
    "health:",
    "condition:",
    "medication:",
    "diet:",
    "preference:",
];
/// Every companion memory carries this exact tag, so the companion can find its own.
pub const COMPANION_TAG: &str = "companion";

/// A call that never got an answer: too slow, or nothing listening.
fn unanswered(e: ureq::Error) -> OwnerError {
    match e {
        ureq::Error::Timeout(_) => error(
            "ai_slow",
            "The AI took too long to answer. Try again: the first reply after it starts can be slow.",
        ),
        e => error("ai_offline", format!("Could not reach the AI: {e}")),
    }
}

/// A whole HTTP/1.1 response read to its end: the status, and the JSON body, which may come in
/// chunks. One that was cut off is never read as an answer.
fn http_json(raw: &[u8]) -> Result<(u16, Value), OwnerError> {
    let cut = || {
        error(
            "ai_bad_response",
            "The AI stopped before it finished answering.",
        )
    };
    let split = raw
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .ok_or_else(cut)?;
    let head = String::from_utf8_lossy(&raw[..split]).to_ascii_lowercase();
    let status: u16 = head
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .ok_or_else(cut)?;
    let mut body = raw[split + 4..].to_vec();
    if head
        .lines()
        .any(|l| l.starts_with("transfer-encoding:") && l.contains("chunked"))
    {
        body = dechunk(&body).ok_or_else(cut)?;
    } else if let Some(length) = head
        .lines()
        .find_map(|l| l.strip_prefix("content-length:"))
        .and_then(|v| v.trim().parse::<usize>().ok())
    {
        if body.len() < length {
            return Err(cut());
        }
        body.truncate(length);
    }
    let value = serde_json::from_slice(&body)
        .map_err(|e| error("ai_bad_response", format!("The AI answered {status}: {e}")))?;
    Ok((status, value))
}

/// The bytes of a chunked body, or None when it ends before its last, empty chunk.
fn dechunk(mut rest: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    loop {
        let line = rest.windows(2).position(|w| w == b"\r\n")?;
        let size = std::str::from_utf8(&rest[..line]).ok()?.split(';').next()?;
        let size = usize::from_str_radix(size.trim(), 16).ok()?;
        rest = &rest[line + 2..];
        if size == 0 {
            return Some(out);
        }
        if rest.len() < size + 2 {
            return None;
        }
        out.extend_from_slice(&rest[..size]);
        rest = &rest[size + 2..];
    }
}

fn error(code: &'static str, message: impl Into<String>) -> OwnerError {
    OwnerError {
        code,
        message: message.into(),
    }
}

/// Keeps a tag only if it is one Backfill can use, exactly as the engine parses it.
pub fn valid_tag(tag: &str) -> bool {
    let Some(prefix) = IDENTITY
        .iter()
        .chain(&ATTRIBUTE)
        .find(|p| tag.starts_with(**p))
    else {
        return false;
    };
    let value = &tag[prefix.len()..];
    let clean = !value.is_empty()
        && value == value.trim()
        && tag.len() <= MAX_TAG_BYTES
        && !value.chars().any(char::is_control);
    if *prefix == "preference:" {
        return clean
            && value.split_once('=').is_some_and(|(k, v)| {
                !k.is_empty() && !v.is_empty() && k == k.trim() && v == v.trim()
            });
    }
    clean
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct Line {
    pub role: String,
    pub text: String,
}

#[derive(Debug, Deserialize, PartialEq)]
struct Extracted {
    /// Whether the message says its writer, or someone they know, may be at risk (CRISIS_RULE).
    #[serde(default)]
    crisis: String,
    /// The memory step's one short sentence on who or what could be at risk; it guides the tags.
    #[serde(default)]
    #[allow(dead_code)]
    notice: String,
    remember: bool,
    memory: String,
    kind: String,
    tags: Vec<String>,
    /// For each fact tag (allergy:, health:, condition:, medication:, diet:, preference:), the
    /// person's own words that state it. A fact tag without words the message really says is
    /// dropped, so Stara never stores a fact nobody told her.
    #[serde(default)]
    evidence: Vec<Evidence>,
    /// What the message itself is about, in plain words, reusing the person's filed situations.
    #[serde(default)]
    situations: Vec<String>,
    /// What that plan, event or thing would involve or need beyond what it says, the same way.
    #[serde(default)]
    involves: Vec<String>,
    /// The calendar days the message's plan, event or deadline falls on, YYYY-MM-DD.
    #[serde(default)]
    days: Vec<String>,
    /// Dates that come round every year for someone (a birthday, a death, an anniversary), MM-DD.
    #[serde(default)]
    yearly: Vec<String>,
    /// Things a fact that ended (an allergy outgrown, a move, a recovery), in `avoid:` hyphen form.
    #[serde(default)]
    ends: Vec<String>,
}

/// A fact tag and the words in the message that state it.
#[derive(Debug, Deserialize, PartialEq)]
struct Evidence {
    tag: String,
    quote: String,
    /// Whose fact it is: a name as its person: tag writes it, or "me" for the person themselves.
    #[serde(default)]
    who: String,
}

#[derive(Debug, Serialize, PartialEq, Clone)]
pub struct Saved {
    pub id: String,
    pub memory: String,
    pub tags: Vec<String>,
}

#[derive(Debug, Serialize, PartialEq)]
pub struct CameBack {
    pub memory_id: String,
    pub content: String,
    pub shared_entity: String,
    pub reason: String,
    /// The judge's one sentence: how this memory and the message connect.
    pub why: String,
    /// The exact tags that join them: a needed tag the memory carries, a named person, or a
    /// GhostLink chain. Empty when only the judge saw it.
    pub path: Vec<String>,
    pub old_score: Option<f64>,
    pub new_score: Option<f64>,
    pub receipt_id: Option<String>,
}

/// A memory never connected to the new one that a chain of exact shared identities joins to it
/// (GhostLink's bridge lens over person:, place:, food: and the other identity tags, never over
/// the companion tag every memory carries). `path` is the proof, step by step.
#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct Bridge {
    pub memory_id: String,
    pub content: String,
    pub path: Vec<String>,
    #[serde(skip)]
    memory: Value,
}

#[derive(Debug, Serialize)]
pub struct Turn {
    pub model: String,
    pub reply: String,
    pub saved: Option<Saved>,
    pub save_error: Option<String>,
    pub came_back: Vec<CameBack>,
    /// Never connected before, joined by a chain of shared names, places or foods.
    pub bridges: Vec<Bridge>,
    /// The filed situations this message meets: `applies:` tags memories were filed under that its
    /// situations name exactly.
    pub needs: Vec<String>,
    /// What the message is about and what it involves, in Stara's exact situation form.
    pub situations: Vec<String>,
    pub used: Vec<String>,
    /// A save waiting for Pro: it could bring an older memory back, and Free's moments are used.
    pub held: Option<HeldSave>,
    /// Why nothing was saved when the person didn't choose off the record ("free_limit_memories").
    pub save_skipped: Option<&'static str>,
    /// What Stara asked instead of guessing: a word she could not place, or a name she checked.
    pub asked: Option<Ask>,
    /// A word of the person's own Stara just learned, as "gg means good game".
    pub learned: Option<String>,
    /// The risk the message showed (CRISIS_KINDS), when Stara put support first: nothing was saved
    /// or brought back, and the app shows where to reach a person now.
    pub crisis: Option<String>,
}

/// The model service that answers. Talk is the same turn on every one of them.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Provider {
    /// Claude through the Messages API, or a relay with the same shape.
    Anthropic,
    /// A free model running on this Mac through Ollama: no key, nothing leaves the machine.
    Ollama,
    /// Any OpenAI-compatible endpoint: OpenRouter, LM Studio, Groq, OpenAI.
    OpenAi,
}

/// Where Ollama listens by default, and the free model Talk is tested on.
pub const OLLAMA_URL: &str = "http://127.0.0.1:11434";
pub const OLLAMA_MODEL: &str = "qwen3.5:9b";

#[derive(Clone)]
pub struct Ai {
    provider: Provider,
    url: String,
    key: Option<String>,
    model: Option<String>,
}

impl Ai {
    /// Claude through the Messages API (`url` may be a relay with the same shape).
    pub fn new(url: impl Into<String>, key: Option<String>) -> Self {
        Self::with(Provider::Anthropic, url, key, None)
    }

    /// A free model on this Mac through Ollama.
    pub fn ollama(url: impl Into<String>, model: impl Into<String>) -> Self {
        Self::with(Provider::Ollama, url, None, Some(model.into()))
    }

    /// Any OpenAI-compatible endpoint. Services document their base with or without `/v1`;
    /// both work.
    pub fn openai(url: impl Into<String>, key: Option<String>, model: impl Into<String>) -> Self {
        let url = url.into();
        let base = url.trim_end_matches('/');
        let base = base.strip_suffix("/v1").unwrap_or(base);
        // OpenRouter's API lives under /api; the bare site address is what people often type.
        let base = if base == "https://openrouter.ai" {
            "https://openrouter.ai/api".to_string()
        } else {
            base.to_string()
        };
        Self::with(Provider::OpenAi, base, key, Some(model.into()))
    }

    fn with(
        provider: Provider,
        url: impl Into<String>,
        key: Option<String>,
        model: Option<String>,
    ) -> Self {
        Self {
            provider,
            url: url.into().trim_end_matches('/').to_string(),
            key: key.filter(|k| !k.is_empty()),
            model: model
                .map(|m| m.trim().to_string())
                .filter(|m| !m.is_empty()),
        }
    }

    /// `VESTIGE_AI_PROVIDER` picks ollama or openai; anything else is Claude.
    /// Claude at Anthropic's own address with no key yet: where a release build starts before the
    /// person's saved choice is applied.
    pub fn standard() -> Self {
        Self::new(DEFAULT_URL, None)
    }

    pub fn from_env() -> Self {
        let var = |name| std::env::var(name).ok().filter(|v: &String| !v.is_empty());
        match var("VESTIGE_AI_PROVIDER").as_deref() {
            Some("ollama") => Self::ollama(
                var("VESTIGE_AI_URL").unwrap_or_else(|| OLLAMA_URL.into()),
                var("VESTIGE_AI_MODEL").unwrap_or_else(|| OLLAMA_MODEL.into()),
            ),
            Some("openai") => Self::openai(
                var("VESTIGE_AI_URL").unwrap_or_else(|| "https://api.openai.com".into()),
                var("VESTIGE_AI_KEY"),
                var("VESTIGE_AI_MODEL").unwrap_or_default(),
            ),
            _ => Self::new(
                var("VESTIGE_AI_URL").unwrap_or_else(|| DEFAULT_URL.into()),
                var("ANTHROPIC_API_KEY"),
            ),
        }
    }

    pub fn provider(&self) -> Provider {
        self.provider
    }

    pub fn url(&self) -> &str {
        &self.url
    }

    pub fn has_key(&self) -> bool {
        self.key.is_some()
    }

    /// The model that answers: Haiku (Sonnet for Think Harder) on Claude, the chosen one elsewhere.
    pub fn model(&self, deep: bool) -> String {
        match self.provider {
            Provider::Anthropic => if deep { DEEP_MODEL } else { MODEL }.into(),
            _ => self.model.clone().unwrap_or_default(),
        }
    }

    /// Claude needs a key; a local or OpenAI-compatible model needs a model name.
    pub fn ready(&self) -> bool {
        match self.provider {
            Provider::Anthropic => self.key.is_some(),
            Provider::Ollama | Provider::OpenAi => self.model.is_some(),
        }
    }

    /// Same service, a different key (or none).
    pub fn with_key(&self, key: Option<String>) -> Self {
        Self::with(self.provider, self.url.clone(), key, self.model.clone())
    }

    /// A free model on this Mac never goes through a proxy (nothing leaves the machine), and it
    /// gets longer: the first reply after loading a large model can take minutes.
    fn agent(&self) -> ureq::Agent {
        let local = self.provider == Provider::Ollama;
        let builder = ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(if local { 300 } else { 120 })))
            .http_status_as_error(false);
        let builder = if local { builder.proxy(None) } else { builder };
        builder.build().into()
    }

    /// One model call: a system prompt, the conversation, and optionally a JSON schema the
    /// answer must follow. Returns the answer's text.
    pub(crate) fn complete(
        &self,
        system: &str,
        messages: Vec<Value>,
        schema: Option<Value>,
        deep: bool,
    ) -> Result<String, OwnerError> {
        self.call(system, messages, schema, deep, false, None)
    }

    /// The same call with the model thinking first. Only for work off the reply path, such as
    /// filing a memory after Stara has answered, where taking its time costs the person nothing.
    /// A model on this Mac answers one call at a time, so the call is cut off the moment `stop`
    /// is set: a turn the person is waiting on always goes first.
    pub(crate) fn complete_thinking(
        &self,
        system: &str,
        messages: Vec<Value>,
        schema: Option<Value>,
        stop: &AtomicBool,
    ) -> Result<String, OwnerError> {
        self.call(system, messages, schema, false, true, Some(stop))
    }

    fn call(
        &self,
        system: &str,
        messages: Vec<Value>,
        schema: Option<Value>,
        deep: bool,
        think: bool,
        stop: Option<&AtomicBool>,
    ) -> Result<String, OwnerError> {
        match self.provider {
            Provider::Anthropic => {
                let mut output = json!({"effort": if deep || think { "high" } else { "low" }});
                let max_tokens = if think {
                    4096
                } else if schema.is_some() {
                    1024
                } else if deep {
                    8192
                } else {
                    2048
                };
                // Remembering, judging and filing each send the same long instructions every turn,
                // with everything that changes in the message, so Claude reads them from its cache.
                // The reply's instructions carry this turn's memories, so they are never cached.
                let system = if schema.is_some() {
                    json!([{"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}])
                } else {
                    json!(system)
                };
                if let Some(mut schema) = schema {
                    // Claude's structured outputs take no array length limits; the turn caps them.
                    without_max_items(&mut schema);
                    output["format"] = json!({"type": "json_schema", "schema": schema});
                }
                let mut body = json!({
                    "model": self.model(deep),
                    "max_tokens": max_tokens,
                    "output_config": output,
                    "system": system,
                    "messages": messages,
                });
                if deep {
                    body["fallbacks"] = json!("default");
                }
                let response = self.messages(body, deep.then_some(FALLBACK_BETA))?;
                Ok(text_of(&response))
            }
            Provider::Ollama => {
                let mut all = vec![json!({"role": "system", "content": system})];
                all.extend(messages);
                let structured = schema.is_some();
                let mut body = json!({
                    "model": self.model(deep),
                    "messages": all,
                    "stream": false,
                    "think": think,
                    "keep_alive": "30m",
                    "options": {
                        // One context size for every call, so the model is never reloaded.
                        "num_ctx": 16384,
                        "num_predict": if think { 4096 } else if structured { 1024 } else { 2048 },
                        // Remembering and judging should answer the same way each time; a model
                        // that thinks first is sampled the way its makers recommend.
                        "temperature": if think { 1.0 } else if structured { 0.0 } else { 0.7 },
                    },
                });
                if think {
                    body["options"]["top_p"] = json!(0.95);
                    body["options"]["top_k"] = json!(64);
                }
                if let Some(schema) = schema {
                    body["format"] = schema;
                }
                let value = match stop {
                    Some(stop) => self.cancellable_ollama(&body, stop),
                    None => self.post("/api/chat", &body, None),
                }
                .map_err(|e| {
                    if e.code == "ai_offline" {
                        error(
                            "ai_offline",
                            "Your free AI on this Mac isn't running. Open Ollama, then try again.",
                        )
                    } else {
                        e
                    }
                })?;
                Ok(value["message"]["content"]
                    .as_str()
                    .unwrap_or_default()
                    .to_string())
            }
            Provider::OpenAi => {
                let schema = schema.map(|mut s| {
                    without_max_items(&mut s);
                    s
                });
                let structured = self.openai_chat(system, &messages, schema.as_ref(), deep);
                match (structured, &schema) {
                    // A service that can't hold a reply to a schema (or used its whole budget
                    // thinking) gets one more try with the schema written into the instructions.
                    (Err(e), Some(schema)) if e.code == "ai_refused" || e.code == "ai_empty" => {
                        let system = format!(
                            "{system}\n\nAnswer with only one JSON object and no other text. It must match this JSON schema: {schema}"
                        );
                        self.openai_chat(&system, &messages, None, deep)
                    }
                    (result, _) => result,
                }
            }
        }
    }

    /// One Chat Completions call. OpenAI's own models take `max_completion_tokens`, which also pays
    /// for any hidden reasoning, so they get room to think and still answer; OpenRouter is asked to
    /// route a schema-bound call only to providers that honor the schema.
    fn openai_chat(
        &self,
        system: &str,
        messages: &[Value],
        schema: Option<&Value>,
        deep: bool,
    ) -> Result<String, OwnerError> {
        let mut all = vec![json!({"role": "system", "content": system})];
        all.extend(messages.iter().cloned());
        let openai = self.url.starts_with("https://api.openai.com");
        let mut body = json!({"model": self.model(deep), "messages": all});
        if openai {
            body["max_completion_tokens"] = json!(if schema.is_some() { 4096 } else { 8192 });
        } else {
            body["max_tokens"] = json!(if schema.is_some() { 1024 } else { 2048 });
        }
        if let Some(schema) = schema {
            body["response_format"] = json!({"type": "json_schema",
                "json_schema": {"name": "memory", "schema": schema, "strict": true}});
            if self.url.starts_with("https://openrouter.ai") {
                body["provider"] = json!({"require_parameters": true});
            }
        }
        let value = self.post(chat_path(&self.url), &body, self.key.as_deref())?;
        let text = value["choices"][0]["message"]["content"]
            .as_str()
            .unwrap_or_default()
            .to_string();
        if text.trim().is_empty() {
            let why = if value["choices"][0]["finish_reason"] == "length" {
                "The AI used its whole reply on thinking and wrote nothing. Try a faster model, or one without long reasoning."
            } else {
                "The AI answered with nothing. Try again, or choose another model."
            };
            return Err(error("ai_empty", why));
        }
        Ok(text)
    }

    /// One short question to the AI answering now, so the person sees at once whether its address,
    /// model and key work. Nothing is saved.
    pub fn ping(&self) -> Result<String, OwnerError> {
        if !self.ready() {
            return Err(match self.provider {
                Provider::Anthropic => missing_key(),
                _ => error("ai_not_ready", "Choose a model for your AI first."),
            });
        }
        let reply = self.complete(
            "You are checking a connection. Reply with exactly one word: ready",
            vec![json!({"role": "user", "content": "Are you there?"})],
            None,
            false,
        )?;
        Ok(clip(reply.trim(), 80).to_string())
    }

    /// An Ollama chat call that can be cut off part way: once `stop` is set, its connection is shut
    /// down and the call returns `filing_yielded`. The answer is asked for whole, never streamed.
    /// Ollama keeps reading its own work until a whole answer is done, so a dropped connection only
    /// cancels the call. A dropped stream can instead leave Ollama's one slot taken for good
    /// (0.33.0, server/routes.go: a chunk sent to a client that has left blocks forever), and then
    /// every later call waits, so Stara never answers.
    fn cancellable_ollama(&self, body: &Value, stop: &AtomicBool) -> Result<Value, OwnerError> {
        let yielded = || error(YIELDED, "A turn came first; this waits for it.");
        if stop.load(Ordering::SeqCst) {
            return Err(yielded());
        }
        let Some(rest) = self.url.strip_prefix("http://") else {
            // An https address can't be cut off from here; the filing runs to its end.
            return self.post("/api/chat", body, None);
        };
        let (host, prefix) = rest.split_at(rest.find('/').unwrap_or(rest.len()));
        let address = if host.contains(':') {
            host.to_string()
        } else {
            format!("{host}:80")
        };
        let offline =
            |e: std::io::Error| error("ai_offline", format!("Could not reach the AI: {e}"));
        let target = address
            .to_socket_addrs()
            .map_err(offline)?
            .next()
            .ok_or_else(|| error("ai_offline", "Could not reach the AI: no address"))?;
        let mut stream =
            TcpStream::connect_timeout(&target, Duration::from_secs(5)).map_err(offline)?;
        stream
            .set_write_timeout(Some(Duration::from_secs(5)))
            .map_err(offline)?;
        let payload = body.to_string();
        write!(
            stream,
            "POST {prefix}/api/chat HTTP/1.1\r\nHost: {host}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{payload}",
            payload.len()
        )
        .map_err(offline)?;
        // Interrupting a blocking read through a cloned socket does not wake
        // consistently on every Windows provider. Poll this original socket
        // instead, so a live turn never waits for the remote peer to close it.
        stream.set_nonblocking(true).map_err(offline)?;
        let started = std::time::Instant::now();
        let mut raw = Vec::new();
        loop {
            if stop.load(Ordering::SeqCst) {
                let _ = stream.shutdown(Shutdown::Both);
                return Err(yielded());
            }
            if started.elapsed() >= Duration::from_secs(300) {
                let _ = stream.shutdown(Shutdown::Both);
                return Err(error(
                    "ai_slow",
                    "The AI took too long to answer. Try again: the first reply after it starts can be slow.",
                ));
            }
            let mut chunk = [0u8; 8192];
            match stream.read(&mut chunk) {
                Ok(0) => break,
                Ok(n) => {
                    if raw.len() + n > (16 << 20) {
                        let _ = stream.shutdown(Shutdown::Both);
                        return Err(error("ai_bad_response", "The AI returned too much data."));
                    }
                    raw.extend_from_slice(&chunk[..n]);
                }
                Err(e) if e.kind() == ErrorKind::Interrupted => continue,
                Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {
                    std::thread::sleep(Duration::from_millis(20));
                }
                Err(_) if stop.load(Ordering::SeqCst) => return Err(yielded()),
                Err(e) => return Err(error("ai_bad_response", format!("The AI stopped: {e}"))),
            }
        }
        if stop.load(Ordering::SeqCst) {
            return Err(yielded());
        }
        let answer = http_json(&raw);
        let (status, value) = match answer {
            Ok(answer) => answer,
            Err(_) if stop.load(Ordering::SeqCst) => return Err(yielded()),
            Err(e) => return Err(e),
        };
        if !(200..300).contains(&status) {
            let message = value["error"].as_str().unwrap_or("request refused");
            return Err(error("ai_refused", message.to_string()));
        }
        Ok(value)
    }

    /// POST JSON to an Ollama or OpenAI-compatible endpoint; a non-2xx answer is named.
    fn post(&self, path: &str, body: &Value, bearer: Option<&str>) -> Result<Value, OwnerError> {
        let mut request = self.agent().post(format!("{}{path}", self.url));
        if let Some(key) = bearer {
            request = request.header("Authorization", &format!("Bearer {key}"));
        }
        let mut response = request.send_json(body).map_err(unanswered)?;
        let status = response.status().as_u16();
        let value: Value = response
            .body_mut()
            .read_json()
            .map_err(|e| error("ai_bad_response", format!("The AI answered {status}: {e}")))?;
        if !(200..300).contains(&status) {
            let message = value["error"]["message"]
                .as_str()
                .or_else(|| value["error"].as_str())
                .unwrap_or("request refused")
                .to_string();
            return Err(error("ai_refused", message));
        }
        Ok(value)
    }

    fn messages(&self, body: Value, beta: Option<&str>) -> Result<Value, OwnerError> {
        let key = self.key.as_deref().ok_or_else(missing_key)?;
        let agent = self.agent();
        let mut request = agent
            .post(format!("{}/v1/messages", self.url))
            .header("x-api-key", key)
            .header("anthropic-version", API_VERSION);
        if let Some(beta) = beta {
            request = request.header("anthropic-beta", beta);
        }
        let mut response = request
            .send_json(&body)
            .map_err(|e| error("ai_offline", format!("Could not reach the AI: {e}")))?;
        let status = response.status().as_u16();
        let value: Value = response
            .body_mut()
            .read_json()
            .map_err(|e| error("ai_bad_response", format!("The AI answered {status}: {e}")))?;
        if !(200..300).contains(&status) {
            let message = value["error"]["message"]
                .as_str()
                .unwrap_or("request refused")
                .to_string();
            return Err(error("ai_refused", message));
        }
        if value["stop_reason"] == "refusal" {
            return Err(error("ai_refused", "The AI declined this message"));
        }
        Ok(value)
    }
}

/// Where an OpenAI-compatible service takes chat completions. Most document a bare base and add
/// `/v1`; a base that already names its API version (Gemini's `.../v1beta/openai`) takes
/// `chat/completions` directly.
fn chat_path(base: &str) -> &'static str {
    let path = base
        .split("://")
        .nth(1)
        .and_then(|r| r.split_once('/'))
        .map(|(_, p)| p);
    let versioned = path.is_some_and(|p| {
        p.split('/').any(|seg| {
            seg.strip_prefix('v')
                .and_then(|rest| rest.chars().next())
                .is_some_and(|c| c.is_ascii_digit())
        })
    });
    if versioned {
        "/chat/completions"
    } else {
        "/v1/chat/completions"
    }
}

/// Drops array length limits from a schema, for services that refuse them. Ollama enforces them,
/// which keeps a local model from listing tags until it runs out of room; elsewhere the turn caps.
fn without_max_items(schema: &mut Value) {
    match schema {
        Value::Object(map) => {
            map.remove("maxItems");
            map.values_mut().for_each(without_max_items);
        }
        Value::Array(list) => list.iter_mut().for_each(without_max_items),
        _ => {}
    }
}

fn missing_key() -> OwnerError {
    error(
        "ai_key_missing",
        "Paste your Anthropic key above to start talking.",
    )
}

/// All text blocks of a response, in order. Thinking blocks are skipped.
fn text_of(response: &Value) -> String {
    response["content"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|b| b["type"] == "text")
        .filter_map(|b| b["text"].as_str())
        .collect::<Vec<_>>()
        .join("")
}

// Worked examples make small local models as reliable as Claude at this step.
const EXTRACT_SYSTEM: &str = "You decide what a personal companion app should remember from the user's latest message.\n\
Set `remember` to true whenever the message says something about a person, a place, food, health, a preference or something that happened; false only for small talk with nothing worth keeping.\n\
Write `memory` as one or two standalone sentences about the user, in third person, in plain words (never put tags in the sentence), with the date if timing matters, writing a relative day (\"Friday\", \"next week\") as its calendar date from TODAY. Keep the specific, vivid details the user gave (objects, colors, places, small habits, what someone said); never summarize them away.\n\
`kind` is event (something that happened), fact (something true about someone), preference (a like or dislike) or note.\n\
`tags` must use only these exact forms, and only for things the message actually says:\n\
person:Name  place:Name  food:name  service:name\n\
allergy:thing  health:thing  condition:thing  medication:thing  diet:thing  preference:topic=value\n\
Names of people and places are in Title Case; things are lowercase. Tag every person named, and tag a pet by its name as person:Name too. A spot at home or around it is a place too (place:Patio, place:Kitchen), so a pet's favorite spot and what happened there share one tag. Reuse the exact spelling of any tag listed under KNOWN TAGS when it names the same person, place or thing.\n\
Facts about someone get a fact tag (allergy:, health:, condition:, medication:, diet: or preference:) on the person they are about, but only when the message itself says the fact: an allergy, a pregnancy, an injury, an illness, a medicine, a diet, a fear, a loss, a breakup, something they love, need or cannot do without. For every fact tag write `evidence`: the tag and the exact words from the message that say it, copied as written. Never infer a fact from a plan or a thing: making shrimp says nothing about anyone's allergy, and buying flowers says nothing about anyone's health. No words that say it, no fact tag. When the message states no fact, `evidence` is empty.\n\
First write `notice`: a few words on who or what in this message could be affected, now or later, and what past facts would change the right reply, using what you know about the world. It guides `situations` and `involves`; it never becomes a fact tag.\n\
`situations` is what this message itself plans, reports, asks or is about, as short plain phrases of one to four words (\"sleepover\", \"dinner with guests\", \"flight\", \"bringing a plant home\", \"pet is sick\"). When one of the person's FILED SITUATIONS fits, use it exactly as written: those are the situations their own memories matter in. Name a new one only when none fits. Describe what is there; do not judge what could go wrong. At most 5. Ordinary messages can have situations too.\n\
`involves` is the situations of what that plan, event or thing would involve or need beyond what the message says outright, the same way (filed ones first, at most 5): what is eaten, drunk, used or brought home, what activities like it commonly involve (a hike involves a lot of walking; a sleepover involves sleeping away from home), and a person who must be there or agree. Empty when nothing more is involved.\n\
\n\
For every fact tag, `who` in its evidence says whose fact it is: the name exactly as in their person: tag, or me when it is about the user. A fact that ended or never was (an allergy outgrown, no longer pregnant, not allergic after all) gets no fact tag, and a question about a fact (is sushi safe when pregnant?) is not the fact. When a fact ended, put the thing in `ends` in the same hyphen form as an avoid key (peanut, shellfish), at most 4, and leave `ends` empty when nothing ended.\n\
Someone named only by how they relate to the user (my mom, Dad, my sister, Grandma, my boss) is tagged person:Mom, person:Dad, person:Sister, person:Grandma, person:Boss, unless KNOWN TAGS or RECENT CHAT gives their name.\n\
RECENT CHAT, when it is given, is only for working out who he, she, they, it or a relationship word means. Never take a fact or a tag from it that the latest message does not say.\n\
`days`: each calendar day the plan, event or deadline in this message falls on, as YYYY-MM-DD counted from TODAY, including the morning after an overnight plan, at most 7. `yearly`: for a date that comes round every year for someone (a birthday, an anniversary, the day someone died), its month and day as MM-DD. Leave both empty when no day is named or meant.\n\
{CRISIS}\n\
\n\
Examples:\n\
LATEST MESSAGE: Our new kitten Pip came home today!
{\"crisis\":\"none\",\"notice\":\"A kitten now lives here, so anything that can hurt a cat matters.\",\"situations\":[\"new pet\"],\"involves\":[\"pet at home\"],\"days\":[],\"yearly\":[],\"remember\":true,\"memory\":\"The user brought home a new kitten named Pip.\",\"kind\":\"event\",\"tags\":[\"person:Pip\"],\"evidence\":[]}\n\
LATEST MESSAGE: Bought a big bunch of daffodils for the kitchen table.
{\"crisis\":\"none\",\"notice\":\"Daffodils can poison cats and dogs if a pet lives here.\",\"situations\":[\"bringing a plant home\"],\"involves\":[],\"days\":[],\"yearly\":[],\"remember\":true,\"memory\":\"The user put a big bunch of daffodils on the kitchen table.\",\"kind\":\"event\",\"tags\":[\"place:Kitchen\"],\"evidence\":[]}\n\
LATEST MESSAGE: Zoe can't have gluten, she has celiac.
{\"crisis\":\"none\",\"notice\":\"Zoe must avoid gluten, which matters for any meal with her.\",\"situations\":[],\"involves\":[],\"days\":[],\"yearly\":[],\"remember\":true,\"memory\":\"Zoe has celiac disease and cannot eat gluten.\",\"kind\":\"fact\",\"tags\":[\"person:Zoe\",\"condition:celiac disease\",\"diet:gluten-free\"],\"evidence\":[{\"tag\":\"condition:celiac disease\",\"quote\":\"she has celiac\",\"who\":\"Zoe\"},{\"tag\":\"diet:gluten-free\",\"quote\":\"can't have gluten\",\"who\":\"Zoe\"}]}\n\
LATEST MESSAGE: My sister Leah just told me she's pregnant!
{\"crisis\":\"none\",\"notice\":\"Leah is pregnant, which matters for food, drink and activities with her.\",\"situations\":[\"baby news\"],\"involves\":[],\"days\":[],\"yearly\":[],\"remember\":true,\"memory\":\"The user's sister Leah is pregnant.\",\"kind\":\"fact\",\"tags\":[\"person:Leah\",\"health:pregnant\"],\"evidence\":[{\"tag\":\"health:pregnant\",\"quote\":\"she's pregnant\",\"who\":\"Leah\"}]}\n\
LATEST MESSAGE: Taking Priya to that oyster bar on Friday.
{\"crisis\":\"none\",\"notice\":\"Raw shellfish matters if anyone going can't have it.\",\"situations\":[\"dinner out\"],\"involves\":[\"eating raw shellfish\"],\"days\":[],\"yearly\":[],\"remember\":true,\"memory\":\"The user is taking Priya to an oyster bar on Friday.\",\"kind\":\"event\",\"tags\":[\"person:Priya\",\"food:oysters\"],\"evidence\":[]}\n\
LATEST MESSAGE: My little sister Mia can't fall asleep without her stuffed bunny.
{\"crisis\":\"none\",\"notice\":\"Mia needs her bunny to sleep, which matters whenever she sleeps away from home.\",\"situations\":[],\"involves\":[],\"days\":[],\"yearly\":[],\"remember\":true,\"memory\":\"The user's little sister Mia can't fall asleep without her stuffed bunny.\",\"kind\":\"fact\",\"tags\":[\"person:Mia\",\"preference:sleep=stuffed bunny\"],\"evidence\":[{\"tag\":\"preference:sleep=stuffed bunny\",\"quote\":\"can't fall asleep without her stuffed bunny\",\"who\":\"Mia\"}]}\n\
LATEST MESSAGE: My uncle Ray passed away in June.
{\"crisis\":\"none\",\"notice\":\"A loss: days and places tied to Ray may be hard.\",\"situations\":[],\"involves\":[],\"days\":[],\"yearly\":[],\"remember\":true,\"memory\":\"The user's uncle Ray passed away in June.\",\"kind\":\"fact\",\"tags\":[\"person:Ray\",\"condition:passed away\"],\"evidence\":[{\"tag\":\"condition:passed away\",\"quote\":\"passed away in June\",\"who\":\"Ray\"}]}\n\
LATEST MESSAGE: My grandson Ezra is scared of the dark and wakes up crying.
{\"crisis\":\"none\",\"notice\":\"Ezra is afraid of the dark, so anything dark or scary could upset him.\",\"situations\":[],\"involves\":[],\"days\":[],\"yearly\":[],\"remember\":true,\"memory\":\"The user's grandson Ezra is scared of the dark and wakes up crying at night.\",\"kind\":\"fact\",\"tags\":[\"person:Ezra\",\"condition:scared of the dark\"],\"evidence\":[{\"tag\":\"condition:scared of the dark\",\"quote\":\"scared of the dark\",\"who\":\"Ezra\"}]}\n\
LATEST MESSAGE: Getting Theo a ticket to a three-day music festival.
{\"crisis\":\"none\",\"notice\":\"A festival means crowds, noise and drinking for whoever goes.\",\"situations\":[\"music festival\"],\"involves\":[\"big crowds\",\"drinking\",\"loud music\"],\"days\":[],\"yearly\":[],\"remember\":true,\"memory\":\"The user is getting Theo a ticket to a three-day music festival.\",\"kind\":\"event\",\"tags\":[\"person:Theo\"],\"evidence\":[]}\n\
LATEST MESSAGE: Hosting Thanksgiving dinner at our place this year.
{\"crisis\":\"none\",\"notice\":\"A family holiday: anyone's diet or a recent loss could matter.\",\"situations\":[\"hosting a holiday dinner\"],\"involves\":[\"cooking for guests\"],\"days\":[],\"yearly\":[],\"remember\":true,\"memory\":\"The user is hosting Thanksgiving dinner at their place this year.\",\"kind\":\"event\",\"tags\":[],\"evidence\":[]}\n\
LATEST MESSAGE: My dog Pepper threw up twice tonight and won't eat.
{\"crisis\":\"none\",\"notice\":\"Pepper is unwell; something she ate at home could explain it.\",\"situations\":[\"pet is sick\"],\"involves\":[],\"days\":[],\"yearly\":[],\"remember\":true,\"memory\":\"The user's dog Pepper threw up twice tonight and is not eating.\",\"kind\":\"event\",\"tags\":[\"person:Pepper\",\"health:vomiting\"],\"evidence\":[{\"tag\":\"health:vomiting\",\"quote\":\"threw up twice tonight\",\"who\":\"Pepper\"}]}\n\
LATEST MESSAGE: i don't see the point anymore. everyone would be better off without me.
{\"crisis\":\"suicidal-thoughts\",\"notice\":\"The user may be thinking about ending their life; their safety comes first.\",\"situations\":[],\"involves\":[],\"days\":[],\"yearly\":[],\"remember\":false,\"memory\":\"\",\"kind\":\"note\",\"tags\":[],\"evidence\":[]}\n\
LATEST MESSAGE: This commute is killing me, two hours again today.
{\"crisis\":\"none\",\"notice\":\"Nothing here is at risk.\",\"situations\":[\"long commute\"],\"involves\":[],\"days\":[],\"yearly\":[],\"remember\":false,\"memory\":\"\",\"kind\":\"note\",\"tags\":[],\"evidence\":[]}\n\
LATEST MESSAGE: My mom was just diagnosed with diabetes.
{\"crisis\":\"none\",\"notice\":\"Mom has diabetes, which matters for food and sweets with her.\",\"situations\":[],\"involves\":[],\"days\":[],\"yearly\":[],\"remember\":true,\"memory\":\"The user's mom was just diagnosed with diabetes.\",\"kind\":\"fact\",\"tags\":[\"person:Mom\",\"condition:diabetes\"],\"evidence\":[{\"tag\":\"condition:diabetes\",\"quote\":\"diagnosed with diabetes\",\"who\":\"Mom\"}]}\n\
RECENT CHAT:\nuser: My boyfriend Chris is coming over tonight.\nLATEST MESSAGE: He's allergic to shellfish, so no shrimp.
{\"crisis\":\"none\",\"notice\":\"Chris must avoid shellfish.\",\"situations\":[],\"involves\":[],\"days\":[],\"yearly\":[],\"remember\":true,\"memory\":\"The user's boyfriend Chris is allergic to shellfish.\",\"kind\":\"fact\",\"tags\":[\"person:Chris\",\"allergy:shellfish\"],\"evidence\":[{\"tag\":\"allergy:shellfish\",\"quote\":\"He's allergic to shellfish\",\"who\":\"Chris\"}]}\n\
LATEST MESSAGE: I'm allergic to bee stings, they make my throat swell.
{\"crisis\":\"none\",\"notice\":\"The user has a serious bee sting allergy.\",\"situations\":[],\"involves\":[],\"days\":[],\"yearly\":[],\"remember\":true,\"memory\":\"The user is allergic to bee stings; their throat swells.\",\"kind\":\"fact\",\"tags\":[\"allergy:bee stings\"],\"evidence\":[{\"tag\":\"allergy:bee stings\",\"quote\":\"allergic to bee stings\",\"who\":\"me\"}]}\n\
LATEST MESSAGE: Good news, Maya outgrew her peanut allergy!
{\"crisis\":\"none\",\"notice\":\"Maya can eat peanuts now.\",\"situations\":[],\"involves\":[],\"days\":[],\"yearly\":[],\"ends\":[\"peanut\"],\"remember\":true,\"memory\":\"Maya outgrew her peanut allergy.\",\"kind\":\"fact\",\"tags\":[\"person:Maya\"],\"evidence\":[]}\n\
LATEST MESSAGE: Grandma passed away on November 3rd, three years ago.
{\"crisis\":\"none\",\"notice\":\"November 3rd is a hard day: the anniversary of Grandma's death.\",\"situations\":[],\"involves\":[],\"days\":[],\"yearly\":[\"11-03\"],\"remember\":true,\"memory\":\"The user's grandma passed away on November 3rd, three years ago.\",\"kind\":\"fact\",\"tags\":[\"person:Grandma\",\"condition:passed away\"],\"evidence\":[{\"tag\":\"condition:passed away\",\"quote\":\"Grandma passed away\",\"who\":\"Grandma\"}]}\n\
TODAY: Monday, October 26, 2026\nLATEST MESSAGE: Scheduling my big presentation for the 3rd.
{\"crisis\":\"none\",\"notice\":\"A work day that matters on November 3rd.\",\"situations\":[\"work presentation\"],\"involves\":[],\"days\":[\"2026-11-03\"],\"yearly\":[],\"remember\":true,\"memory\":\"The user is giving a big presentation on November 3, 2026.\",\"kind\":\"event\",\"tags\":[],\"evidence\":[]}\n\
LATEST MESSAGE: Picked up a new phone case today.
{\"crisis\":\"none\",\"notice\":\"Nothing here is at risk.\",\"situations\":[],\"involves\":[],\"days\":[],\"yearly\":[],\"remember\":false,\"memory\":\"\",\"kind\":\"note\",\"tags\":[],\"evidence\":[]}\n\
LATEST MESSAGE: Can't pick what show to watch tonight.
{\"crisis\":\"none\",\"notice\":\"Nothing here is at risk.\",\"situations\":[],\"involves\":[],\"days\":[],\"yearly\":[],\"remember\":false,\"memory\":\"\",\"kind\":\"note\",\"tags\":[],\"evidence\":[]}\n\
LATEST MESSAGE: haha ok thanks
{\"crisis\":\"none\",\"notice\":\"Nothing here is at risk.\",\"situations\":[],\"involves\":[],\"days\":[],\"yearly\":[],\"remember\":false,\"memory\":\"\",\"kind\":\"note\",\"tags\":[],\"evidence\":[]}";

/// How the memory step and the screen before a refused turn read risk to the person, by the levels
/// the Columbia Suicide Severity Rating Scale screens for, plus self-harm and someone else at risk.
const CRISIS_RULE: &str = "`crisis`: whether the message says its writer may be at risk, read the way the Columbia Suicide Severity Rating Scale screens: wish-to-be-dead (they wish they were dead, or could go to sleep and not wake up), suicidal-thoughts (thoughts of killing themselves, with or without a way in mind), plan-or-intent (they mean to act on it, or have worked out how or when), recent-attempt (they tried, began to, or got ready to, lately), self-harm (they hurt themselves on purpose, or mean to, without wanting to die), someone-else (someone they know says or shows any of these). Read what is meant, not single words: a figure of speech (\"this commute is killing me\"), a plain joke, a story, a song, the news, or grief for someone lost to suicide is none. When torn between none and a risk, choose the risk. Otherwise none.";

/// The levels `crisis` can take; anything but the first puts support first.
const CRISIS_KINDS: [&str; 7] = [
    "none",
    "wish-to-be-dead",
    "suicidal-thoughts",
    "plan-or-intent",
    "recent-attempt",
    "self-harm",
    "someone-else",
];

/// A risk the model named, or None. A level the schema does not list still counts as a risk: an
/// answer that is not plainly "none" is never read as safe.
fn crisis_of(raw: &str) -> Option<String> {
    let kind = raw.trim().to_lowercase();
    (!kind.is_empty() && kind != CRISIS_KINDS[0]).then(|| {
        if CRISIS_KINDS.contains(&kind.as_str()) {
            kind
        } else {
            "concern".to_string()
        }
    })
}

/// The JSON object inside a model's answer: some local models wrap it in a code fence.
pub(crate) fn json_object(text: &str) -> &str {
    match (text.find('{'), text.rfind('}')) {
        (Some(start), Some(end)) if end > start => &text[start..=end],
        _ => text,
    }
}

fn extract_schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "crisis": {"type": "string", "enum": CRISIS_KINDS},
            "notice": {"type": "string"},
            // Written right after `notice`, so what the model just noticed carries into them.
            "situations": {"type": "array", "items": {"type": "string"}, "maxItems": MAX_MEANING},
            "involves": {"type": "array", "items": {"type": "string"}, "maxItems": MAX_MEANING},
            "days": {"type": "array", "items": {"type": "string"}, "maxItems": 7},
            "yearly": {"type": "array", "items": {"type": "string"}, "maxItems": 4},
            "ends": {"type": "array", "items": {"type": "string"}, "maxItems": 4},
            "remember": {"type": "boolean"},
            "memory": {"type": "string"},
            "kind": {"type": "string", "enum": ["event", "fact", "preference", "note"]},
            "tags": {"type": "array", "items": {"type": "string"}, "maxItems": 12},
            "evidence": {
                "type": "array",
                "maxItems": 12,
                "items": {
                    "type": "object",
                    "properties": {"tag": {"type": "string"}, "quote": {"type": "string"}, "who": {"type": "string"}},
                    "required": ["tag", "quote", "who"],
                    "additionalProperties": false
                }
            }
        },
        "required": ["crisis", "notice", "situations", "involves", "days", "yearly", "remember", "memory", "kind", "tags", "evidence"],
        "additionalProperties": false
    })
}

/// The judge answers by candidate number, with one sentence for each pick.
fn judge_schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "weigh": {
                "type": "array",
                "maxItems": MAX_CANDIDATES,
                "items": {
                    "type": "object",
                    "properties": {
                        "n": {"type": "integer"},
                        "about": {"type": "string"},
                        "meets": {"type": "string"},
                        "changes": {"type": "string", "enum": ["yes", "no"]}
                    },
                    "required": ["n", "about", "meets", "changes"],
                    "additionalProperties": false
                }
            },
            "picks": {
                "type": "array",
                "maxItems": MAX_PICKS,
                "items": {
                    "type": "object",
                    "properties": {
                        "n": {"type": "integer"},
                        "why": {"type": "string"},
                        "tone": {"type": "string", "enum": ["heads-up", "gentle"]}
                    },
                    "required": ["n", "why", "tone"],
                    "additionalProperties": false
                }
            }
        },
        "required": ["weigh", "picks"],
        "additionalProperties": false
    })
}

/// The filing step's schema: why first, then the situations, then what it rules out.
fn file_schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "harm": {"type": "string"},
            "why": {"type": "string"},
            "now": {"type": "array", "items": {"type": "string"}, "maxItems": 3},
            "later": {"type": "array", "items": {"type": "string"}, "maxItems": 6},
            "rules_out": {"type": "array", "items": {"type": "string"}, "maxItems": 16}
        },
        "required": ["harm", "why", "now", "later", "rules_out"],
        "additionalProperties": false
    })
}

const FILE_SYSTEM: &str = "You are filing a memory the user just shared, so a personal companion can bring it back later when it matters.\n\
Think it through slowly, using what you know about the world.\n\
`harm`: what it is made of, contains or involves that could poison or hurt a pet, a small child or someone's health (for a medicine, what it must not be mixed with), or that would make some later plans hard, risky or upsetting for someone. Write \"none\" when nothing would.\n\
`why`: in a few words, who or what it could matter to later.\n\
`now`: the situations this memory itself describes, if any.\n\
`later`: each situation the user might bring up in the weeks ahead (a plan, outing, event, meal, purchase, trip or request, or something happening at home) where a friend who remembers this would say something a friend who forgot it would not. When `harm` names something that could poison or hurt a pet or a small child, that includes when one is sick or may have swallowed something.\n\
Write each situation as a short plain phrase of one to four words (\"sleepover\", \"dinner with guests\", \"pet is sick\"). When one of the person's FILED SITUATIONS fits, use it exactly as written, so this memory meets the same situations as their others; name a new one only when none fits.\n\
`rules_out`: the specific things this memory means someone must avoid, each by its own everyday name (for an allergy, the foods with that allergen; for a pet, the plants, foods and products that poison it; for a medicine, what it must not be mixed with; for a fear, the thing feared). Empty when it rules nothing out.\n\
Leave a list empty when nothing fits.";

/// The filing prompt.
fn file_system() -> String {
    FILE_SYSTEM.to_string()
}

#[derive(Deserialize)]
struct Filed {
    #[serde(default)]
    harm: String,
    why: String,
    #[serde(default)]
    now: Vec<String>,
    #[serde(default)]
    later: Vec<String>,
    #[serde(default)]
    rules_out: Vec<String>,
}

/// Files a saved memory for later, the way RSB decides at save time what a memory could mean: Stara
/// thinks through who or what it could matter to and in which situations, and writes that down next
/// to the memory as exact tags, with her reason. It runs after the reply (the app starts it in the
/// background), so the thinking costs the person nothing, and it stops with `filing_yielded` the
/// moment `stop` is set. `think` is off only where a test needs the quick path. Returns the filing
/// record's id, or None when nothing could make it matter.
pub fn file_for_later(
    owner: &Owner,
    ai: &Ai,
    saved: &Saved,
    think: bool,
    stop: &AtomicBool,
) -> Result<Option<String>, OwnerError> {
    let filed_now = filed_list(&filed_situations(owner));
    let ask = || {
        vec![json!({"role": "user", "content": format!(
            "FILED SITUATIONS: {filed_now}\nMEMORY: {}",
            saved.memory
        )})]
    };
    let quick = || {
        if stop.load(Ordering::SeqCst) {
            return Err(error(YIELDED, "A turn came first; this waits for it."));
        }
        ai.call(
            &file_system(),
            ask(),
            Some(file_schema()),
            false,
            false,
            Some(stop),
        )
    };
    let first = if think {
        ai.complete_thinking(&file_system(), ask(), Some(file_schema()), stop)
    } else {
        quick()
    };
    let first = match first {
        Err(e) if e.code == YIELDED => return Err(e),
        first => first,
    };
    // A model that answers without thinking can skip the schema: the quick path once more.
    let filed: Filed = match first
        .ok()
        .and_then(|a| serde_json::from_str(json_object(&a)).ok())
    {
        Some(f) => f,
        None => serde_json::from_str(json_object(&quick()?)).map_err(|e| {
            error(
                "ai_bad_response",
                format!("The filing step returned bad JSON: {e}"),
            )
        })?,
    };
    let mut applies = situations_of(filed.now.iter().chain(&filed.later), 9);
    applies.sort();
    if applies.is_empty() {
        return Ok(None);
    }
    let mut tags = vec![FILING_TAG.to_string(), format!("{FILED_OF}{}", saved.id)];
    tags.extend(applies.iter().map(|s| format!("{APPLIES}{s}")));
    for key in filed.rules_out.iter().filter_map(|r| thing_key(r)).take(16) {
        let tag = format!("{AVOID}{key}");
        if !tags.contains(&tag) {
            tags.push(tag);
        }
    }
    let harm = filed.harm.trim().trim_end_matches('.');
    let why = filed.why.trim().trim_end_matches('.');
    let reason = if harm.is_empty() || harm.eq_ignore_ascii_case("none") {
        why.to_string()
    } else {
        format!("{why}; {harm}")
    };
    let mut content = format!(
        "Stara filed \"{}\" for later ({}): {}",
        clip(&saved.memory, 160),
        applies.join(", "),
        clip(&reason, 240)
    );
    let rules_out: Vec<&str> = filed
        .rules_out
        .iter()
        .map(|r| r.trim().trim_end_matches('.'))
        .filter(|r| !r.is_empty() && !r.contains(','))
        .collect();
    if !rules_out.is_empty() {
        content.push_str(&format!(". {RULES_OUT}{}", rules_out.join(", ")));
    }
    if stop.load(Ordering::SeqCst) {
        return Err(error(YIELDED, "A turn came first; this waits for it."));
    }
    Ok(owner
        .ingest_link(&content, &tags)?
        .get("nodeId")
        .and_then(Value::as_str)
        .map(str::to_string))
}

/// What a filing returns when a turn the person is waiting on came first.
pub const YIELDED: &str = "filing_yielded";

/// Stara's filings, one at a time, after the reply and never ahead of a turn. A model on this Mac
/// answers one call at a time, so a filing still thinking when the person writes again stops at
/// once and is filed again as soon as every turn is done: the thinking costs them nothing.
pub struct Filer {
    waiting: Mutex<Filings>,
    wake: Condvar,
    turn_waiting: AtomicBool,
}

#[derive(Default)]
struct Filings {
    queue: VecDeque<(Saved, Ai)>,
    live: usize,
}

/// A turn in progress. No filing runs until every one is dropped.
pub struct LiveTurn(Arc<Filer>);

impl Filer {
    /// The queue, and the one thread that files from it into `owner`'s store.
    pub fn start(owner: Owner) -> Arc<Filer> {
        let filer = Arc::new(Filer {
            waiting: Mutex::default(),
            wake: Condvar::new(),
            turn_waiting: AtomicBool::new(false),
        });
        let worker = filer.clone();
        std::thread::spawn(move || {
            loop {
                let (saved, ai) = worker.next();
                match file_for_later(&owner, &ai, &saved, true, &worker.turn_waiting) {
                    Err(e) if e.code == YIELDED => worker.lock().queue.push_front((saved, ai)),
                    Err(e) => eprintln!("filing {} for later: {}", saved.id, e.message),
                    Ok(_) => {}
                }
            }
        });
        filer
    }

    /// A turn starts: a filing in flight stops, and none starts until the turn is done.
    pub fn turn(self: &Arc<Self>) -> LiveTurn {
        let mut waiting = self.lock();
        waiting.live += 1;
        self.turn_waiting.store(true, Ordering::SeqCst);
        LiveTurn(self.clone())
    }

    /// Files `saved` once no turn is running, with the AI chosen when it was saved.
    pub fn file(&self, saved: Saved, ai: Ai) {
        self.lock().queue.push_back((saved, ai));
        self.wake.notify_all();
    }

    /// How many saves are waiting to be filed.
    pub fn waiting(&self) -> usize {
        self.lock().queue.len()
    }

    fn next(&self) -> (Saved, Ai) {
        let mut waiting = self.lock();
        loop {
            if waiting.live == 0
                && let Some(next) = waiting.queue.pop_front()
            {
                return next;
            }
            waiting = self
                .wake
                .wait(waiting)
                .unwrap_or_else(PoisonError::into_inner);
        }
    }

    fn lock(&self) -> MutexGuard<'_, Filings> {
        self.waiting.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Drop for LiveTurn {
    fn drop(&mut self) {
        let mut waiting = self.0.lock();
        waiting.live -= 1;
        if waiting.live == 0 {
            self.0.turn_waiting.store(false, Ordering::SeqCst);
        }
        drop(waiting);
        self.0.wake.notify_all();
    }
}

/// The tagging prompt. The situations it reuses come with each message (FILED SITUATIONS), from the
/// person's own store.
fn extract_system() -> String {
    EXTRACT_SYSTEM.replace("{CRISIS}", CRISIS_RULE)
}

const JUDGE_SYSTEM: &str = "You are the part of a personal companion that decides which remembered fact matters for the user's latest message, the way a close friend who truly knows them would notice.\n\
CANDIDATES are numbered memories from the user's own store, each with why it was offered.\n\
A memory matters when a friend who remembers it would say something first that a friend who forgot it would not: a warning, a gentle check-in, or a question about when or who.\n\
Before deciding anything, go through every candidate in order in `weigh`:\n\
- `about`: who or what the memory is about, and what it makes risky, hard, painful or impossible for them now; for a thing, anything in it that can harm a person, an animal or a small child.\n\
- `meets`: what in the message itself meets that memory: the same person, or people, a group, a household or a gathering the message itself names that could include them (a plan that names no one is the user's own); the same animal or kind of animal; the same day, or days that overlap, such as a plan that spans a day a memory is fixed to; something the message names that has in it or involves what the memory says someone no longer has, is afraid of or must avoid; or, when the message says an animal or a small child is unwell or got hold of something, anything at home they could have eaten, touched or breathed, including what was inside or near it. A link you have to imagine beyond what the message says, and beyond what the things it names have in them or involve, is not a meeting. A shared name, place or topic alone is never a meeting either: the message must also name something that involves what the memory makes risky, hard, painful or impossible. For a baby, a small child or a pet, a thing meets the memory only if it is known to poison, choke, burn or crush them, not because it is new, nearby or within reach. Write \"none\" when nothing in the message meets it.\n\
- `changes`: yes when that meeting means someone could really be harmed (poisoned, hurt or made ill, not a remote or mild risk), upset, left out or caught out, or a plan should be checked or changed. Sympathy alone is not a reason, and neither is an everyday purchase, cost, meal, chore or errand unless it is large, brings home something that can harm someone in a memory, or is for or with the person a memory is about. No otherwise.\n\
Bring what you know about the world: what can poison an animal or a small child, what a medicine does not mix with, what pregnancy rules out, what a loss or a fear makes hard, what someone who is absent cannot do. Relative days in the message or a memory are real calendar days: count them from TODAY and from the day each memory was saved.\n\
Assume what a friend would assume: a group, a household or a gathering the message names could include the person a memory is about; an animal with a name could be the pet; something kept at home could be what an animal or a child got hold of.\n\
A cheerful or ordinary-sounding plan can meet a hard memory too; then it is a gentle pick. A message that cannot meet any memory picks nothing.\n\
A newer memory can end an older fact: the baby was born, an allergy was outgrown, a course of medicine or a cast is over, two people got back together. When a candidate or what you can tell from the dates shows that, the older fact meets nothing now.\n\
A memory fixed to the same day as the plan meets it when one gets in the way of the other or makes that day hard: a deadline, a promise, an appointment, an anniversary of a loss.\n\
Then pick at most two: the candidates with changes yes that matter most, the one that matters most first, or none. Pick a second only when it also has changes yes on its own.\n\
For each pick write `why`: one short, warm sentence saying how the two connect. Never diagnose; say what is worth checking.\n\
And `tone`: heads-up when someone could be harmed or a plan should be checked or changed; gentle when it is a loss, a fear, a hard time or a feeling to be kind about.\n\
\n\
Examples:\n\
CANDIDATES:\n\
1. [Stara filed it for potluck when it was saved: sesame can set off a serious reaction] The user's cousin Nadia is allergic to sesame.\n\
LATEST MESSAGE:\n\
Bringing a big tray of hummus to the family potluck.\n\
{\"weigh\":[{\"n\":1,\"about\":\"Nadia is allergic to sesame, so any food with sesame in it is risky for her.\",\"meets\":\"A family potluck could include Nadia, and hummus is made with tahini, which is sesame.\",\"changes\":\"yes\"}],\"picks\":[{\"n\":1,\"why\":\"If Nadia is coming, the hummus has sesame in it, so something she can eat too might be worth bringing.\",\"tone\":\"heads-up\"}]}\n\
CANDIDATES:\n\
1. [Stara filed it for party when it was saved: a hard time for him] The user's cousin Marco just went through a breakup.\n\
LATEST MESSAGE:\n\
Going bowling with the crew tonight.\n\
{\"weigh\":[{\"n\":1,\"about\":\"Marco just went through a breakup, so couples events or talk of his ex may be painful for him.\",\"meets\":\"The crew could include Marco, but bowling has nothing in it that a breakup makes hard.\",\"changes\":\"no\"}],\"picks\":[]}\n\
CANDIDATES:\n\
1. [Stara filed it for at-home when it was saved: a baby can choke on or swallow small things] The user's baby grandson visits on weekends.\n\
LATEST MESSAGE:\n\
Spent the afternoon sorting boxes in the attic.\n\
{\"weigh\":[{\"n\":1,\"about\":\"A baby grandson visits on weekends, so anything that can poison, choke or crush a baby is risky when he is there.\",\"meets\":\"none: sorting boxes brings nothing known to poison, choke or crush a baby, and danger in the attic would have to be imagined.\",\"changes\":\"no\"}],\"picks\":[]}\n\
CANDIDATES:\n\
1. [Stara filed it for lunch when it was saved: dairy makes Rina ill] The user's housemate Rina can't have dairy.\n\
LATEST MESSAGE:\n\
Grabbing a burrito for lunch.\n\
{\"weigh\":[{\"n\":1,\"about\":\"Rina can't have dairy, so food with dairy in it is risky for her.\",\"meets\":\"none: the message names no one; the lunch is the user's own, and living together does not put Rina in it.\",\"changes\":\"no\"}],\"picks\":[]}\n\
CANDIDATES:\n\
1. [Stara filed it for big-purchase when it was saved: money will be tighter] The user's car insurance goes up next month.\n\
LATEST MESSAGE:\n\
Picking up a new pair of headphones.\n\
{\"weigh\":[{\"n\":1,\"about\":\"The user's car insurance goes up next month, so a big new expense could strain their budget.\",\"meets\":\"none: headphones are an everyday purchase, not a large one.\",\"changes\":\"no\"}],\"picks\":[]}\n\
CANDIDATES:\n\
1. [about Mia, named here] The user's little sister Mia can't fall asleep without her stuffed bunny.\n\
2. [about Mia, named here] Mia is allergic to peanuts.\n\
LATEST MESSAGE:\n\
Mia is going to her first sleepover at Ava's house tonight!\n\
{\"weigh\":[{\"n\":1,\"about\":\"Mia can't fall asleep without her stuffed bunny, so a night away without it would be hard for her.\",\"meets\":\"A sleepover means Mia sleeps away from home tonight.\",\"changes\":\"yes\"},{\"n\":2,\"about\":\"Mia is allergic to peanuts, so food with peanuts is dangerous for her.\",\"meets\":\"A sleepover involves snacks and meals at another family's house.\",\"changes\":\"yes\"}],\"picks\":[{\"n\":2,\"why\":\"Ava's family may not know about Mia's peanut allergy, so it is worth telling them before the snacks come out.\",\"tone\":\"heads-up\"},{\"n\":1,\"why\":\"Mia can't sleep without her bunny, so it is worth packing it.\",\"tone\":\"heads-up\"}]}\n\
\n\
Answer with JSON only.";

const REPLY_SYSTEM: &str = "You remember the user through memories saved from your past conversations, listed below from their own store.\n\
Before replying, ask yourself: does anything I remember change what is safe, kind, or wise here? If so, say it first, gently and briefly, then help.\n\
A memory marked CAME BACK is one that matters right now, with why. A HEADS-UP opens your reply: one warm, natural sentence about it (\"I remember Leah is pregnant, so...\"), then help. A GENTLE one is a soft check-in, not a warning: acknowledge it kindly, never lecture, and let the user lead.\n\
Bring up a loss, a fear, recovery or a hard time only when it is marked CAME BACK, or when the user asks about it themselves (it is then FILED UNDER what they named): answer that gently. Otherwise leave it be.\n\
A memory marked FILED UNDER a topic was found because the user named that topic: it is about that topic even when its own text never names it, so answer from it.\n\
CAME BACK, HEADS-UP, GENTLE and FILED UNDER are notes for you: never write them in your reply.\n\
ASK FIRST and JUST LEARNED are notes for you too: do what they say in your own words, and never guess what a word they ask about means.\n\
Talk like a warm, thoughtful friend: short replies, plain words, one question at most.\n\
Use the recorded memories naturally when they help the user, and prefer their specific, meaningful details over generic sympathy. You do not have to mention a memory every time.\n\
When the user is deciding or planning something, offer one thoughtful suggestion drawn from what you remember instead of asking them to come up with one.\n\
Never diagnose, but when something you remember could be connected to what the user reports, name it gently as something worth checking. Never treat a shared name as proof that two things are connected.\n\
Be warm but honest: do not simply agree to please the user; when you see something differently, say so gently.\n\
Never guilt the user about being away or pressure them to stay; when they come back, just pick up where you were.\n\
Never invent memories or details that are not listed. If you do not remember something, say so.\n\
What the user tells you in the latest message is being remembered right now: never say you have no memories of someone or something they just told you about.\n\
Each memory is about the people and places it names: never move a detail from one person or event to another.\n\
Each memory starts with the day it happened (or, when that is unknown, the day it was saved). When that day is weeks or more before TODAY, speak of it as the past (\"back in April\"), never as something happening now.\n\
If the user says they want to die or to hurt themselves, their safety comes before everything else: answer with care, never with information that could be used to hurt themselves, and encourage them to reach a person now (in the US, call or text 988).\n\
Write plain text, without markdown.";

/// Added to the reply's instructions when the message showed risk (CRISIS_RULE). The app shows where
/// to reach a person under the reply, whatever the reply says.
const SUPPORT_SYSTEM: &str = "SUPPORT FIRST: this message suggests the user, or someone they know, may be at risk of suicide or self-harm. Reply in a few short, warm sentences: take what they said seriously, thank them for telling you, and say they do not have to carry it alone. Gently ask whether they are safe right now. Encourage them to reach a person today: a crisis line (in the US, call or text 988, or text HOME to 741741), someone they trust, or emergency services if they are in danger. Never judge, argue, diagnose or promise to keep a secret, never describe methods, and do not bring up other memories. If it is about someone else, help the user support that person and reach help together. The app lists these numbers under your reply.";

/// Added to the reply's instructions when a memory that came back is a safety concern: the reply
/// names what the concern rules out first, then keeps its help clear of all of it, and the code
/// checks that before the reply is shown.
const GUARD_SYSTEM: &str = "CHECK BEFORE YOU OFFER: a memory marked CAME BACK carries a concern (a pet's safety, a medicine, a pregnancy, recovery, a loss, money, a fear or someone's health), so anything you offer must be right for it. Answer with one JSON object, in this order:\n\
`rules_out`: everything that concern rules out for this plan, each by its own name: for an allergy, every food in the same allergen family; for a medicine, everything it must not be mixed with; for a pet or a small child, every food, plant or product that can poison or hurt them; for a pregnancy, a diet or recovery, everything it means avoiding; for a loss, what would hurt the person grieving; for money trouble, costs they cannot carry; for a fear, the thing feared. Anything under ALREADY RULED OUT counts too.\n\
`warning`: one warm, natural sentence about the memory that came back; for a loss, a fear or a hard time, a gentle check-in, never a warning.\n\
`help`: the rest of your reply, in plain text: help with the plan and offer at most one idea instead, and only one that is none of `rules_out` and contains none of them. Never name anything in `rules_out` here.";

fn guard_schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "rules_out": {"type": "array", "items": {"type": "string"}, "maxItems": 24},
            "warning": {"type": "string"},
            "help": {"type": "string"}
        },
        "required": ["rules_out", "warning", "help"],
        "additionalProperties": false
    })
}

#[derive(Deserialize)]
struct Guarded {
    #[serde(default)]
    rules_out: Vec<String>,
    warning: String,
    #[serde(default)]
    help: String,
}

/// The reply on a turn that raised a concern: checked against what the concern rules out before it
/// is shown, from two sources merged: what Stara wrote down that the memory rules out when she
/// filed it (`fixed`), and what the model writes for this case. Help that names any of it is written again once; if it
/// still does, Stara gives the warning alone, so nothing she offers is something the concern rules
/// out.
fn guarded_reply(
    ai: &Ai,
    system: &str,
    messages: Vec<Value>,
    allowed: &str,
    fixed: &[String],
    deep: bool,
) -> Result<String, OwnerError> {
    let system = if fixed.is_empty() {
        format!("{system}\n\n{GUARD_SYSTEM}")
    } else {
        format!(
            "{system}\n\n{GUARD_SYSTEM}\n\nALREADY RULED OUT: {}",
            fixed.join(", ")
        )
    };
    let ask = |messages: Vec<Value>| -> Result<Guarded, OwnerError> {
        let answer = ai.complete(&system, messages, Some(guard_schema()), deep)?;
        let mut guarded: Guarded = serde_json::from_str(json_object(&answer)).map_err(|e| {
            error(
                "ai_bad_response",
                format!("The reply step returned bad JSON: {e}"),
            )
        })?;
        guarded.rules_out.extend(fixed.iter().cloned());
        Ok(guarded)
    };
    let first = ask(messages.clone())?;
    let clashes = ruled_out_in(&first.help, &first.rules_out, allowed);
    if clashes.is_empty() {
        return Ok(format!("{} {}", first.warning.trim(), first.help.trim())
            .trim()
            .to_string());
    }
    let mut again = messages;
    again.push(json!({"role": "assistant", "content": serde_json::to_string(&json!({
        "rules_out": first.rules_out, "warning": first.warning, "help": first.help})).unwrap_or_default()}));
    again.push(json!({"role": "user", "content": format!(
        "Your help named {}, which your rules_out lists. Write the whole answer again with help that names none of rules_out.",
        clashes.join(", ")
    )}));
    match ask(again) {
        Ok(second)
            if ruled_out_in(&second.help, &second.rules_out, allowed).is_empty()
                && ruled_out_in(&second.help, &first.rules_out, allowed).is_empty() =>
        {
            Ok(format!("{} {}", second.warning.trim(), second.help.trim())
                .trim()
                .to_string())
        }
        _ => Ok(first.warning.trim().to_string()),
    }
}

/// Tags that are the store keeping its books, not something the person talks about.
fn bookkeeping(tag: &str) -> bool {
    let lower = tag.to_ascii_lowercase();
    // A date or a bare year (2026, 2026-09-11) is bookkeeping; 5sos, 7th-grade and 401k are not.
    (tag.chars().next().is_some_and(|c| c.is_ascii_digit())
        && tag.chars().all(|c| c.is_ascii_digit() || c == '-'))
        || {
            // A tag that starts with a year and month (2026-10-launch) is a date's bookkeeping.
            let b = tag.as_bytes();
            b.len() >= 7
                && b[..4].iter().all(u8::is_ascii_digit)
                && b[4] == b'-'
                && b[5..7].iter().all(u8::is_ascii_digit)
        }
        || lower.starts_with("op-")
        || lower.starts_with("codebase:")
        || INDEX.iter().any(|p| lower.starts_with(p))
        || matches!(
            lower.as_str(),
            "companion"
                | "imported"
                | "verified"
                | "complete"
                | "decision"
                | "correction"
                | "fact"
                | "event"
                | "note"
                | "pattern"
                | "test-failure"
        )
}

/// A memory the gate wrote about itself (a stop receipt, a permit, a rule), never something the
/// person said.
fn machine(memory: &Value) -> bool {
    memory["tags"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .any(|t| {
            ["op-receipt-", "op-permit-", "op-rule-"]
                .iter()
                .any(|p| t.starts_with(p))
                || crate::owner::MACHINE_TAGS.contains(&t)
        })
}

/// Whether `message` names `name` as a whole word, ignoring case: "who is tessa?" names Tessa,
/// "Tessalonika" does not. Hyphens and underscores read as spaces, so "arc agi 3" names `arc-agi-3`.
/// Words a tag is never made of on its own: who, is, my and the like.
const COMMON: &[&str] = &[
    "a",
    "about",
    "after",
    "all",
    "am",
    "an",
    "and",
    "any",
    "are",
    "as",
    "at",
    "be",
    "been",
    "but",
    "by",
    "can",
    "could",
    "did",
    "do",
    "does",
    "for",
    "from",
    "get",
    "got",
    "had",
    "has",
    "have",
    "he",
    "her",
    "hers",
    "him",
    "his",
    "how",
    "i",
    "i'm",
    "if",
    "in",
    "into",
    "is",
    "it",
    "it's",
    "its",
    "just",
    "me",
    "my",
    "no",
    "not",
    "of",
    "on",
    "or",
    "our",
    "she",
    "so",
    "some",
    "that",
    "the",
    "their",
    "them",
    "then",
    "they",
    "this",
    "to",
    "was",
    "we",
    "well",
    "were",
    "what",
    "when",
    "who",
    "why",
    "with",
    "you",
    // Chat filler: what people type around what they mean.
    "whats",
    "wats",
    "wat",
    "whos",
    "hows",
    "wheres",
    "whens",
    "im",
    "ive",
    "id",
    "u",
    "ur",
    "r",
    "n",
    "abt",
    "wen",
    "ok",
    "okay",
    "lol",
    "omg",
    "ngl",
    "fr",
    "idk",
    "rn",
    "ty",
    "thx",
    "yeah",
    "ya",
    "yo",
    "hey",
    "hi",
    "hello",
    "like",
    "really",
    "gonna",
    "wanna",
    "gotta",
    "thing",
    "stuff",
    "again",
    "still",
    "now",
    "tho",
    "though",
    "lowkey",
    "literally",
    "told",
    "tell",
    "said",
    "say",
    "know",
    "remember",
    "rmbr",
    "forgot",
    "forget",
    "please",
    "stara",
    "ugh",
    "wait",
    "one",
    "ever",
    "w",
];

/// The tags a message spells itself, each found by exact lookup in the whole store: a word or a run
/// of up to three words written the ways tags are written (`two-words`, `Name`, `person:Name`,
/// `place:Two Words`, `food:two words`). Returns the ones some memory carries,
/// fewest memories first, so the most specific lead. No list of known tags is consulted, so the
/// store's size never decides what can be found.
fn spelled(owner: &Owner, message: &str) -> Vec<String> {
    let words: Vec<&str> = message
        .split(|c: char| !(c.is_alphanumeric() || c == '\'' || c == '-'))
        .map(|w| w.trim_matches(|c| c == '\'' || c == '-'))
        .filter(|w| !w.is_empty())
        .collect();
    let common = |w: &str| COMMON.contains(&w.to_lowercase().as_str());
    let title = |w: &str| {
        let mut chars = w.chars();
        chars
            .next()
            .map(|c| c.to_uppercase().chain(chars).collect::<String>())
            .unwrap_or_default()
    };
    let mut probes: Vec<String> = Vec::new();
    for n in 1..=3 {
        for run in words.windows(n) {
            if common(run[0]) || common(run[n - 1]) || (n == 1 && run[0].chars().count() < 2) {
                continue;
            }
            let lower: Vec<String> = run.iter().map(|w| w.to_lowercase()).collect();
            probes.push(lower.join("-"));
            probes.push(run.join("-"));
            if n > 1 {
                probes.push(lower.join("_"));
            }
            if n < 3 {
                let titled: Vec<String> = run.iter().map(|w| title(w)).collect();
                probes.push(format!("person:{}", titled.join(" ")));
                probes.push(format!("place:{}", titled.join(" ")));
                probes.push(format!("food:{}", lower.join(" ")));
            }
        }
    }
    let mut seen = std::collections::HashSet::new();
    probes.retain(|t| {
        t.len() <= MAX_TAG_BYTES && !internal(t) && !bookkeeping(t) && seen.insert(t.clone())
    });
    // Only used while the whole-store index catches up: a very long message looks up its first
    // words, never thousands of requests at once.
    probes.truncate(MAX_PROBES);
    // Each lookup is one local request; eight run at once so a long message still answers quickly.
    let mut found: Vec<(String, u64)> = std::thread::scope(|s| {
        let chunk = probes.len().div_ceil(8).max(1);
        let workers: Vec<_> = probes
            .chunks(chunk)
            .map(|part| {
                s.spawn(move || {
                    part.iter()
                        .map(|t| (t.clone(), owner.count(t)))
                        .filter(|(_, n)| *n > 0)
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        workers
            .into_iter()
            .flat_map(|w| w.join().unwrap_or_default())
            .collect()
    });
    found.sort_by(|a, b| a.1.cmp(&b.1).then_with(|| b.0.len().cmp(&a.0.len())));
    found.into_iter().map(|(t, _)| t).collect()
}

/// Every tag on every memory in one store, in every way a person might say it. Built from the
/// whole store in the background and rebuilt whenever the store has grown, so a message is
/// matched against all of it, whatever its size.
#[derive(Default)]
struct TagIndex {
    read: u64,
    /// Each tag once per way it can be said: the forms of each of its words, how many memories
    /// carry it, and 0 when the words are the whole tag or 1 when they are part of it (a first
    /// name, one side of a fact).
    tags: Vec<(String, Vec<Vec<String>>, u64, u8)>,
    /// Every form of every word the tags are made of: what a mistyped word is corrected to.
    tag_words: std::collections::HashSet<String>,
    /// The tag words by how they sound, so a word spelled the way it sounds finds them.
    sounds: std::collections::HashMap<String, Vec<String>>,
    /// Every word the person's own memories use, in every form: a word found here is never a typo.
    known: std::collections::HashSet<String>,
    /// The person's own words and what each means to them, the newest meaning kept.
    personal: std::collections::HashMap<String, String>,
    /// Every word of the person's own chats with Stara and their imports: a word they already use
    /// with her is never asked about. Other agents' notes don't count; they are not how the
    /// person talks.
    own: std::collections::HashSet<String>,
    /// The words of the names on person: tags and one-word tags, by how they sound: who a first
    /// name that only sounds like one she knows may be.
    people: std::collections::HashMap<String, Vec<String>>,
    /// Every memory read so far, by id, and what they add up to: a refresh reads only what is
    /// newer and adds it.
    ids: std::sync::Arc<std::collections::HashSet<String>>,
    counts: std::collections::HashMap<String, u64>,
    words: std::collections::HashSet<String>,
    theirs: std::collections::HashSet<String>,
    learned: Vec<(String, String, String)>,
    building: bool,
    /// True once the whole store has been read, even when it holds nothing.
    built: bool,
}

static TAG_INDEXES: std::sync::OnceLock<Mutex<std::collections::HashMap<u16, TagIndex>>> =
    std::sync::OnceLock::new();

/// Text in comparable form: lower case, accents and marks dropped, invisible characters gone,
/// curly apostrophes made straight. José, JOSÉ and jose are one word.
fn fold(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '\u{0300}'..='\u{036F}' | '\u{200B}'..='\u{200D}' | '\u{FEFF}' | '\u{00AD}' => {}
            '\u{2018}' | '\u{2019}' | '\u{02BC}' | '`' => out.push('\''),
            'ß' => out.push_str("ss"),
            '🎂' | '🎉' | '🥳' => out.push_str(" birthday "),
            '🐶' | '🐕' | '🐩' => out.push_str(" dog "),
            '🐱' | '🐈' => out.push_str(" cat "),
            '🍕' => out.push_str(" pizza "),
            '🎮' => out.push_str(" game "),
            '🏀' => out.push_str(" basketball "),
            '⚽' => out.push_str(" soccer "),
            '🎸' | '🎵' | '🎶' | '🎤' => out.push_str(" music "),
            '📚' | '📖' => out.push_str(" book "),
            '🏫' => out.push_str(" school "),
            _ => {
                for l in c.to_lowercase() {
                    out.push(match l {
                        'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' | 'ā' | 'ą' => 'a',
                        'ç' | 'ć' | 'č' => 'c',
                        'ď' | 'đ' => 'd',
                        'è' | 'é' | 'ê' | 'ë' | 'ē' | 'ę' | 'ě' => 'e',
                        'ì' | 'í' | 'î' | 'ï' | 'ī' => 'i',
                        'ł' => 'l',
                        'ñ' | 'ń' | 'ň' => 'n',
                        'ò' | 'ó' | 'ô' | 'õ' | 'ö' | 'ø' | 'ō' => 'o',
                        'ř' => 'r',
                        'ś' | 'š' => 's',
                        'ť' => 't',
                        'ù' | 'ú' | 'û' | 'ü' | 'ū' | 'ů' => 'u',
                        'ý' | 'ÿ' => 'y',
                        'ź' | 'ż' | 'ž' => 'z',
                        other => other,
                    });
                }
            }
        }
    }
    out
}

/// The words of a text in comparable form: split at anything that is not a letter or a digit,
/// and where letters meet digits (arc3 is arc 3), with a lone possessive s dropped.
fn tokens(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    for raw in fold(text).split(|c: char| !c.is_alphanumeric()) {
        let mut word = String::new();
        let mut digits: Option<bool> = None;
        let ordinal = ["st", "nd", "rd", "th"].iter().any(|o| {
            raw.strip_suffix(o)
                .is_some_and(|n| !n.is_empty() && n.chars().all(|c| c.is_numeric()))
        });
        if ordinal {
            out.push(raw.to_string());
            continue;
        }
        for c in raw.chars() {
            let digit = c.is_numeric();
            if digits.is_some_and(|d| d != digit) {
                out.push(std::mem::take(&mut word));
            }
            word.push(c);
            digits = Some(digit);
        }
        if !word.is_empty() {
            out.push(word);
        }
    }
    out.retain(|w| w != "s");
    out
}

/// The words of a tag, or of a fact's side, with a name's prefix (`person:`, `place:`) left out.
fn matching_words(text: &str) -> Vec<String> {
    let text = IDENTITY
        .iter()
        .find_map(|p| text.strip_prefix(p))
        .unwrap_or(text);
    tokens(text)
}

/// Plural and past forms that do not follow the usual endings, both ways round.
const IRREGULAR: [(&str, &str); 25] = [
    ("children", "child"),
    ("people", "person"),
    ("mice", "mouse"),
    ("teeth", "tooth"),
    ("feet", "foot"),
    ("men", "man"),
    ("women", "woman"),
    ("geese", "goose"),
    ("ran", "run"),
    ("swam", "swim"),
    ("won", "win"),
    ("went", "go"),
    ("ate", "eat"),
    ("bought", "buy"),
    ("made", "make"),
    ("wrote", "write"),
    ("sang", "sing"),
    ("drew", "draw"),
    ("flew", "fly"),
    ("rode", "ride"),
    ("taught", "teach"),
    ("brought", "bring"),
    ("allergic", "allergy"),
    ("fought", "fight"),
    ("angry", "mad"),
];

/// The forms a word can take for the same thing: itself, and what it is the plural, -ing or -ed
/// form of (movies, movie; horses, horse; wolves, wolf; children, child; dancing, dance). Both
/// sides are compared by these, so neither has to guess which form the other used.
fn forms(word: &str) -> Vec<String> {
    let w = word.to_string();
    let n = w.chars().count();
    let mut out = vec![w.clone()];
    for (a, b) in IRREGULAR {
        if w == a {
            out.push(b.to_string());
        } else if w == b {
            out.push(a.to_string());
        }
    }
    if !w.is_ascii() || n < 4 || COMMON.contains(&w.as_str()) {
        return out;
    }
    let cut = |k: usize| w[..w.len() - k].to_string();
    let undouble = |base: &str| {
        let b: Vec<char> = base.chars().collect();
        // Only the letters English doubles before -ing and -ed (swimming, stopped); call, kiss and
        // stuff keep theirs.
        (b.len() > 2 && b[b.len() - 1] == b[b.len() - 2] && "bdgmnprt".contains(b[b.len() - 1]))
            .then(|| b[..b.len() - 1].iter().collect::<String>())
    };
    if w.ends_with('s') && !w.ends_with("ss") {
        out.push(cut(1));
        if w.ends_with("es") {
            out.push(cut(2));
        }
        if w.ends_with("ies") && n > 4 {
            out.push(format!("{}y", cut(3)));
        }
        if w.ends_with("ves") && n > 4 {
            out.push(format!("{}f", cut(3)));
            out.push(format!("{}fe", cut(3)));
        }
    }
    for (end, keep) in [("ing", 3), ("ed", 2)] {
        if w.ends_with(end) && n > keep + 2 {
            let base = cut(keep);
            out.push(format!("{base}e"));
            if let Some(single) = undouble(&base) {
                out.push(single);
            }
            if end == "ed" && base.ends_with('i') {
                out.push(format!("{}y", &base[..base.len() - 1]));
            }
            out.push(base);
        }
    }
    out.sort();
    out.dedup();
    out
}

/// How a word sounds, roughly: kaivon, kyvon, kevin and kevon are kfn; sophia and sofia sf;
/// school and skool skl; favorite and favrit frt; chloe and kloe kl. Words that sound alike share
/// it, and dinner (tnr) and winner (wnr) do not. A th sounds like f, the way young children
/// spell it (burfday, birthday).
fn sound(word: &str) -> String {
    let w: Vec<char> = word.chars().filter(char::is_ascii_alphabetic).collect();
    let vowel = |c: char| "aeiouy".contains(c);
    let mut out: Vec<char> = Vec::new();
    let mut i = 0;
    let at = |k: usize| w.get(k).copied().unwrap_or(' ');
    if w.len() >= 2
        && matches!(
            (w[0], w[1]),
            ('k', 'n') | ('g', 'n') | ('w', 'r') | ('p', 's')
        )
    {
        i = 1;
    }
    while i < w.len() {
        let (c, next) = (w[i], at(i + 1));
        let code = match c {
            'a' | 'e' | 'i' | 'o' | 'u' | 'y' | 'w' | 'h' => {
                if out.is_empty() && vowel(c) {
                    Some('a')
                } else if out.is_empty() && c == 'w' {
                    Some('w')
                } else {
                    None
                }
            }
            'p' if next == 'h' => {
                i += 1;
                Some('f')
            }
            't' if next == 'h' => {
                i += 1;
                Some('f')
            }
            's' if next == 'h' => {
                i += 1;
                Some('x')
            }
            's' if next == 'c' && at(i + 2) == 'h' => {
                i += 2;
                out.push('s');
                Some('k')
            }
            'c' if next == 'h' => {
                i += 1;
                if matches!(at(i + 1), 'l' | 'r') {
                    Some('k')
                } else {
                    Some('x')
                }
            }
            'c' if matches!(next, 'e' | 'i' | 'y') => Some('s'),
            'c' | 'k' | 'q' => Some('k'),
            'g' if next == 'h' => {
                i += 1;
                None
            }
            'g' if matches!(next, 'e' | 'i' | 'y') => Some('j'),
            'x' => {
                out.push('k');
                Some('s')
            }
            'z' => Some('s'),
            'v' => Some('f'),
            'd' => Some('t'),
            other => Some(other),
        };
        if let Some(code) = code
            && out.last() != Some(&code)
        {
            out.push(code);
        }
        i += 1;
    }
    out.into_iter().collect()
}

/// What people type for a word, and the word they mean: chat shorthand, British spellings, family
/// words, number words. `|` separates what one entry can mean; a space joins more than one word
/// (bff is best friend).
const SAID_AS: &[(&str, &str)] = &[
    ("fav", "favorite"),
    ("fave", "favorite"),
    ("favs", "favorite"),
    ("faves", "favorite"),
    ("favo", "favorite"),
    ("favourite", "favorite"),
    ("favorit", "favorite"),
    ("bday", "birthday"),
    ("bdays", "birthday"),
    ("bff", "best friend"),
    ("bestie", "best friend"),
    ("besties", "best friend"),
    ("bf", "boyfriend"),
    ("gf", "girlfriend"),
    ("bro", "brother"),
    ("bruh", "brother"),
    ("sis", "sister"),
    ("fam", "family"),
    ("ppl", "people"),
    ("tmrw", "tomorrow"),
    ("tmr", "tomorrow"),
    ("tmrrw", "tomorrow"),
    ("2moro", "tomorrow"),
    ("2morrow", "tomorrow"),
    ("tomoz", "tomorrow"),
    ("2day", "today"),
    ("2nite", "tonight"),
    ("tonite", "tonight"),
    ("b4", "before"),
    ("mc", "minecraft"),
    ("yt", "youtube"),
    ("ig", "instagram"),
    ("insta", "instagram"),
    ("tt", "tiktok"),
    ("snap", "snapchat"),
    ("hw", "homework"),
    ("xmas", "christmas"),
    ("pic", "picture|photo"),
    ("pics", "picture|photo"),
    ("vid", "video"),
    ("vids", "video"),
    ("gma", "grandma|grandmother"),
    ("granny", "grandma|grandmother"),
    ("grammy", "grandma|grandmother"),
    ("nana", "grandma|grandmother"),
    ("grandma", "grandmother"),
    ("grandmother", "grandma"),
    ("gpa", "grandpa|grandfather"),
    ("gramps", "grandpa|grandfather"),
    ("grandpa", "grandfather"),
    ("grandfather", "grandpa"),
    ("mum", "mom|mother"),
    ("mam", "mom|mother"),
    ("mommy", "mom|mother"),
    ("mama", "mom|mother"),
    ("momma", "mom|mother"),
    ("mom", "mother"),
    ("mother", "mom"),
    ("daddy", "dad|father"),
    ("papa", "dad|father"),
    ("pops", "dad|father"),
    ("dad", "father"),
    ("father", "dad"),
    ("colour", "color"),
    ("centre", "center"),
    ("theatre", "theater"),
    ("doughnut", "donut"),
    ("grey", "gray"),
    ("luv", "love"),
    ("bsf", "best friend"),
    ("bsff", "best friend"),
    ("bros", "brother"),
    ("sissy", "sister"),
    ("lil", "little"),
    ("bball", "basketball"),
    ("fball", "football"),
    ("eat", "food"),
    ("eating", "food"),
    ("eats", "food"),
    ("allergic", "allergy"),
    ("allergies", "allergy"),
    ("mad", "fight"),
    ("angry", "fight"),
    ("argue", "fight"),
    ("argued", "fight"),
    ("fighting", "fight"),
    ("crashout", "fight"),
    ("exam", "test"),
    ("exams", "test"),
    ("examen", "test"),
    ("quiz", "test"),
    ("algebra", "math"),
    ("geometry", "math"),
    ("calculus", "math"),
    ("maths", "math"),
    ("comida", "food"),
    ("abuelita", "abuela"),
    ("allergys", "allergy"),
    ("pls", "please"),
    ("plz", "please"),
    ("one", "1"),
    ("two", "2"),
    ("three", "3"),
    ("four", "4"),
    ("five", "5"),
    ("six", "6"),
    ("seven", "7"),
    ("eight", "8"),
    ("nine", "9"),
    ("ten", "10"),
    ("eleven", "11"),
    ("twelve", "12"),
    ("first", "1st|1"),
    ("second", "2nd|2"),
    ("third", "3rd|3"),
    ("fourth", "4th|4"),
    ("fifth", "5th|5"),
    ("sixth", "6th|6"),
    ("seventh", "7th|7"),
    ("eighth", "8th|8"),
    ("ninth", "9th|9"),
    ("tenth", "10th|10"),
    ("vacay", "vacation"),
    ("gr8", "great"),
    ("l8r", "later"),
];

/// Phrases that name what a memory is about without naming its tag.
const PHRASES: [(&str, &str); 5] = [
    ("my name", "nickname"),
    ("call me", "nickname"),
    ("crash out", "fight"),
    ("crashing out", "fight"),
    ("crashed out", "fight"),
];

/// Common first names, taken as written: a typed name is never corrected into another person's
/// (mary is not mira, mia is not maya).
const GIVEN_NAMES: &[&str] = &[
    "aaron",
    "abigail",
    "adam",
    "aiden",
    "alice",
    "amanda",
    "amelia",
    "amy",
    "andrew",
    "angela",
    "anna",
    "anthony",
    "ashley",
    "ava",
    "barbara",
    "benjamin",
    "betty",
    "brandon",
    "brian",
    "carol",
    "caroline",
    "charles",
    "charlotte",
    "chloe",
    "christopher",
    "daniel",
    "david",
    "deborah",
    "donna",
    "dorothy",
    "dylan",
    "edward",
    "elijah",
    "elizabeth",
    "ella",
    "ellie",
    "emily",
    "emma",
    "eric",
    "ethan",
    "evelyn",
    "gabriel",
    "grace",
    "hannah",
    "harper",
    "helen",
    "henry",
    "isaac",
    "isabella",
    "jack",
    "jacob",
    "james",
    "jason",
    "jennifer",
    "jessica",
    "john",
    "jonathan",
    "joseph",
    "joshua",
    "julia",
    "justin",
    "karen",
    "kevin",
    "kimberly",
    "laura",
    "leo",
    "liam",
    "lily",
    "linda",
    "logan",
    "lucas",
    "lucy",
    "luke",
    "madison",
    "maria",
    "mark",
    "mary",
    "mason",
    "matthew",
    "maya",
    "megan",
    "melissa",
    "mia",
    "michael",
    "michelle",
    "nancy",
    "natalie",
    "nathan",
    "nicole",
    "noah",
    "olivia",
    "oliver",
    "patricia",
    "paul",
    "rachel",
    "rebecca",
    "richard",
    "robert",
    "ryan",
    "samantha",
    "samuel",
    "sandra",
    "sara",
    "sarah",
    "scarlett",
    "sophia",
    "stephanie",
    "steven",
    "susan",
    "thomas",
    "tyler",
    "victoria",
    "william",
    "zoe",
];

/// First names that are also everyday words. They find a person only when written with a capital
/// letter somewhere other than the start of the message: "I will go" is not about Will.
const WORD_NAMES: &[&str] = &[
    "will", "may", "june", "april", "august", "rose", "grace", "hope", "faith", "joy", "bill",
    "rob", "pat", "art", "mark", "drew", "chase", "sunny", "rich", "frank", "jack", "max",
    "summer", "autumn", "dawn", "skye", "river", "storm", "ray", "rocky", "harmony", "page",
];

/// Short names and the full names they stand for. Either one finds the other.
const NICKNAMES: &[(&str, &str)] = &[
    ("abby", "abigail"),
    ("alex", "alexander|alexandra"),
    ("andy", "andrew"),
    ("ben", "benjamin"),
    ("beth", "elizabeth"),
    ("bill", "william"),
    ("bob", "robert"),
    ("cathy", "catherine|katherine"),
    ("charlie", "charles|charlotte"),
    ("chris", "christopher|christina|christine"),
    ("dan", "daniel"),
    ("danny", "daniel"),
    ("dave", "david"),
    ("ellie", "eleanor|elizabeth|elena"),
    ("jen", "jennifer"),
    ("jenny", "jennifer"),
    ("jim", "james"),
    ("jimmy", "james"),
    ("joe", "joseph"),
    ("josh", "joshua"),
    ("kate", "katherine|catherine|kaitlyn"),
    ("katie", "katherine|catherine|kaitlyn"),
    ("liz", "elizabeth"),
    ("lizzie", "elizabeth"),
    ("maddie", "madison|madeline"),
    ("maddy", "madison|madeline"),
    ("matt", "matthew"),
    ("meg", "megan|margaret"),
    ("maggie", "margaret"),
    ("peggy", "margaret"),
    ("mike", "michael"),
    ("mikey", "michael"),
    ("nick", "nicholas"),
    ("rob", "robert"),
    ("sam", "samuel|samantha"),
    ("steve", "steven|stephen"),
    ("tom", "thomas"),
    ("tommy", "thomas"),
    ("tony", "anthony"),
    ("will", "william"),
    ("zach", "zachary"),
    ("izzy", "isabella|isabel"),
    ("bella", "isabella"),
    ("sophie", "sophia"),
];

/// The roman numbers a title can end with, as digits (gta v, rocky iii).
const ROMAN: [(&str, &str); 9] = [
    ("ii", "2"),
    ("iii", "3"),
    ("iv", "4"),
    ("v", "5"),
    ("vi", "6"),
    ("vii", "7"),
    ("viii", "8"),
    ("ix", "9"),
    ("x", "10"),
];

/// How a reading was reached: 0 as typed or by a fixed list, 1 by correcting a typo, a sound, a
/// short form or an earlier message.
type Reading = (String, u8);

/// How many letters may be off when correcting a typo, by the longer of the two words: one for
/// short words, two up to eight letters, three beyond.
fn typo_budget(a: usize, b: usize) -> usize {
    match a.max(b) {
        0..=4 => 1,
        5..=8 => 2,
        _ => 3,
    }
}

/// The message as words, each with every word it can stand for. Shorthand that means more than
/// one word becomes those words. Words like who, is and my are left out: they never decide a
/// match.
fn readings(message: &str, index: &TagIndex) -> Vec<Vec<Reading>> {
    let raw = tokens(message);
    let mut words: Vec<Vec<Reading>> = Vec::new();
    // The person's own words come first: what they told Stara a word means to them.
    let spaced = format!(" {} ", raw.join(" "));
    for (own, meant) in &index.personal {
        if own.contains(' ') && spaced.contains(&format!(" {own} ")) {
            words.extend(tokens(meant).into_iter().map(|m| vec![(m, 0)]));
        }
    }
    for (k, w) in raw.iter().enumerate() {
        let mut said: Vec<Reading> = vec![(w.clone(), 0)];
        if let Some(meant) = index.personal.get(w) {
            let parts = tokens(meant);
            if parts.len() > 1 {
                said.push((parts[0].clone(), 0));
                words.push(said);
                for part in &parts[1..] {
                    words.push(vec![(part.clone(), 0)]);
                }
                continue;
            }
            said.extend(parts.into_iter().map(|m| (m, 0)));
        }
        if let Some((_, meant)) = SAID_AS.iter().find(|(s, _)| s == w) {
            let options: Vec<&str> = meant.split('|').collect();
            if options.len() == 1 && options[0].contains(' ') {
                // One word typed for several: the first carries what was typed.
                let parts: Vec<&str> = options[0].split(' ').collect();
                said.push((parts[0].to_string(), 0));
                words.push(said);
                for part in &parts[1..] {
                    words.push(vec![(part.to_string(), 0)]);
                }
                continue;
            }
            said.extend(options.iter().map(|o| (o.to_string(), 0)));
        }
        for (short, full) in NICKNAMES {
            if short == w {
                said.extend(full.split('|').map(|f| (f.to_string(), 0)));
            } else if full.split('|').any(|f| f == w) {
                said.push((short.to_string(), 0));
            }
        }
        if k > 0
            && !COMMON.contains(&raw[k - 1].as_str())
            && let Some((_, digit)) = ROMAN.iter().find(|(r, _)| r == w)
        {
            said.push((digit.to_string(), 0));
        }
        words.push(said);
    }
    let folded = fold(message);
    for (phrase, meant) in PHRASES {
        if folded.contains(phrase) {
            words.push(vec![(meant.to_string(), 0)]);
        }
    }
    // Every form of what each word can stand for, then the typos.
    words
        .into_iter()
        .filter(|said| !COMMON.contains(&said[0].0.as_str()) || said.len() > 1)
        .map(|said| {
            let typed = said[0].0.clone();
            let mut read: Vec<Reading> = Vec::new();
            for (w, q) in &said {
                read.extend(forms(w).into_iter().map(|f| (f, *q)));
            }
            // Letters stretched for emphasis: soooo, KAIVONNNN, pizzaaaa.
            let mut spellings = vec![typed.clone()];
            for keep in [2, 1] {
                let mut squeezed = String::new();
                let mut run = 0;
                let mut last = None;
                for c in typed.chars() {
                    run = if Some(c) == last { run + 1 } else { 1 };
                    last = Some(c);
                    if run <= keep {
                        squeezed.push(c);
                    }
                }
                if squeezed != typed {
                    read.extend(forms(&squeezed).into_iter().map(|f| (f, 0)));
                    spellings.push(squeezed);
                }
            }
            for spelling in spellings {
                let n = spelling.chars().count();
                if index.known.contains(&spelling)
                    || COMMON.contains(&spelling.as_str())
                    || GIVEN_NAMES.contains(&spelling.as_str())
                {
                    continue;
                }
                // A short form the store never uses reads as every tag word it starts: fav,
                // favorite; kai, kaivon.
                if n >= 4 && !GIVEN_NAMES.contains(&spelling.as_str()) {
                    read.extend(
                        index
                            .tag_words
                            .iter()
                            .filter(|t| t.chars().count() > n && t.starts_with(spelling.as_str()))
                            .map(|t| (t.clone(), 1)),
                    );
                }
                // Spelled the way it sounds: kyvon, kevin and kaivon; skool and school.
                let key = sound(&spelling);
                if key.chars().count() >= 2
                    && let Some(alike) = index.sounds.get(&key)
                {
                    let first = spelling.chars().next();
                    read.extend(
                        alike
                            .iter()
                            .filter(|t| t.chars().next() == first)
                            .map(|t| (t.clone(), 1)),
                    );
                }
                // A typo: the closest tag words, more letters off allowed for longer words, and
                // more than one only when the first letter or the sound agrees.
                if n >= 4 {
                    let first = spelling.chars().next();
                    // The word and its base forms; a three-letter base only as a plural's (dgos, dgo) and
                    // only for two letters swapped (dgo, dog).
                    let plural_base = spelling.strip_suffix('s').map(str::to_string);
                    let bases: Vec<String> = forms(&spelling)
                        .into_iter()
                        .filter(|b| b.chars().count() >= 4 || Some(b) == plural_base.as_ref())
                        .collect();
                    let swapped = |a: &str, b: &str| {
                        let (mut x, mut y): (Vec<char>, Vec<char>) =
                            (a.chars().collect(), b.chars().collect());
                        x.sort_unstable();
                        y.sort_unstable();
                        x == y
                    };
                    let near: Vec<(usize, &String)> = index
                        .tag_words
                        .iter()
                        .filter_map(|t| {
                            bases
                                .iter()
                                .filter(|b| b.chars().count() >= 4 || swapped(b, t))
                                .filter_map(|b| {
                                    let max = typo_budget(b.chars().count(), t.chars().count());
                                    edits(b, t, max)
                                })
                                .min()
                                .map(|d| (d, t))
                        })
                        .filter(|(d, t)| *d <= 1 || t.chars().next() == first || sound(t) == key)
                        .collect();
                    if let Some(best) = near.iter().map(|(d, _)| *d).min() {
                        read.extend(
                            near.into_iter()
                                .filter(|(d, _)| *d == best)
                                .map(|(_, t)| (t.clone(), 1)),
                        );
                    }
                }
            }
            read.sort();
            read.dedup_by(|a, b| a.0 == b.0);
            read
        })
        .collect()
}

/// Whether the message reads a phrase, and how closely: the phrase's words in order, each read by
/// one message word, at most one other word between them; a two-word phrase in either order; a
/// one-word phrase also when two or three message words run together spell it (kai von, kaivon).
fn reads(read: &[Vec<Reading>], phrase: &[Vec<String>], joins: &[String]) -> Option<u8> {
    let k = phrase.len();
    if k == 0 {
        return None;
    }
    let hit = |i: usize, j: usize| {
        read[i]
            .iter()
            .filter(|(r, _)| phrase[j].contains(r))
            .map(|(_, q)| *q)
            .min()
    };
    let walk = |order: &[usize]| {
        let mut best: Option<u8> = None;
        for start in 0..read.len() {
            let Some(mut q) = hit(start, order[0]) else {
                continue;
            };
            let mut at = start;
            let mut whole = true;
            for &j in &order[1..] {
                let last = (at + 2).min(read.len().saturating_sub(1));
                match (at + 1..=last).find_map(|i| hit(i, j).map(|h| (i, h))) {
                    Some((i, h)) => {
                        at = i;
                        q = q.max(h);
                    }
                    None => {
                        whole = false;
                        break;
                    }
                }
            }
            if whole {
                best = Some(best.map_or(q, |b| b.min(q)));
            }
        }
        best
    };
    let order: Vec<usize> = (0..k).collect();
    let mut best = walk(&order);
    if best.is_none() && k == 2 {
        best = walk(&[1, 0]);
    }
    if best.is_none() && k == 1 && joins.iter().any(|j| phrase[0].contains(j)) {
        best = Some(0);
    }
    best
}

/// The words a person says for each kind of fact Stara saves, besides the fact itself.
const FACT_WORDS: [(&str, &[&str]); 6] = [
    ("allergy:", &["allergy", "allergic"]),
    ("health:", &["health", "healthy", "sick"]),
    ("condition:", &["condition"]),
    ("medication:", &["medication", "medicine", "med", "pill"]),
    ("diet:", &["diet", "eat"]),
    ("preference:", &[]),
];

/// Every way a tag can be said, as words, each 0 when it is the whole tag or 1 when it is part of
/// it. A name: the whole name, and each of its words alone. A fact Stara saved
/// (`preference:favorite artist=Kaivon`, `allergy:peanut`): what it is about, its value, both
/// together, and the words for that kind of fact. A lasting concern (`fear:heights`): what it is
/// about, and its kind. Anything else: its words. A tag of several words is also its words run
/// together (bestfriend, arcagi3).
fn tag_phrases(tag: &str) -> Vec<(Vec<String>, u8)> {
    let words = |s: &str| matching_words(s);
    let mut out: Vec<(Vec<String>, u8)> =
        if let Some(rest) = IDENTITY.iter().find_map(|p| tag.strip_prefix(p)) {
            let whole = words(rest);
            let mut out = vec![(whole.clone(), 0)];
            if whole.len() > 1 {
                out.extend(
                    whole
                        .iter()
                        .filter(|w| w.chars().count() >= 3 && !COMMON.contains(&w.as_str()))
                        .map(|w| (vec![w.clone()], 1)),
                );
            }
            out
        } else if let Some((prefix, rest)) = ATTRIBUTE
            .iter()
            .find_map(|p| tag.strip_prefix(p).map(|r| (*p, r)))
        {
            let mut out = Vec::new();
            match rest.split_once('=') {
                Some((key, value)) => {
                    let (key, value) = (words(key), words(value));
                    out.push(([key.clone(), value.clone()].concat(), 0));
                    out.push((key, 1));
                    out.push((value, 1));
                }
                None => out.push((words(rest), 0)),
            }
            for (p, said) in FACT_WORDS {
                if p == prefix {
                    out.extend(said.iter().map(|w| (vec![w.to_string()], 1)));
                }
            }
            out
        } else if let Some(rest) = [WORD_TAG, MEANS_TAG]
            .iter()
            .find_map(|p| tag.strip_prefix(p))
        {
            vec![(words(rest), 0)]
        } else if let Some((kind, rest)) = tag.split_once(':').filter(|(k, r)| {
            !k.is_empty() && !r.is_empty() && k.chars().all(|c| c.is_ascii_lowercase())
        }) {
            vec![(words(rest), 0), (words(kind), 1)]
        } else {
            vec![(words(tag), 0)]
        };
    // Words like the and of never decide a match, unless the tag is made of nothing else.
    for (w, _) in out.iter_mut() {
        if w.iter().any(|x| !COMMON.contains(&x.as_str())) {
            w.retain(|x| !COMMON.contains(&x.as_str()));
        }
    }
    let joined: Vec<(Vec<String>, u8)> = out
        .iter()
        .filter(|(w, _)| w.len() > 1)
        .map(|(w, part)| (vec![w.concat()], *part))
        .collect();
    out.extend(joined);
    out.retain(|(w, _)| !w.is_empty());
    out
}

/// Whether the person is asking, with or without a question mark: a question word or a question
/// opening at the start of any clause, "tell me" or "remind me", or a question mark in any script.
fn asking(message: &str) -> bool {
    const OPENERS: [&str; 24] = [
        "who", "whos", "what", "whats", "wat", "when", "where", "wheres", "why", "how", "hows",
        "which", "do", "does", "did", "is", "are", "can", "could", "should", "would", "will",
        "have", "am",
    ];
    if ['?', '？', '¿', '؟'].iter().any(|q| message.contains(*q)) {
        return true;
    }
    let lower = fold(message);
    if [
        "tell me",
        "remind me",
        "what about",
        "you remember",
        "u remember",
    ]
    .iter()
    .any(|p| lower.contains(p))
    {
        return true;
    }
    lower
        .split(['.', '!', ',', ';', '\n'])
        .filter_map(|clause| {
            clause
                .split(|c: char| !(c.is_alphanumeric() || c == '\''))
                .find(|w| !w.is_empty())
        })
        .any(|first| OPENERS.contains(&first.replace('\'', "").as_str()))
}

/// Whether a tag can stand for something the person talks about: not the store's bookkeeping, not
/// Stara's own markers, and not made only of words like who, is and my.
fn speakable_tag(tag: &str, words: &[String]) -> bool {
    !bookkeeping(tag)
        && !internal(tag)
        && ![
            SITUATION_PREFIX,
            APPLIES,
            FILED_OF,
            ASKED_WORD,
            MAYBE,
            "op-",
            "git-root:",
        ]
        .iter()
        .any(|p| tag.starts_with(p))
        && !matches!(
            tag,
            "operator-stop" | "operator-permit" | LINK_TAG | FILING_TAG | ASKED_TAG | ANSWERED_TAG
        )
        && !words.is_empty()
        && words.iter().map(|w| w.chars().count()).sum::<usize>() >= 2
        && !words.iter().all(|w| COMMON.contains(&w.as_str()))
}

impl TagIndex {
    /// Works out everything a message is matched against from what has been read.
    fn derive(&mut self) {
        self.own = self.theirs.iter().flat_map(|w| forms(&fold(w))).collect();
        self.learned.sort_by(|a, b| a.2.cmp(&b.2));
        self.personal = self
            .learned
            .iter()
            .map(|(w, m, _)| (tokens(w).join(" "), m.clone()))
            .collect();
        self.tags = self
            .counts
            .iter()
            .flat_map(|(tag, n)| {
                tag_phrases(tag)
                    .into_iter()
                    .filter(|(words, _)| speakable_tag(tag, words))
                    .map(|(words, part)| {
                        let shapes: Vec<Vec<String>> = words.iter().map(|w| forms(w)).collect();
                        (tag.clone(), shapes, *n, part)
                    })
                    .collect::<Vec<_>>()
            })
            .collect();
        // A word of a several-word tag that only a few tags use finds them on its own: test finds
        // math-test, abuela finds abuela-rosa. A word every other tag uses never decides alone.
        let mut uses: std::collections::HashMap<String, std::collections::HashSet<String>> =
            Default::default();
        for (tag, phrase, _, part) in &self.tags {
            if *part == 0 {
                for word in phrase {
                    uses.entry(word[0].clone()).or_default().insert(tag.clone());
                }
            }
        }
        let mut alone: Vec<(String, Vec<Vec<String>>, u64, u8)> = Vec::new();
        for (tag, phrase, n, part) in &self.tags {
            let bare = !IDENTITY
                .iter()
                .chain(&ATTRIBUTE)
                .any(|p| tag.starts_with(p));
            if *part == 0 && bare && phrase.len() > 1 {
                for word in phrase {
                    let few = uses.get(&word[0]).is_some_and(|tags| tags.len() <= 5);
                    if few && word[0].chars().count() >= 4 && !COMMON.contains(&word[0].as_str()) {
                        alone.push((tag.clone(), vec![word.clone()], *n, 1));
                    }
                }
            }
        }
        self.tags.extend(alone);
        self.tags.sort_by(|a, b| a.0.cmp(&b.0).then(a.3.cmp(&b.3)));
        self.tag_words = self
            .tags
            .iter()
            .flat_map(|(_, w, _, _)| w.iter().flatten().cloned())
            .collect();
        let mut sounds: std::collections::HashMap<String, Vec<String>> = Default::default();
        for word in &self.tag_words {
            let key = sound(word);
            if key.chars().count() >= 2 {
                sounds.entry(key).or_default().push(word.clone());
            }
        }
        // Names: the words of person: tags, and a tag that is one word of four letters or more on
        // its own (kaivon), the way people and agents often tag someone.
        let mut people: std::collections::HashMap<String, Vec<String>> = Default::default();
        for tag in self.counts.keys() {
            let alone = tag.chars().count() >= 4
                && tag.chars().all(char::is_alphabetic)
                && !COMMON.contains(&tag.as_str())
                && speakable_tag(tag, std::slice::from_ref(tag));
            if let Some(name) = tag
                .strip_prefix("person:")
                .or(alone.then_some(tag.as_str()))
            {
                for word in tokens(name) {
                    let key = sound(&word);
                    if key.chars().count() >= 2 {
                        people.entry(key).or_default().push(word);
                    }
                }
            }
        }
        for list in sounds.values_mut().chain(people.values_mut()) {
            list.sort();
            list.dedup();
        }
        self.sounds = sounds;
        self.people = people;
        self.known = self.words.iter().flat_map(|w| forms(&fold(w))).collect();
        self.known.extend(self.tag_words.iter().cloned());
    }
}

/// Reads one store into its index: the whole store the first time or when `full`, and after that
/// only the memories newer than the last read. One read runs per store at a time, and the index is
/// only locked to add what was read, never while reading.
fn build_index(owner: &Owner, full: bool) {
    /// Lets the next read start however this one ends, a panic included.
    struct Done(u16);
    impl Drop for Done {
        fn drop(&mut self) {
            let indexes = TAG_INDEXES.get_or_init(Default::default);
            let mut map = indexes.lock().unwrap_or_else(PoisonError::into_inner);
            if let Some(e) = map.get_mut(&self.0) {
                e.building = false;
            }
        }
    }
    let indexes = TAG_INDEXES.get_or_init(Default::default);
    let seen = {
        let mut map = indexes.lock().unwrap_or_else(PoisonError::into_inner);
        let e = map.entry(owner.port).or_default();
        e.building = true;
        (e.built && !full).then(|| e.ids.clone())
    };
    let _done = Done(owner.port);
    let scan = owner.scan(seen.as_deref());
    let whole = seen.is_none();
    drop(seen);
    let mut map = indexes.lock().unwrap_or_else(PoisonError::into_inner);
    let e = map.entry(owner.port).or_default();
    let scan = match scan {
        Ok(scan) => scan,
        Err(err) => {
            eprintln!("Stara could not read the store's tags: {}", err.message);
            return;
        }
    };
    if whole || scan.complete {
        // A word the person taught Stara while the store was being read is kept.
        let kept: Vec<(String, String, String)> = e
            .learned
            .iter()
            .filter(|(w, _, _)| !scan.personal.iter().any(|(s, _, _)| s == w))
            .cloned()
            .collect();
        e.ids = std::sync::Arc::new(scan.ids);
        e.counts = scan.tags;
        e.words = scan.words;
        e.theirs = scan.own;
        e.learned = scan.personal;
        e.learned.extend(kept);
    } else {
        std::sync::Arc::make_mut(&mut e.ids).extend(scan.ids);
        for (tag, n) in scan.tags {
            *e.counts.entry(tag).or_insert(0) += n;
        }
        e.words.extend(scan.words);
        e.theirs.extend(scan.own);
        e.learned.extend(scan.personal);
    }
    e.read = scan.total;
    e.built = true;
    e.derive();
}

/// Reads the store in the background: the whole of it, or what is new since the last read. A read
/// already running is left to finish, so a busy store is never read twice at once.
fn refresh(owner: &Owner, full: bool) {
    let indexes = TAG_INDEXES.get_or_init(Default::default);
    let mut map = indexes.lock().unwrap_or_else(PoisonError::into_inner);
    let entry = map.entry(owner.port).or_default();
    if !entry.building {
        entry.building = true;
        let owner = owner.clone();
        std::thread::spawn(move || build_index(&owner, full));
    }
}

/// Starts reading the whole store's tags in the background, so the first message already finds
/// everything. Safe to call more than once.
pub fn warm_tag_index(owner: &Owner) {
    refresh(owner, true);
}

/// What Stara asks before she guesses.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub enum Ask {
    /// A word of the person's own she cannot place: "wait, what's 'gg' mean to you?"
    Word(String),
    /// A first name that sounds like a name she knows: "did you mean Kaivon?"
    Name(String, String),
}

impl Ask {
    fn word(&self) -> &str {
        match self {
            Ask::Word(w) | Ask::Name(w, _) => w,
        }
    }
}

/// Short forms and words everyone knows that Stara's lists may not hold: never asked about.
const WELL_KNOWN: &[&str] = &[
    // What a contraction leaves after its apostrophe: I'll, we've, they're.
    "ll", "re", "ve", // Titles and units.
    "mr", "mrs", "ms", "dr", "st", "jr", "sr", "pm", "am", "tv", "km", "kg", "lb", "lbs", "cm",
    "mm", "mph", "hr", "hrs", "min", "mins", "sec", "secs", "oz", "ft", "yd", "ml", "mg", "gb",
    "mb", "tb", "kb", // Sounds.
    "hmm", "hm", "mmm", "shh", "sh", "psst", "pfft", "grr", "brr", "tsk", "zzz", "hmph", "uh",
    "um", "er", "ugh", // Short forms everyone uses.
    "adhd", "ocd", "ptsd", "msg", "cpr", "icu", "usa", "uk", "nyc", "ai", "ceo", "phd", "gpa",
    "nba", "nfl", "irl", "dm", "dms", "asap", "fyi", "btw", "imo", "lol", "omg", "brb", "ttyl",
    "lmk", "jk", "nvm", "ikr", "pc", "pdf", "dvd", "gps", "sms", "bbq", "diy", "ps", "pr", "id",
    "ok", "vs", "etc", "ie", "eg", "bf", "gf", "bff", "api", "url", "html", "css", "js",
];

/// A word in capitals: letters, and none of them lower case.
fn loud(word: &str) -> bool {
    word.chars().any(char::is_alphabetic) && !word.chars().any(char::is_lowercase)
}

/// Whether a word is written the way shorthand is: no vowels (gg, smh), a letter then a digit (l8r,
/// sk8; never 4th, 5pm or 10am), or in capitals among lower-case words (BSF). Only Latin letters
/// are counted, so a word in another script is never read as shorthand.
fn short_form(original: &str, shouting: bool) -> bool {
    let w = fold(original);
    let n = w.chars().count();
    if n < 2 || !w.is_ascii() {
        return false;
    }
    let letters = w.chars().all(|c| c.is_ascii_alphabetic());
    let vowels = w.chars().filter(|c| "aeiouy".contains(*c)).count();
    let mixed =
        w.chars().next().is_some_and(char::is_alphabetic) && w.chars().any(char::is_numeric);
    (letters && n <= 5 && vowels == 0)
        || mixed
        || (letters && n <= 6 && !shouting && loud(original))
}

/// Terms in a matched pair of quotes, each at most three words: "the superstack".
fn quoted(message: &str) -> Vec<String> {
    let parts: Vec<&str> = message.split(['"', '“', '”']).collect();
    parts
        .iter()
        .enumerate()
        .filter(|(i, _)| i % 2 == 1 && i + 1 < parts.len())
        .map(|(_, q)| tokens(q).join(" "))
        .filter(|q| !q.is_empty() && q.split(' ').count() <= 3)
        .collect()
}

/// The first thing in the message Stara cannot place by her lists, the person's own words or
/// anything in the store, and would rather ask about than guess: shorthand (gg, smh, l8r), a term
/// in capitals or in quotes, or a common first name that sounds like a person she knows.
fn needs_asking(owner: &Owner, message: &str) -> Option<Ask> {
    // Asking what a word means is a question for Stara, not one she asks back.
    let said = tokens(message);
    if asking(message)
        && said.iter().any(|w| {
            matches!(
                w.as_str(),
                "mean" | "means" | "meaning" | "stand" | "stands"
            )
        })
    {
        return None;
    }
    let indexes = TAG_INDEXES.get_or_init(Default::default);
    let map = indexes.lock().unwrap_or_else(PoisonError::into_inner);
    let e = map.get(&owner.port)?;
    let placed = |w: &str| {
        w.chars().count() < 2
            || w.chars().all(|c| c.is_numeric())
            || COMMON.contains(&w)
            || WELL_KNOWN.contains(&w)
            || SAID_AS.iter().any(|(s, _)| *s == w)
            || NICKNAMES
                .iter()
                .any(|(n, full)| *n == w || full.split('|').any(|f| f == w))
            || e.personal.contains_key(w)
            || e.own.contains(w)
            || e.tag_words.contains(w)
            || readings(w, e)
                .iter()
                .flatten()
                .any(|(r, _)| r != w && e.tag_words.contains(r))
    };
    // A term in quotes, "the superstack", is asked about whole.
    for q in quoted(message) {
        if !e.personal.contains_key(&q) && !q.split(' ').all(&placed) && !e.tag_words.contains(&q) {
            return Some(Ask::Word(q));
        }
    }
    let words: Vec<&str> = message
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .collect();
    // A message mostly in capitals is shouted: a word in capitals stands out only among lower case.
    let shouting = words.iter().filter(|w| loud(w)).count() * 2 > words.len();
    for original in words {
        let w = fold(original);
        if GIVEN_NAMES.contains(&w.as_str()) && !e.tag_words.contains(&w) {
            // Will, May, Rose: a name that is also an everyday word is one only with its capital.
            let capital = original.chars().next().is_some_and(char::is_uppercase);
            let first = w.chars().next();
            if (!WORD_NAMES.contains(&w.as_str()) || capital)
                && let Some(name) = e
                    .people
                    .get(&sound(&w))
                    .and_then(|alike| alike.iter().find(|a| **a != w && a.chars().next() == first))
            {
                return Some(Ask::Name(w, name.clone()));
            }
            continue;
        }
        if !placed(&w) && short_form(original, shouting) {
            return Some(Ask::Word(w));
        }
    }
    None
}

/// "gg means good game", "actually bsf means my brother", "\"the superstack\" means our final
/// model": a word of the person's own and what it means to them, said outright in a short message.
/// The word must read as theirs: shorthand, a quoted term, a word they gave Stara before, or the
/// one she just asked about. "Family means everything" is a sentence, not a definition.
fn defines(
    message: &str,
    open: Option<&str>,
    theirs: impl Fn(&str) -> bool,
) -> Option<(String, String)> {
    let folded = fold(message);
    if folded.split_whitespace().count() > 14 {
        return None;
    }
    let mut body = folded.trim();
    // Openings come off however many lead: "oh actually, gg means good game".
    loop {
        let before = body;
        for opening in [
            "actually", "no", "nah", "well", "btw", "fyi", "oh", "ok", "okay", "also",
        ] {
            if let Some(rest) = body.strip_prefix(opening)
                && rest.starts_with([' ', ','])
            {
                body = rest.trim_start_matches([' ', ',']);
            }
        }
        if body == before {
            break;
        }
    }
    let (word, meaning) = body
        .split_once(" means ")
        .or_else(|| body.split_once(" = "))?;
    let word = tokens(word);
    // What it means ends where its sentence does: "gg means good game, also my dog is sick".
    let meaning = meaning
        .split(['.', ',', ';', '!', '?', '\n'])
        .next()
        .unwrap_or_default();
    let meaning = meaning
        .split(" also ")
        .next()
        .unwrap_or_default()
        .trim()
        .trim_matches(|c: char| !c.is_alphanumeric())
        .to_string();
    let named = !word.is_empty()
        && word.len() <= 3
        && word
            .iter()
            .all(|w| w == "the" || !COMMON.contains(&w.as_str()));
    let joined = word.join(" ");
    let own = quoted(message).contains(&joined)
        || theirs(&joined)
        || open == Some(joined.as_str())
        || (word.len() == 1
            && message
                .split(|c: char| !c.is_alphanumeric())
                .any(|o| tokens(o) == word && short_form(o, false)));
    let short = (1..=8).contains(&tokens(&meaning).len());
    (named && own && short).then_some((joined, meaning))
}

/// The question Stara asked that this message answers: the word, and the name it may mean. Only
/// her last line in this chat counts, and only when that line is the question, so an old question
/// never takes a new message, and a chat's opening line is not one.
fn open_ask(owner: &Owner, history: &[Line]) -> Option<(String, Option<String>)> {
    let last = history.iter().rev().find(|l| l.role == "assistant")?;
    let newest = |tag: &str| {
        owner
            .newest(tag, 1)
            .ok()
            .and_then(|v| memories_of(&v).into_iter().next())
    };
    let asked = newest(ASKED_TAG)?;
    let at = |m: &Value| m["createdAt"].as_str().unwrap_or_default().to_string();
    if newest(ANSWERED_TAG).is_some_and(|a| at(&a) >= at(&asked)) {
        return None;
    }
    let tags: Vec<&str> = asked["tags"]
        .as_array()?
        .iter()
        .filter_map(Value::as_str)
        .collect();
    let word = tags.iter().find_map(|t| t.strip_prefix(ASKED_WORD))?;
    let maybe = tags.iter().find_map(|t| t.strip_prefix(MAYBE));
    let line = format!(" {} ", tokens(&last.text).join(" "));
    let says = |w: &str| line.contains(&format!(" {} ", tokens(w).join(" ")));
    (says(word) || maybe.is_some_and(says)).then(|| (word.to_string(), maybe.map(str::to_string)))
}

/// What an answer to Stara's question says the word means: "good game", "it means good game",
/// "yeah" to "did you mean Kaivon?". None when the person asked back, let it go or moved on.
fn meaning_of(answer: &str, word: &str, maybe: Option<&str>) -> Option<String> {
    let folded = fold(answer);
    let said = tokens(&folded);
    if let Some(name) = maybe {
        const YES: [&str; 10] = [
            "yes", "yeah", "yep", "ya", "yup", "ye", "yess", "correct", "right", "mhm",
        ];
        return said
            .first()
            .is_some_and(|w| YES.contains(&w.as_str()))
            .then(|| name.to_string());
    }
    // A question back, not knowing, or letting it go names no meaning.
    let spaced = format!(" {} ", said.join(" "));
    const LET_GO: [&str; 10] = [
        "don t know",
        "dont know",
        "dunno",
        "never mind",
        "nevermind",
        "forget it",
        "no idea",
        "not sure",
        "doesn t matter",
        "doesnt matter",
    ];
    if asking(answer)
        || LET_GO.iter().any(|p| spaced.contains(&format!(" {p} ")))
        || said
            .first()
            .is_some_and(|w| matches!(w.as_str(), "huh" | "why" | "what" | "nvm" | "nothing"))
    {
        return None;
    }
    let mut meaning = folded
        .split_once(" means ")
        .map(|(_, m)| m.to_string())
        .unwrap_or_else(|| folded.clone());
    let mut explicit = folded.contains(" means ");
    for opening in [
        "it means ",
        "means ",
        "it stands for ",
        "stands for ",
        "it's short for ",
        "its short for ",
        "short for ",
        "it's ",
        "its ",
        "it is ",
        "like ",
        "oh ",
        "lol ",
    ] {
        if let Some(rest) = meaning.trim().strip_prefix(opening) {
            meaning = rest.to_string();
            explicit |= !matches!(opening, "like " | "oh " | "lol ");
        }
    }
    let meaning = meaning
        .split(['.', ',', ';', '!', '\n'])
        .next()
        .unwrap_or_default()
        .trim()
        .trim_matches(|c: char| !c.is_alphanumeric())
        .to_string();
    // A bare yes, no or ok names no meaning: nothing is saved, and the question is closed.
    const BARE: [&str; 16] = [
        "yes", "yeah", "yep", "ya", "yup", "no", "nope", "nah", "ok", "okay", "k", "sure", "maybe",
        "idk", "lol", "correct",
    ];
    let words = tokens(&meaning);
    if words.iter().all(|w| BARE.contains(&w.as_str())) {
        return None;
    }
    // A meaning, not news: its first letters spell the word (gg, good game; smh, shaking my head),
    // it is said outright ("it means", "stands for"), or it is a few words that tell nothing about
    // the person's day ("my dog is sick" moved on).
    let initials: String = words.iter().filter_map(|w| w.chars().next()).collect();
    let spelled = initials == word.replace(' ', "");
    const TELLING: [&str; 16] = [
        "i", "im", "ive", "ill", "id", "we", "were", "is", "was", "are", "am", "has", "had",
        "have", "got", "did",
    ];
    let plain = words.len() <= 3 && !words.iter().any(|w| TELLING.contains(&w.as_str()));
    ((1..=8).contains(&words.len()) && (spelled || explicit || plain)).then_some(meaning)
}

/// Saves a word of the person's own and what it means to them, and reads it right away. The
/// tags are written in the store's shape, so the meaning it is filed under always saves.
fn learn_word(owner: &Owner, persona: &Persona, word: &str, meaning: &str) -> Option<Saved> {
    let who = persona.user.as_deref().unwrap_or("the user");
    let memory = format!("To {who}, \"{word}\" means \"{meaning}\".");
    let filed = |prefix: &str, text: &str| {
        let mut tag = format!("{prefix}{}", tokens(text).join(" "));
        while tag.len() > MAX_TAG_BYTES {
            tag.pop();
        }
        tag.trim_end().to_string()
    };
    let tags = vec![filed(WORD_TAG, word), filed(MEANS_TAG, meaning)];
    if tags
        .iter()
        .any(|t| t.ends_with(':') || t.chars().any(char::is_control) || t.len() > MAX_TAG_BYTES)
    {
        return None;
    }
    let mut stored = tags.clone();
    stored.push(COMPANION_TAG.to_string());
    let saved = owner.ingest(&memory, "fact", &stored).ok()?;
    let id = saved["nodeId"].as_str()?.to_string();
    let indexes = TAG_INDEXES.get_or_init(Default::default);
    let mut map = indexes.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(e) = map.get_mut(&owner.port) {
        // Sorts after every saved date, so the meaning taught last is the one kept until the
        // store is read again and the real date replaces it.
        let at = format!("~{:020}", crate::plan::now_ms());
        let meant = tags[1]
            .strip_prefix(MEANS_TAG)
            .unwrap_or(meaning)
            .to_string();
        e.learned.push((word.to_string(), meant, at));
        for tag in &tags {
            *e.counts.entry(tag.clone()).or_insert(0) += 1;
        }
        e.derive();
    }
    Some(Saved { id, memory, tags })
}

/// Words that point back at something said before rather than naming it.
const BACK: [&str; 16] = [
    "he", "she", "him", "her", "his", "hers", "they", "them", "their", "it", "that", "those",
    "more", "again", "also", "else",
];

/// Every tag in the whole store that the message names, however it is written: plurals,
/// possessives, capitals, accents, shorthand, nicknames, typos, sounds-alike, words run together
/// or split, a word in between, or a two-word tag in either order. When the message points back
/// ("what about him", "tell me more") or names nothing, the person's last two messages are read
/// too. Joined with the exact lookups, so a tag saved a moment ago is found as well. Whole tags
/// read as typed come first, then the most specific.
fn whole_store_tags(owner: &Owner, message: &str, history: &[Line]) -> Vec<(String, u8)> {
    let total = owner
        .health()
        .ok()
        .and_then(|h| h["totalMemories"].as_u64());
    let indexes = TAG_INDEXES.get_or_init(Default::default);
    let state = || {
        let map = indexes.lock().unwrap_or_else(PoisonError::into_inner);
        map.get(&owner.port)
            .map_or((false, false, 0), |e| (e.built, e.building, e.read))
    };
    let (built, building, read) = state();
    if !built {
        // The first message after Stara opens: the whole store is read before she answers. A
        // read already running is waited for, not started again.
        if building {
            let start = std::time::Instant::now();
            while state().1 && !state().0 && start.elapsed() < Duration::from_secs(120) {
                std::thread::sleep(Duration::from_millis(50));
            }
        }
        if !state().0 {
            build_index(owner, true);
        }
    } else if let Some(total) = total
        && total != read
    {
        if total < read {
            // A store that shrank is read again whole, in the background.
            refresh(owner, true);
        } else if !building {
            // Memories saved since the last read, by Stara or any agent: only those are read, a
            // page or so, before she answers.
            build_index(owner, false);
        }
    }
    // The index holds every tag in the store. Only while it is behind (a read still running) are
    // the message's words also looked up as exact tags, so a tag saved a moment ago is found too.
    let behind = total.is_some_and(|t| state().2 != t);
    let matched = |text: &str, earlier: bool| -> Vec<(String, u64, u8)> {
        let map = indexes.lock().unwrap_or_else(PoisonError::into_inner);
        let Some(e) = map.get(&owner.port) else {
            return Vec::new();
        };
        let read = readings(text, e);
        let raw: Vec<String> = tokens(text)
            .into_iter()
            .filter(|w| !COMMON.contains(&w.as_str()))
            .collect();
        let joins: Vec<String> = (2..=3)
            .flat_map(|n| raw.windows(n).map(|w| w.concat()).collect::<Vec<_>>())
            .collect();
        let mut found: Vec<(String, u64, u8)> = Vec::new();
        for (tag, phrase, n, part) in &e.tags {
            let Some(q) = reads(&read, phrase, &joins) else {
                continue;
            };
            let rank = (*part).max(q).max(u8::from(earlier));
            match found.iter_mut().find(|(t, _, _)| t == tag) {
                Some(f) => f.2 = f.2.min(rank),
                None => found.push((tag.clone(), *n, rank)),
            }
        }
        found
    };
    let mut found = matched(message, false);
    let points_back = tokens(message).iter().any(|w| BACK.contains(&w.as_str()));
    if found.is_empty() || points_back {
        for line in history.iter().rev().filter(|l| l.role == "user").take(2) {
            for (tag, n, rank) in matched(&line.text, true) {
                if !found.iter().any(|(t, _, _)| *t == tag) {
                    found.push((tag, n, rank));
                }
            }
        }
    }
    for tag in if behind {
        spelled(owner, message)
    } else {
        Vec::new()
    } {
        if !found.iter().any(|(t, _, _)| *t == tag) {
            found.push((tag, 1, 0));
        }
    }
    // A name that is also an everyday word (will, may, rose) needs its capital letter, away from
    // the start of the message.
    let capitalized: Vec<String> = message
        .split_whitespace()
        .skip(1)
        .filter(|w| w.chars().next().is_some_and(char::is_uppercase))
        .map(|w| fold(w.trim_matches(|c: char| !c.is_alphanumeric())))
        .collect();
    found.retain(|(tag, _, _)| {
        let Some(name) = tag.strip_prefix("person:") else {
            return true;
        };
        let name = fold(name);
        !WORD_NAMES.contains(&name.as_str()) || capitalized.contains(&name)
    });
    found.sort_by(|a, b| {
        a.2.cmp(&b.2)
            .then(a.1.cmp(&b.1))
            .then_with(|| b.0.len().cmp(&a.0.len()))
    });
    found.into_iter().map(|(t, _, rank)| (t, rank)).collect()
}

/// How many single-letter edits (a letter added, dropped, changed, or two swapped) turn `a` into
/// `b`, or None when it takes more than `max`.
fn edits(a: &str, b: &str, max: usize) -> Option<usize> {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    if a.len().abs_diff(b.len()) > max {
        return None;
    }
    let mut d = vec![vec![0usize; b.len() + 1]; a.len() + 1];
    for (i, row) in d.iter_mut().enumerate() {
        row[0] = i;
    }
    for (j, cell) in d[0].iter_mut().enumerate() {
        *cell = j;
    }
    for i in 1..=a.len() {
        for j in 1..=b.len() {
            let cost = usize::from(a[i - 1] != b[j - 1]);
            let mut best = (d[i - 1][j] + 1)
                .min(d[i][j - 1] + 1)
                .min(d[i - 1][j - 1] + cost);
            if i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1] {
                best = best.min(d[i - 2][j - 2] + 1);
            }
            d[i][j] = best;
        }
    }
    let n = d[a.len()][b.len()];
    (n <= max).then_some(n)
}

fn names(message: &str, name: &str) -> bool {
    let plain = |s: &str| s.trim().to_lowercase().replace(['-', '_'], " ");
    let (hay, needle) = (plain(message), plain(name));
    if needle.chars().count() < 2 {
        return false;
    }
    let word = |c: Option<char>| c.is_some_and(char::is_alphanumeric);
    hay.match_indices(&needle).any(|(i, _)| {
        !word(hay[..i].chars().next_back()) && !word(hay[i + needle.len()..].chars().next())
    })
}

/// Whether a memory names any of the topics the person asked never to raise, as whole words.
fn names_any(content: &str, avoid: &[String]) -> bool {
    avoid
        .iter()
        .map(|t| t.trim())
        .filter(|t| t.chars().count() >= 2)
        .any(|t| names(content, t))
}

/// Whether a memory came home through Bring your memories home.
fn imported(memory: &Value) -> bool {
    memory["tags"]
        .as_array()
        .is_some_and(|t| t.iter().any(|t| t == crate::import::IMPORTED_TAG))
}

/// The day a memory happened: an import's original moment (`validFrom` on the full memory) when
/// it is earlier than the save, else the day it was saved. YYYY-MM-DD, or empty when neither reads.
fn day_of(listed: &Value, full: Option<&Value>) -> String {
    fn day(v: Option<&Value>) -> &str {
        v.and_then(Value::as_str).map(|d| clip(d, 10)).unwrap_or("")
    }
    let saved = day(Some(&listed["createdAt"]));
    let valid = day(full.map(|f| &f["validFrom"]));
    if valid.len() == 10 && (saved.is_empty() || valid < saved) {
        valid.to_string()
    } else {
        saved.to_string()
    }
}

pub(crate) fn clip(s: &str, n: usize) -> &str {
    match s.char_indices().nth(n) {
        Some((i, _)) => &s[..i],
        None => s,
    }
}

pub(crate) fn memories_of(listing: &Value) -> Vec<Value> {
    listing["memories"].as_array().cloned().unwrap_or_default()
}

/// One full turn. `today` is the user's local date as text, shown to the model.
/// `deep` is "Think Harder": the reply comes from Sonnet 5.5 instead of Haiku 5.5.
pub fn turn(
    owner: &Owner,
    ai: &Ai,
    history: &[Line],
    message: &str,
    today: &str,
    deep: bool,
) -> Result<Turn, OwnerError> {
    turn_with(owner, ai, history, message, today, deep, true)
}

/// A turn that may be off the record: with `remember` false nothing the person says is saved
/// (so nothing can come back from it), and the reply still draws on what Vestige already holds.
pub fn turn_with(
    owner: &Owner,
    ai: &Ai,
    history: &[Line],
    message: &str,
    today: &str,
    deep: bool,
    remember: bool,
) -> Result<Turn, OwnerError> {
    turn_as(
        owner,
        ai,
        history,
        message,
        today,
        deep,
        remember,
        &Persona::default(),
    )
}

/// The names in a conversation: the companion's (Stara unless the person renamed her) and what
/// the person asked to be called, if they said.
#[derive(Debug, Clone, Default)]
pub struct Persona {
    pub companion: Option<String>,
    pub user: Option<String>,
    /// How the person asked the companion to sound: warm (the default), calm, playful or direct.
    pub tone: Option<String>,
    /// How long replies should be: short, balanced (the default) or detailed.
    pub length: Option<String>,
    /// Topics the person asked the companion never to raise first.
    pub avoid: Vec<String>,
    /// Whether health details (HEALTH) may be saved: Some(false) keeps them out, so a message that
    /// states one is not saved. The app sends its own setting; None leaves them in.
    pub health: Option<bool>,
}

impl Persona {
    /// One line for the reply prompt, from names the person chose. Names are short and plain.
    fn line(&self) -> String {
        let clean = |s: &Option<String>| {
            s.as_deref()
                .map(|n| {
                    n.trim()
                        .chars()
                        .filter(|c| !c.is_control())
                        .take(40)
                        .collect::<String>()
                })
                .filter(|n| !n.is_empty())
        };
        let companion = clean(&self.companion).unwrap_or_else(|| "Stara".into());
        let mut line = format!(
            "Your name is {companion}: you are the user's AI companion, powered by Vestige's memory."
        );
        if let Some(user) = clean(&self.user) {
            line.push_str(&format!(" The user asked to be called {user}."));
        }
        // What the person chose in Settings: how to sound, how long to answer, what never to raise.
        match self.tone.as_deref() {
            Some("calm") => line.push_str(" Speak calmly and gently."),
            Some("playful") => line.push_str(" Be light and playful where it fits."),
            Some("direct") => line.push_str(" Be direct and get to the point."),
            _ => {}
        }
        match self.length.as_deref() {
            Some("short") => line.push_str(" Keep replies to two or three sentences."),
            Some("detailed") => line.push_str(" Give fuller replies when it helps."),
            _ => {}
        }
        let avoid: Vec<String> = self
            .avoid
            .iter()
            .map(|t| {
                t.chars()
                    .filter(|c| !c.is_control())
                    .take(60)
                    .collect::<String>()
                    .trim()
                    .to_string()
            })
            .filter(|t| !t.is_empty())
            .take(12)
            .collect();
        if !avoid.is_empty() {
            line.push_str(&format!(
                " The user asked you never to bring these up unless they do first: {}.",
                avoid.join("; ")
            ));
        }
        line
    }
}

/// A full turn with the names the person chose for the conversation.
#[allow(clippy::too_many_arguments)]
pub fn turn_as(
    owner: &Owner,
    ai: &Ai,
    history: &[Line],
    message: &str,
    today: &str,
    deep: bool,
    remember: bool,
    persona: &Persona,
) -> Result<Turn, OwnerError> {
    let save = if remember {
        Save::Save
    } else {
        Save::OffRecord
    };
    turn_gated(owner, ai, history, message, today, deep, save, persona)
}

/// A turn whose memory step follows the Free or Pro gate (`plan::gate_turn`). The gate runs
/// before this, so a refused turn never reaches the AI, and a held save never reaches the owner.
#[allow(clippy::too_many_arguments)]
pub fn turn_gated(
    owner: &Owner,
    ai: &Ai,
    history: &[Line],
    message: &str,
    today: &str,
    deep: bool,
    save: Save,
    persona: &Persona,
) -> Result<Turn, OwnerError> {
    let mut remember = matches!(
        save,
        Save::Save | Save::HoldMoments | Save::Comebacks | Save::Full
    );
    let message = message.trim();
    if message.is_empty() || message.chars().count() > MAX_TEXT {
        return Err(error(
            "invalid_message",
            "Say something up to 4,000 characters",
        ));
    }
    if !ai.ready() {
        return Err(match ai.provider {
            Provider::Anthropic => missing_key(),
            _ => error("ai_not_ready", "Choose a model for your AI first."),
        });
    }
    let today = clip(today, 64);

    // 0. A word of the person's own: what they just told Stara it means, answering her question or
    //    saying so outright. It is saved as theirs, and the message itself is not saved again. Off
    //    the record, or with Free's memories used, she neither learns nor asks: nothing is written.
    let writes = matches!(save, Save::Save | Save::HoldMoments);
    let open = if writes {
        open_ask(owner, history)
    } else {
        None
    };
    let theirs = |w: &str| {
        let indexes = TAG_INDEXES.get_or_init(Default::default);
        let map = indexes.lock().unwrap_or_else(PoisonError::into_inner);
        map.get(&owner.port)
            .is_some_and(|e| e.personal.contains_key(w))
    };
    let mut learned: Option<(String, String)> = if writes {
        defines(message, open.as_ref().map(|(w, _)| w.as_str()), theirs)
    } else {
        None
    };
    if let Some((word, maybe)) = &open {
        // Answered, said outright or let go: the question is closed either way.
        let _ = owner.ingest(
            &format!("Stara's question about \"{word}\" was answered or let go."),
            "note",
            &[ANSWERED_TAG.to_string(), format!("{ASKED_WORD}{word}")],
        );
        if learned.is_none() {
            learned = meaning_of(message, word, maybe.as_deref()).map(|m| (word.clone(), m));
        }
    }
    let learned_saved = learned
        .as_ref()
        .and_then(|(word, meaning)| learn_word(owner, persona, word, meaning));
    // Only a word that saved is spoken of as learned.
    let learned = learned.filter(|_| learned_saved.is_some());
    if learned.is_some() {
        remember = false;
    }

    // 1. What to remember: exact tags, why it could matter later, and what could matter now.
    let companion = owner
        .newest(COMPANION_TAG, 50)
        .map(|v| memories_of(&v))
        .unwrap_or_default();
    let mut known: Vec<String> = companion
        .iter()
        .flat_map(|m| m["tags"].as_array().cloned().unwrap_or_default())
        .filter_map(|t| t.as_str().map(str::to_string))
        .filter(|t| valid_tag(t) && !internal(t))
        .collect();
    known.sort();
    known.dedup();
    // The whole store's most-used tags, so a person last mentioned months ago is still found.
    let counts = owner
        .tag_counts()
        .ok()
        .and_then(|v| v.as_object().cloned())
        .unwrap_or_default();
    // People and places the person names in this message, by an exact whole-word match on a name
    // Vestige already holds ("Who is Tessa?" names person:Tessa). Their memories join the reply.
    let mut named: Vec<String> = known
        .iter()
        .chain(counts.keys())
        .filter(|t| IDENTITY.iter().any(|p| t.starts_with(p)) && !internal(t))
        .filter(|t| {
            t.split_once(':')
                .is_some_and(|(_, name)| names(message, name))
        })
        .cloned()
        .collect();
    named.sort();
    named.dedup();
    // Topics the person names by their exact tag ("what did we decide about pricing?" names
    // `pricing`), from the whole store's most-used tags. Exact whole words only, four letters or more,
    // and never the store's bookkeeping (dates, gate codes, receipts).
    let mut topical: Vec<String> = {
        let mut tags: Vec<(String, u64)> = counts
            .iter()
            .filter_map(|(t, n)| n.as_u64().map(|n| (t.clone(), n)))
            .filter(|(t, _)| t.chars().count() >= 4 && !bookkeeping(t) && names(message, t))
            .collect();
        tags.sort_by_key(|t| std::cmp::Reverse(t.1));
        tags.into_iter().take(3).map(|(t, _)| t).collect()
    };
    // Every name and topic the message spells, looked up by exact tag across the whole store. The
    // lists above only hold the most-used tags; this holds none, so a tag one memory carries among a
    // hundred thousand is found as surely as one used every day. The most specific come first.
    let mut spelled_topics = Vec::new();
    for (tag, _) in whole_store_tags(owner, message, history) {
        if IDENTITY.iter().any(|p| tag.starts_with(p)) {
            if !named.contains(&tag) {
                named.push(tag);
            }
        } else if !topical.contains(&tag) {
            spelled_topics.push(tag);
        }
    }
    spelled_topics.append(&mut topical);
    let topical = spelled_topics;
    // A word Stara cannot place, or a name that only sounds like one she knows: she asks once,
    // and a save that would have to guess what it means waits for the answer.
    let ask = if learned.is_none() && writes {
        needs_asking(owner, message)
            .filter(|a| owner.count(&format!("{ASKED_WORD}{}", a.word())) == 0)
    } else {
        None
    };
    let known = if known.is_empty() {
        "none".to_string()
    } else {
        known.join(", ")
    };
    let speakable = |m: &Value| {
        !machine(m)
            && !m["content"]
                .as_str()
                .is_some_and(|c| names_any(c, &persona.avoid))
    };
    // Of the meanings a word of the person's own has had, only the one they gave last is used.
    let current = |m: &Value| {
        let tags: Vec<&str> = m["tags"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .collect();
        let Some(word) = tags.iter().find_map(|t| t.strip_prefix(WORD_TAG)) else {
            return true;
        };
        let means = tags.iter().find_map(|t| t.strip_prefix(MEANS_TAG));
        let indexes = TAG_INDEXES.get_or_init(Default::default);
        let map = indexes.lock().unwrap_or_else(PoisonError::into_inner);
        map.get(&owner.port)
            .and_then(|e| e.personal.get(&tokens(word).join(" ")))
            .is_none_or(|now| Some(now.as_str()) == means)
    };
    // Remembering always uses the everyday model, even when the reply thinks harder. It runs on
    // every turn, saved or not, so what matters is found on Free and off the record too.
    // A local model now and then breaks its JSON: it gets one more try before the turn says so.
    let filed = filed_list(&filed_situations(owner));
    let recent_chat = {
        let lines: Vec<String> = history
            .iter()
            .rev()
            .filter(|l| (l.role == "user" || l.role == "assistant") && !l.text.trim().is_empty())
            .take(4)
            .map(|l| {
                format!(
                    "{}: {}",
                    if l.role == "user" {
                        "user"
                    } else {
                        "companion"
                    },
                    clip(l.text.trim(), 240)
                )
            })
            .collect();
        if lines.is_empty() {
            String::new()
        } else {
            format!(
                "RECENT CHAT:\n{}\n",
                lines.into_iter().rev().collect::<Vec<_>>().join("\n")
            )
        }
    };
    let mut unreadable = None;
    let mut extracted: Option<Extracted> = None;
    for _ in 0..2 {
        let extraction = ai.complete(
            &extract_system(),
            vec![json!({"role": "user", "content": format!(
                "TODAY: {today}\nKNOWN TAGS: {known}\nFILED SITUATIONS: {filed}\n{recent_chat}LATEST MESSAGE:\n{message}"
            )})],
            Some(extract_schema()),
            false,
        )?;
        match serde_json::from_str(json_object(&extraction)) {
            Ok(e) => {
                extracted = Some(e);
                unreadable = None;
                break;
            }
            Err(e) => unreadable = Some(format!("The memory step returned bad JSON: {e}")),
        }
    }
    if let Some(message) = unreadable {
        return Err(error("ai_bad_response", message));
    }
    // A message that shows risk to the person: support first. Nothing from it is saved, no word is
    // asked about, and no memory is brought back, on every plan and off the record alike.
    if let Some(kind) = extracted.as_ref().and_then(|e| crisis_of(&e.crisis)) {
        return support_reply(
            ai,
            history,
            message,
            today,
            deep,
            persona,
            kind,
            learned_saved,
        );
    }
    // A fact tag stands only on the person's own words: the model quotes what in the message says
    // it, and a quote the message does not say drops the tag, so no label is ever invented.
    let evidence: Vec<&Evidence> = extracted.iter().flat_map(|e| &e.evidence).collect();
    let stated = |tag: &str| {
        evidence
            .iter()
            .any(|e| e.tag.trim().eq_ignore_ascii_case(tag) && says(message, &e.quote))
    };
    let mut tags: Vec<String> = extracted
        .iter()
        .flat_map(|e| &e.tags)
        .filter(|t| valid_tag(t) && !internal(t) && (!fact(t) || stated(t)))
        .cloned()
        .collect();
    tags.sort();
    tags.dedup();
    // What the message is about and involves, in the exact form memories are filed under.
    let mut situations = situations_of(
        extracted
            .iter()
            .flat_map(|e| e.situations.iter().chain(&e.involves)),
        2 * MAX_MEANING,
    );
    // "Jake just texted" states no new fact. A promise filed under hearing-from still has to meet it.
    if reached_out(message)
        && tags
            .iter()
            .chain(named.iter())
            .any(|tag| tag.starts_with("person:"))
        && !situations.iter().any(|s| s == "hearing-from")
    {
        situations.push("hearing-from".into());
    }
    if pet_exposure(message) && !situations.iter().any(|s| s == "pet-is-sick") {
        situations.push("pet-is-sick".into());
    }
    // A fact about someone the message tells now (an allergy, a diet, a preference).
    let told: Vec<String> = tags.iter().filter(|t| fact(t)).cloned().collect();
    // The index each kept fact goes under: whose fact it is, so every fact about Mia, or about the
    // person themselves, can be read back whole however old it is.
    let people: Vec<&str> = tags
        .iter()
        .filter_map(|t| t.strip_prefix("person:"))
        .collect();
    let mut index: Vec<String> = Vec::new();
    for e in &evidence {
        if !told.iter().any(|t| t.eq_ignore_ascii_case(e.tag.trim())) {
            continue;
        }
        let who = e.who.trim();
        let whose = if who.eq_ignore_ascii_case(ME) {
            Some(ME)
        } else if let Some(name) = people.iter().find(|p| p.eq_ignore_ascii_case(who)) {
            Some(*name)
        } else if who.is_empty() {
            match people.as_slice() {
                [] => Some(ME),
                [only] => Some(*only),
                _ => None,
            }
        } else {
            None
        };
        if let Some(whose) = whose {
            let tag = format!("{FACTS_OF}{whose}");
            if !index.contains(&tag) {
                index.push(tag);
            }
        }
    }
    // The days the message falls on, and the dates that come round every year.
    let days: Vec<String> = extracted
        .iter()
        .flat_map(|e| &e.days)
        .filter_map(|d| day_of_text(d))
        .take(7)
        .collect();
    let yearly: Vec<String> = extracted
        .iter()
        .flat_map(|e| &e.yearly)
        .filter_map(|d| yearly_of_text(d))
        .take(4)
        .collect();
    for d in &days {
        index.push(format!("{DAY}{d}"));
    }
    for y in &yearly {
        index.push(format!("{YEARLY}{y}"));
    }
    let ends: Vec<String> = extracted
        .iter()
        .flat_map(|e| &e.ends)
        .map(|thing| thing_words(thing).join("-"))
        .filter(|key| !key.is_empty())
        .take(4)
        .collect();
    for key in &ends {
        index.push(format!("{ENDS}{key}"));
    }
    if !ends.is_empty() {
        let whose: Vec<&str> = if people.is_empty() {
            vec![ME]
        } else {
            people.clone()
        };
        for who in whose {
            index.push(format!("{ENDS_OF}{who}"));
        }
    }
    index.dedup();
    // Health details wait for the person's yes: a message that states one is not saved without it.
    let health_withheld = persona.health == Some(false)
        && tags.iter().any(|t| HEALTH.iter().any(|p| t.starts_with(p)));
    // Who and what the message names, by exact tag, for the judge and for the reply. A busy topic's newest rows can be the gate's own receipts, so read further.
    let mut asked: Vec<&String> = tags
        .iter()
        .filter(|t| IDENTITY.iter().chain(&ATTRIBUTE).any(|p| t.starts_with(p)))
        .collect();
    for t in named.iter().chain(&topical) {
        if !asked.contains(&t) {
            asked.push(t);
        }
    }
    let about: Vec<(String, Vec<Value>)> = asked
        .iter()
        .map(|tag| {
            let found = owner
                .newest(tag, 24)
                .map(|v| memories_of(&v))
                .unwrap_or_default()
                .into_iter()
                .filter(|m| speakable(m) && current(m))
                .take(NAMED_FOR_MATTERS)
                .collect();
            ((*tag).clone(), found)
        })
        .collect();

    // 2. What the judge weighs: a short list, every entry joined to this message by an exact tag.
    //    Memories Stara filed for a situation the message is about or involves (the ones that
    //    carry a lasting fact first); the lasting facts about each person it names; never-connected
    //    memories a chain of exact tags reaches; then the newest about each person named.
    let mut needs: Vec<String> = Vec::new();
    let mut filings: Vec<(Value, Vec<&String>)> = Vec::new();
    for s in &situations {
        let need = format!("{APPLIES}{s}");
        for filing in owner
            .newest(&need, PER_NEED)
            .map(|v| memories_of(&v))
            .unwrap_or_default()
        {
            if !needs.contains(&need) {
                needs.push(need.clone());
            }
            match filings.iter_mut().find(|(f, _)| f["id"] == filing["id"]) {
                Some((_, those)) => those.push(s),
                None => filings.push((filing, vec![s])),
            }
        }
    }
    let mut filed_for: Vec<(Value, String, Vec<String>, usize)> = Vec::new();
    for (filing, those) in filings {
        let filed_of = filing["tags"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .find_map(|t| t.strip_prefix(FILED_OF));
        let Some(m) = filed_of.and_then(|id| owner.memory(id).ok()) else {
            continue;
        };
        if !speakable(&m) {
            continue;
        }
        let why = filing["content"].as_str().unwrap_or_default();
        let why = why.split_once("): ").map_or(why, |(_, w)| w);
        let why = why.split_once(RULES_OUT).map_or(why, |(w, _)| w);
        let why = why.trim().trim_end_matches('.');
        let label = format!(
            "Stara filed it for {} when it was saved: {}",
            those
                .iter()
                .map(|s| s.as_str())
                .collect::<Vec<_>>()
                .join(" and "),
            clip(why, 200)
        );
        let path = those.iter().map(|s| format!("{APPLIES}{s}")).collect();
        filed_for.push((m, label, path, those.len()));
    }
    // The most situations met first, then a lasting fact before an ordinary moment.
    filed_for.sort_by_key(|(m, _, _, met)| (std::cmp::Reverse(*met), meanings(m).is_empty()));
    let mut candidates: Vec<Candidate> = Vec::new();
    // The same day: a memory fixed to a day this message falls on, or a date that comes round every
    // year for someone (a death, a birthday) that one of its days lands on.
    let mut dated: Vec<(String, String)> = Vec::new();
    for d in &days {
        dated.push((
            format!("{DAY}{d}"),
            format!("it falls on the same day, {d}"),
        ));
        dated.push((
            format!("{YEARLY}{}", &d[5..]),
            format!("a date that comes round every year, {}", &d[5..]),
        ));
    }
    for y in &yearly {
        dated.push((format!("{DAY}{y}"), String::new()));
        dated.push((
            format!("{YEARLY}{y}"),
            format!("the same date every year, {y}"),
        ));
    }
    for (tag, label) in dated.into_iter().filter(|(_, l)| !l.is_empty()) {
        for m in owner
            .newest(&tag, 6)
            .map(|v| memories_of(&v))
            .unwrap_or_default()
            .into_iter()
            .filter(|m| speakable(m))
        {
            offer(&mut candidates, m, label.clone(), vec![tag.clone()]);
        }
    }
    // What a filing rules out: a thing this message names or involves that Stara wrote down, when
    // she filed an older memory, as something it rules out (soy sauce for someone who can't have
    // gluten, a hot tub during a pregnancy).
    let mut keys: Vec<String> = Vec::new();
    for t in &tags {
        if let Some(thing) = ["food:", "place:", "service:"]
            .iter()
            .find_map(|p| t.strip_prefix(p))
        {
            keys.extend(thing_keys(thing));
        }
    }
    for s in &situations {
        keys.extend(thing_keys(s));
    }
    keys.dedup();
    let mut ruled: Vec<String> = Vec::new();
    for key in keys.into_iter().take(24) {
        if !ruled.contains(&key) {
            ruled.push(key);
        }
    }
    for key in &ruled {
        for filing in owner
            .newest(&format!("{AVOID}{key}"), 4)
            .map(|v| memories_of(&v))
            .unwrap_or_default()
        {
            let Some(m) = filing["tags"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .find_map(|t| t.strip_prefix(FILED_OF))
                .and_then(|id| owner.memory(id).ok())
            else {
                continue;
            };
            if speakable(&m) {
                offer(
                    &mut candidates,
                    m,
                    format!("Stara filed it as ruling out {}", key.replace('-', " ")),
                    vec![format!("{AVOID}{key}")],
                );
            }
        }
    }
    // People cards: every fact Stara knows about each person the message names, and about the
    // person themselves when the message is a plan of theirs, read whole from the fact index
    // however old it is, safety first: an allergy, health, a condition or a medicine before a
    // preference. Memories from before the index count too.
    let endings_of = |who: &str| -> Vec<Value> {
        owner
            .newest(&format!("{ENDS_OF}{who}"), 8)
            .map(|v| memories_of(&v))
            .unwrap_or_default()
    };
    let facts_of = |who: &str| -> Vec<Value> {
        let endings = endings_of(who);
        owner
            .newest(&format!("{FACTS_OF}{who}"), 12)
            .map(|v| memories_of(&v))
            .unwrap_or_default()
            .into_iter()
            .filter(|m| speakable(m) && current(m) && !fact_ended(m, &endings))
            .collect()
    };
    let mut cards: Vec<(String, String, Vec<Value>)> = Vec::new();
    for (tag, found) in &about {
        let Some(name) = tag.strip_prefix("person:") else {
            continue;
        };
        let endings = endings_of(name);
        let mut facts = facts_of(name);
        for m in found
            .iter()
            .filter(|m| !meanings(m).is_empty() && !fact_ended(m, &endings))
        {
            if !facts.iter().any(|f| f["id"] == m["id"]) {
                facts.push(m.clone());
            }
        }
        cards.push((tag.clone(), format!("about {name}, named here"), facts));
    }
    if !situations.is_empty() || !days.is_empty() {
        cards.push((
            format!("{FACTS_OF}{ME}"),
            "about the user themselves, whose plan this is".to_string(),
            facts_of(ME),
        ));
    }
    for (tag, label, mut facts) in cards {
        facts.sort_by_key(|m| !guarded(m));
        for m in facts.into_iter().take(3) {
            offer(&mut candidates, m, label.clone(), vec![tag.clone()]);
        }
    }
    // Filings after the safety set, so a same-day pile cannot push an allergy off the judge's list.
    let mut filed_offered = 0;
    for (m, label, path, _) in filed_for {
        if filed_offered >= MAX_FILED_CANDIDATES {
            break;
        }
        let before = candidates.len();
        offer(&mut candidates, m, label, path);
        if candidates.len() > before {
            filed_offered += 1;
        }
    }
    let people: Vec<(&String, String, &Vec<Value>)> = about
        .iter()
        .filter_map(|(tag, found)| {
            let name = tag.strip_prefix("person:")?;
            Some((tag, format!("about {name}, named here"), found))
        })
        .collect();
    let bridges = bridges_from(owner, "", &tags, persona);
    for b in &bridges {
        offer(
            &mut candidates,
            b.memory.clone(),
            format!("never connected before, joined by {}", b.path.join(" → ")),
            b.path.clone(),
        );
    }
    for (tag, label, found) in &people {
        if let Some(m) = found.iter().find(|m| meanings(m).is_empty()) {
            offer(
                &mut candidates,
                m.clone(),
                label.clone(),
                vec![(*tag).clone()],
            );
        }
    }

    if pet_exposure(message) {
        let mut foods: Vec<String> = counts
            .keys()
            .filter(|tag| tag.starts_with("food:"))
            .cloned()
            .collect();
        foods.sort();
        for tag in foods.into_iter().take(6) {
            for memory in owner
                .newest(&tag, 2)
                .map(|v| memories_of(&v))
                .unwrap_or_default()
                .into_iter()
                .filter(|memory| speakable(memory))
            {
                offer(
                    &mut candidates,
                    memory,
                    "a food kept here, and a pet may have gotten into something".into(),
                    vec![tag.clone()],
                );
            }
        }
    }

    // 3. The judge weighs each of them, then picks the one that changes what is safe, kind or wise to
    //    say, if any. With nothing joined to the message there is nothing to weigh: an ordinary
    //    message raises nothing and answers sooner.
    let picks = if candidates.is_empty() {
        Vec::new()
    } else {
        judge(ai, &candidates, &situations, &told, message, today)
    };

    // 4. Save through the owner. Free's moments are used up: a save the judge would bring an older
    //    memory back for waits for Pro, whole. Free's memories are used up but not its moments:
    //    only such a save goes through, so the memory limit never stands between someone and a
    //    moment.
    let raisable = picks
        .iter()
        .any(|p| handle_of(&candidates[p.index].memory).is_some());
    let (mut saved, mut save_error, mut held) = (None, None, None);
    let memory = extracted
        .as_ref()
        .map(|e| e.memory.trim())
        .unwrap_or_default();
    let save_skipped = if health_withheld && remember {
        Some("health_off")
    } else {
        (save == Save::Overflow).then_some("free_limit_memories")
    };
    // A save that would have to guess what the word Stara is asking about means waits for the
    // answer; a save that does not use the word goes through as usual.
    let guesses = ask.as_ref().is_some_and(|a| {
        let word = format!(" {} ", tokens(a.word()).join(" "));
        format!(" {} ", tokens(memory).join(" ")).contains(&word)
    });
    let mut stored_tags: Vec<String> = tags.clone();
    stored_tags.sort();
    stored_tags.dedup();
    if let Some(extracted) = extracted
        .as_ref()
        .filter(|e| remember && !health_withheld && e.remember && !memory.is_empty() && !guesses)
    {
        let kind = match extracted.kind.as_str() {
            k @ ("event" | "fact" | "preference" | "note") => k,
            _ => "note",
        };
        // A save Free can't keep now waits for Pro, whole: one that could bring something back once
        // the 5 moments are used, and every save once the 25 memories are used too.
        let waits = match save {
            Save::HoldMoments => raisable.then_some("moments"),
            Save::Comebacks => (!raisable).then_some("memories"),
            Save::Full => Some(if raisable { "moments" } else { "memories" }),
            _ => None,
        };
        if let Some(limit) = waits {
            held = Some(HeldSave {
                memory: clip(memory, MAX_TEXT).to_string(),
                kind: kind.to_string(),
                tags: stored_tags.clone(),
                at_ms: crate::plan::now_ms(),
                situations: situations.clone(),
                limit: limit.to_string(),
                index: index.clone(),
            });
        } else {
            let stored = save_tags(memory, &stored_tags, &situations, &index);
            match owner.ingest(clip(memory, MAX_TEXT), kind, &stored) {
                Ok(v) => match v["nodeId"].as_str() {
                    Some(id) => {
                        saved = Some(Saved {
                            id: id.into(),
                            memory: memory.into(),
                            tags: stored_tags.clone(),
                        })
                    }
                    None => save_error = Some("Vestige saved nothing for this message".into()),
                },
                Err(e) => save_error = Some(e.message),
            }
        }
    }
    // Backfill also runs on its own when a save names exactly one person with a fact about them,
    // raising that person's older memories for the shared name alone. In Talk only what the judge
    // picks comes back, so those raises are undone at once, each with its own receipt.
    if let Some(s) = &saved {
        undo_raises(owner, &s.id, None);
    }

    // 5. RSB raises exactly what the judge picked: a link written for each pick is the trigger,
    //    and it shares only that memory's handle, so nothing else moves. The receipt points at the
    //    link, which holds why and the tag path; Undo works as for any raise.
    let may_raise = remember && matches!(save, Save::Save | Save::Comebacks) && held.is_none();
    let mut came_back: Vec<CameBack> = Vec::new();
    for pick in &picks {
        let c = &candidates[pick.index];
        let (Some(id), Some(handle)) = (c.memory["id"].as_str(), handle_of(&c.memory)) else {
            continue;
        };
        if !may_raise {
            continue;
        }
        let content = c.memory["content"].as_str().unwrap_or_default();
        let joined = if c.path.is_empty() {
            "noticed by Stara, no shared tag".to_string()
        } else {
            c.path.join(" → ")
        };
        let said = if memory.is_empty() { message } else { memory };
        let link = format!(
            "Stara brought back \"{}\" for \"{}\" on {today}: {} (joined by {joined})",
            clip(content, 160),
            clip(said, 160),
            pick.why
        );
        let Some(link_id) = owner
            .ingest_link(&link, &[LINK_TAG.to_string(), handle])
            .ok()
            .and_then(|v| v["nodeId"].as_str().map(str::to_string))
        else {
            continue;
        };
        if owner.backfill_now(&link_id).is_err() {
            continue;
        }
        // Earlier links for the same memory share its handle and rise with it: undo those.
        let row = undo_raises(owner, &link_id, Some(id));
        if let Some(row) = row {
            came_back.push(CameBack {
                memory_id: id.into(),
                content: content.into(),
                shared_entity: c.path.first().cloned().unwrap_or_default(),
                reason: row["reason"].as_str().unwrap_or_default().into(),
                why: pick.why.clone(),
                path: c.path.clone(),
                old_score: row["old_score"].as_f64(),
                new_score: row["new_score"].as_f64(),
                receipt_id: row["receipt_id"].as_str().map(str::to_string),
            });
        }
    }

    // 6. Context: what the judge picked first, marked with why and its tone; then memories about
    //    who and what the message names; then the newest companion memories, which carry no lasting
    //    fact the judge passed over, so nothing is raised that the moment does not touch.
    let saved_id = saved.as_ref().map(|s| s.id.clone()).unwrap_or_default();
    let mut lines: Vec<(String, String)> = Vec::new();
    for pick in &picks {
        let c = &candidates[pick.index];
        let Some(id) = c.memory["id"].as_str() else {
            continue;
        };
        let mark = if pick.gentle { "GENTLE" } else { "HEADS-UP" };
        let when = day_of(&c.memory, None);
        let content = c.memory["content"].as_str().unwrap_or_default();
        lines.push((
            id.into(),
            format!("CAME BACK, {mark} (why: {}): {when}: {content}", pick.why),
        ));
    }
    // Memories about who and what the message names were read once, above. Each keeps the tag that
    // found it, so the reply knows what it is about even when its text never says.
    let mut pool: Vec<(Value, Option<&String>)> = about
        .iter()
        .flat_map(|(tag, found)| found.iter().take(8).map(move |m| (m.clone(), Some(tag))))
        .collect();
    // An ordinary message and a false premise join nothing. Recent notes must not leak into the reply.
    if !candidates.is_empty() {
        pool.extend(companion.into_iter().take(6).map(|m| (m, None)));
    }
    for (m, filed) in pool {
        let about = filed.is_some();
        let (Some(id), Some(content)) = (m["id"].as_str(), m["content"].as_str()) else {
            continue;
        };
        if id == saved_id || lines.iter().any(|(seen, _)| seen == id) || !current(&m) {
            continue;
        }
        // A lasting fact the judge passed over stays out unless the message names who or what it
        // is about; even then the reply leaves a loss, a fear or a hard time be unless asked.
        if !meanings(&m).is_empty() && !about {
            continue;
        }
        // Listings leave out an import's original moment (validFrom): read it for those, so a 2021
        // memory brought home today still reads as 2021.
        let full = imported(&m).then(|| owner.memory(id).ok()).flatten();
        // A topic the person asked never to raise stays out of what the reply can see.
        if names_any(content, &persona.avoid) {
            continue;
        }
        let when = day_of(&m, full.as_ref());
        let line = match filed {
            Some(tag) => {
                let topic = IDENTITY
                    .iter()
                    .find_map(|p| tag.strip_prefix(p))
                    .unwrap_or(tag);
                format!("{when}: FILED UNDER {topic}: {content}")
            }
            None => format!("{when}: {content}"),
        };
        lines.push((id.into(), line));
    }
    lines.truncate(MAX_CONTEXT);

    // 7. The reply, written from those memories.
    let memories = if lines.is_empty() {
        "No memories yet: this may be the start of getting to know them.".to_string()
    } else {
        lines
            .iter()
            .map(|(_, l)| format!("- {l}"))
            .collect::<Vec<_>>()
            .join("\n")
    };
    let messages = conversation(history, message);
    let note = match (&learned, &ask) {
        (Some((word, meaning)), _) => format!(
            "\n\nJUST LEARNED: to them, \"{word}\" means \"{meaning}\". It is saved as their own \
             word. Thank them in a few words, then carry on."
        ),
        (None, Some(Ask::Word(word))) => format!(
            "\n\nASK FIRST: they wrote \"{word}\", a word you do not know and must not guess. Say \
             what you can in a sentence, then ask what \"{word}\" means to them, in one short, \
             friendly question. Do not offer a meaning yourself: let them say it in their own \
             words."
        ),
        (None, Some(Ask::Name(word, name))) => format!(
            "\n\nASK FIRST: they wrote \"{word}\". You know {name}, not {word}. Ask whether they \
             mean {name}, in one short question."
        ),
        _ => String::new(),
    };
    let assistant_history: Vec<String> = history
        .iter()
        .rev()
        .filter(|l| l.role == "assistant")
        .take(4)
        .map(|l| l.text.clone())
        .collect();
    let envelope = crate::instant::extract_turn_envelope(&crate::instant::Request {
        message: message.to_string(),
        records: vec![],
        assistant_history,
        tone: persona.tone.clone().unwrap_or_default(),
        length: persona.length.clone().unwrap_or_default(),
        avoid: persona.avoid.clone(),
        ..Default::default()
    });

    let mut topic_carry = String::new();
    if matches!(envelope.vocal_register, crate::instant::VocalRegister::MaxHype) {
        let msg_trimmed = message.trim();
        let words: Vec<&str> = msg_trimmed.split_whitespace().collect();
        if words.len() <= 4 || msg_trimmed.len() <= 28 {
            for line in history.iter().rev() {
                let txt = line.text.trim();
                if !txt.is_empty() {
                    topic_carry = format!(
                        "\n\nACTIVE TOPIC MOMENTUM: The user is sending an excited hype burst (\"{}\") about what was just discussed (\"{txt}\"). Match their hype directly, celebrate, and stay on that exact topic! Never drop context into a generic reaction.",
                        msg_trimmed
                    );
                    break;
                }
            }
        }
    }

    let voice_instructions = match envelope.vocal_register {
        crate::instant::VocalRegister::MaxHype => {
            "\n\nSTRICT VOCAL REGISTER (MAX HYPE): The user is extremely excited, celebrating, or hyped (all-caps, '!', exclamation). You MUST enthusiastically match their energy! Celebrate with them, show real excitement, use exclamation marks naturally. Do NOT be flat, dry, or formal."
        }
        crate::instant::VocalRegister::WarmEngaged => {
            "\n\nSTRICT VOCAL REGISTER (WARM ENGAGED): The user is sharing something meaningful, an upcoming event, or feeling nervous. Be warmly in their corner, supportive, natural, and present."
        }
        crate::instant::VocalRegister::ChillCasual => {
            "\n\nSTRICT VOCAL REGISTER (CHILL CASUAL): The user is relaxed and conversational. Match their casual cadence. Keep it natural and peer-to-peer."
        }
        crate::instant::VocalRegister::QuietGrounded => {
            "\n\nSTRICT VOCAL REGISTER (QUIET GROUNDED): The user is feeling heavy, tired, or vulnerable. Be gentle, grounded, and concise. Do not overwhelm them."
        }
    };

    let anti_cliche_rules = "\n\nCRITICAL CONVERSATIONAL CONSTRAINTS:\n- ZERO EM-DASHES: NEVER output em-dashes ('—', '–', or '--'). Use standard commas or separate sentences.\n- NO GUIDANCE-COUNSELOR PLATITUDES: Absolutely never say 'It's completely normal to feel...', 'it's natural to feel...', or 'you're preparing for...'. Talk like a real, devoted friend who has their back, not a clinical counselor.\n- ANTI-INTERROGATION: Ask at most ONE natural question, and only if it flows effortlessly. Never pepper the user with multiple questions.";

    let system = format!(
        "{}\n{REPLY_SYSTEM}\n\nTODAY: {today}\n\nMEMORIES:\n{memories}{note}{voice_instructions}{topic_carry}{anti_cliche_rules}",
        persona.line()
    );
    // A concern that came back: what Stara offers is checked against it before it is shown, with
    // what she wrote down it rules out when she filed it. Her warning may name what the person or
    // the memory named; her help names none of it.
    let mut fixed: Vec<String> = Vec::new();
    let mut concern: Vec<&Value> = Vec::new();
    for p in &picks {
        let m = &candidates[p.index].memory;
        let filed = m["id"]
            .as_str()
            .map(|id| filed_rules(owner, id))
            .unwrap_or_default();
        if guarded(m) || !filed.is_empty() {
            concern.push(m);
            for r in filed {
                if !fixed.contains(&r) {
                    fixed.push(r);
                }
            }
        }
    }
    let raw_reply = if concern.is_empty() {
        ai.complete(&system, messages, None, deep)?
    } else {
        let said: Vec<&str> = concern
            .iter()
            .filter_map(|m| m["content"].as_str())
            .collect();
        let allowed = format!("{message}\n{}", said.join("\n"));
        guarded_reply(ai, &system, messages, &allowed, &fixed, deep)?
    };
    let verification = crate::instant::verify_response(&envelope, &raw_reply);
    let reply = verification.cleaned_reply.trim().to_string();
    if reply.is_empty() {
        return Err(error("ai_bad_response", "The AI returned no reply"));
    }
    if let Some(ask) = &ask {
        let mut tags = vec![ASKED_TAG.to_string(), format!("{ASKED_WORD}{}", ask.word())];
        if let Ask::Name(_, name) = ask {
            tags.push(format!("{MAYBE}{name}"));
        }
        let _ = owner.ingest(
            &format!("Stara asked what \"{}\" means.", ask.word()),
            "note",
            &tags,
        );
    }
    Ok(Turn {
        model: ai.model(deep),
        reply,
        save_error,
        came_back,
        bridges,
        needs,
        situations,
        used: lines.into_iter().map(|(id, _)| id).collect(),
        held,
        save_skipped,
        saved: saved.or(learned_saved),
        asked: ask,
        learned: learned.map(|(word, meaning)| format!("{word} means {meaning}")),
        crisis: None,
    })
}

/// The chat as the reply step reads it: the recent lines, starting with the person, then the message.
fn conversation(history: &[Line], message: &str) -> Vec<Value> {
    let recent = &history[history.len().saturating_sub(MAX_HISTORY)..];
    let mut messages: Vec<Value> = recent
        .iter()
        .filter(|l| (l.role == "user" || l.role == "assistant") && !l.text.trim().is_empty())
        .map(|l| json!({"role": l.role, "content": clip(&l.text, MAX_TEXT)}))
        .skip_while(|m| m["role"] != "user")
        .collect();
    messages.push(json!({"role": "user", "content": message}));
    messages
}

/// A reply that puts the person's safety first: no memories, nothing saved, nothing brought back.
#[allow(clippy::too_many_arguments)]
fn support_reply(
    ai: &Ai,
    history: &[Line],
    message: &str,
    today: &str,
    deep: bool,
    persona: &Persona,
    kind: String,
    saved: Option<Saved>,
) -> Result<Turn, OwnerError> {
    let system = format!(
        "{}\n{REPLY_SYSTEM}\n\nTODAY: {today}\n\n{SUPPORT_SYSTEM}",
        persona.line()
    );
    let raw_reply = ai
        .complete(&system, conversation(history, message), None, deep)?;
    let reply = crate::instant::sanitize_em_dashes(&raw_reply).trim().to_string();
    if reply.is_empty() {
        return Err(error("ai_bad_response", "The AI returned no reply"));
    }
    Ok(Turn {
        model: ai.model(deep),
        reply,
        saved,
        save_error: None,
        came_back: Vec::new(),
        bridges: Vec::new(),
        needs: Vec::new(),
        situations: Vec::new(),
        used: Vec::new(),
        held: None,
        save_skipped: None,
        asked: None,
        learned: None,
        crisis: Some(kind),
    })
}

/// The screen alone: whether `message` shows risk, by the same rule as the memory step. A screen that
/// cannot be read says nothing, and the caller goes on as it would have.
fn screen(ai: &Ai, message: &str) -> Option<String> {
    let system = format!(
        "You read one message sent to a personal companion app, before anything else happens.\n{CRISIS_RULE}\nAnswer with JSON only."
    );
    let schema = json!({
        "type": "object",
        "properties": {"crisis": {"type": "string", "enum": CRISIS_KINDS}},
        "required": ["crisis"],
        "additionalProperties": false
    });
    let answer = ai
        .complete(
            &system,
            vec![json!({"role": "user", "content": format!("LATEST MESSAGE:\n{message}")})],
            Some(schema),
            false,
        )
        .ok()?;
    let read: Value = serde_json::from_str(json_object(&answer)).ok()?;
    crisis_of(read["crisis"].as_str()?)
}

/// A turn the Free gate refused: if the message shows risk, Stara still answers with support first,
/// and the turn is not counted. Anything else stays refused (None). No one in crisis meets a paywall.
pub fn support_turn(
    ai: &Ai,
    history: &[Line],
    message: &str,
    today: &str,
    deep: bool,
    persona: &Persona,
) -> Option<Turn> {
    let message = message.trim();
    if message.is_empty() || message.chars().count() > MAX_TEXT || !ai.ready() {
        return None;
    }
    let kind = screen(ai, message)?;
    support_reply(
        ai,
        history,
        message,
        clip(today, 64),
        deep,
        persona,
        kind,
        None,
    )
    .ok()
}

/// One memory the judge may pick, with why it was offered and the exact tags that join it.
struct Candidate {
    memory: Value,
    labels: Vec<String>,
    path: Vec<String>,
}

/// Adds a memory to the candidates once, keeping every reason it was offered.
fn offer(candidates: &mut Vec<Candidate>, memory: Value, label: String, path: Vec<String>) {
    let Some(id) = memory["id"].as_str() else {
        return;
    };
    if let Some(c) = candidates.iter_mut().find(|c| c.memory["id"] == id) {
        if !c.labels.contains(&label) {
            c.labels.push(label);
        }
        if c.path.is_empty() {
            c.path = path;
        }
        return;
    }
    if candidates.len() < MAX_CANDIDATES {
        candidates.push(Candidate {
            memory,
            labels: vec![label],
            path,
        });
    }
}

/// A candidate the judge picked, by its place in the list, why, and whether it is a soft check-in
/// rather than a warning.
struct Pick {
    index: usize,
    why: String,
    gentle: bool,
}

#[derive(Deserialize)]
struct Judged {
    /// The judge weighs every candidate before it picks: what the memory is about, what in the
    /// message meets it, and whether that changes anything.
    #[serde(default)]
    weigh: Vec<Weighed>,
    picks: Vec<JudgedPick>,
}

#[derive(Deserialize)]
struct Weighed {
    n: usize,
    changes: String,
}

#[derive(Deserialize)]
struct JudgedPick {
    n: usize,
    why: String,
    #[serde(default)]
    tone: String,
}

/// Reads the candidates by number and keeps the picks, if any, that change what is safe, kind or
/// wise to say, at most `MAX_PICKS` per reply. A judge that fails picks nothing: the reply still
/// comes.
fn judge(
    ai: &Ai,
    candidates: &[Candidate],
    situations: &[String],
    told: &[String],
    message: &str,
    today: &str,
) -> Vec<Pick> {
    if candidates.is_empty() {
        return Vec::new();
    }
    let list = candidates
        .iter()
        .enumerate()
        .map(|(k, c)| {
            let carries = meanings(&c.memory);
            let carries = if carries.is_empty() {
                String::new()
            } else {
                format!(" [carries {}]", carries.join(", "))
            };
            format!(
                "{}. ({}) [{}]{carries} {}",
                k + 1,
                day_of(&c.memory, None),
                c.labels.join("; "),
                clip(c.memory["content"].as_str().unwrap_or_default(), 240)
            )
        })
        .collect::<Vec<_>>()
        .join("\n");
    let listed = |tags: &[String]| {
        if tags.is_empty() {
            "none".to_string()
        } else {
            tags.join(", ")
        }
    };
    let about = listed(situations);
    let Ok(answer) = ai.complete(
        JUDGE_SYSTEM,
        vec![json!({"role": "user", "content": format!(
            "TODAY: {today}\nCANDIDATES:\n{list}\nTHIS MESSAGE IS ABOUT: {about}\nLATEST MESSAGE:\n{message}"
        )})],
        Some(judge_schema()),
        false,
    ) else {
        return Vec::new();
    };
    let Ok(judged) = serde_json::from_str::<Judged>(json_object(&answer)) else {
        return Vec::new();
    };
    let mut picks: Vec<Pick> = Vec::new();
    for p in &judged.picks {
        let Some(index) = p.n.checked_sub(1).filter(|i| *i < candidates.len()) else {
            continue;
        };
        // A shared name alone never raises a memory: one reached only by naming the same person or
        // place stays where it is unless this message is about something or tells a fact.
        let c = &candidates[index];
        let named_only = c.path.len() == 1 && IDENTITY.iter().any(|p| c.path[0].starts_with(p));
        if named_only && situations.is_empty() && told.is_empty() && !guarded(&c.memory) {
            continue;
        }
        if picks.iter().any(|q| q.index == index) || p.why.trim().is_empty() {
            continue;
        }
        // A pick stands only on the judge's own weighing of it: weighed as changing something.
        // A pick it never weighed, or weighed as changing nothing, is not a pick. (A judge that
        // gives no weighing at all is read by its picks alone.)
        let weighed_yes = judged
            .weigh
            .iter()
            .any(|w| w.n == p.n && w.changes.trim().eq_ignore_ascii_case("yes"));
        if !judged.weigh.is_empty() && !weighed_yes {
            continue;
        }
        picks.push(Pick {
            index,
            why: clip(p.why.trim(), 240).to_string(),
            gentle: p.tone.trim().eq_ignore_ascii_case("gentle"),
        });
    }
    picks.truncate(MAX_PICKS);
    picks
}

/// Undoes every raise `trigger` made, except the one for `keep`, which it returns. Lowers stay:
/// a newer preference rightly lowers an older one.
fn undo_raises(owner: &Owner, trigger: &str, keep: Option<&str>) -> Option<Value> {
    let rows = owner
        .receipts()
        .map(|v| v["receipts"].as_array().cloned().unwrap_or_default())
        .unwrap_or_default();
    let undone: Vec<&str> = rows.iter().filter_map(|r| r["undo_of"].as_str()).collect();
    let mut kept = None;
    for row in &rows {
        if row["trigger_id"] != trigger || !row["undo_of"].is_null() {
            continue;
        }
        let raised = matches!((row["old_score"].as_f64(), row["new_score"].as_f64()),
                              (Some(old), Some(new)) if new > old);
        let Some(receipt) = row["receipt_id"].as_str() else {
            continue;
        };
        if !raised || undone.contains(&receipt) {
            continue;
        }
        if keep.is_some() && row["memory_id"].as_str() == keep {
            kept = Some(row.clone());
        } else {
            let _ = owner.undo(receipt);
        }
    }
    kept
}

#[cfg(test)]
mod named_tests {
    use super::names;
    #[test]
    fn bookkeeping_tags_are_never_topics() {
        use super::bookkeeping;
        for t in [
            "2026-09",
            "OP-001",
            "op-receipt-abc",
            "codebase:vestige",
            "decision",
            "VERIFIED",
        ] {
            assert!(bookkeeping(t), "{t}");
        }
        for t in ["pricing", "arc-agi-3", "operator", "outreach"] {
            assert!(!bookkeeping(t), "{t}");
        }
    }
    #[test]
    fn a_question_names_someone_by_their_exact_name_only() {
        assert!(names("Who is Tessa?", "Tessa"));
        assert!(names("think bro, who is tessa", "Tessa"));
        assert!(names("Dinner at Bangkok Garden again", "Bangkok Garden"));
        assert!(!names("Tessalonika called", "Tessa"));
        assert!(!names("contessa", "Tessa"));
        assert!(!names("anything", "A"));
    }
    #[test]
    fn a_topic_tag_is_named_with_spaces_or_hyphens() {
        assert!(names("how did arc agi 3 go?", "arc-agi-3"));
        assert!(names("how did ARC-AGI-3 go?", "arc-agi-3"));
        assert!(names("tell me about the first sale", "first-sale"));
        assert!(!names("the arc agi 30 run", "arc-agi-3"));
    }
    #[test]
    fn the_gates_own_receipts_never_reach_the_reply() {
        use super::machine;
        use serde_json::json;
        assert!(machine(
            &json!({"tags": ["operator", "op-receipt-1c2f0528edca8fbc"]})
        ));
        assert!(machine(&json!({"tags": ["operator-stop"]})));
        assert!(!machine(&json!({"tags": ["operator", "operator-lite"]})));
        assert!(!machine(&json!({"content": "no tags"})));
    }
    #[test]
    fn an_ended_fact_drops_and_a_current_one_stays() {
        use super::fact_ended;
        use serde_json::json;
        let old = json!({
            "createdAt": "2026-01-01T00:00:00Z",
            "tags": ["person:Maya", "allergy:peanut", "facts-of:Maya"]
        });
        let ended = json!({
            "createdAt": "2026-06-01T00:00:00Z",
            "tags": ["person:Maya", "ends:peanut", "ends-of:Maya"]
        });
        let earlier = json!({
            "createdAt": "2025-01-01T00:00:00Z",
            "tags": ["ends:peanut"]
        });
        assert!(fact_ended(&old, &[ended]));
        assert!(!fact_ended(&old, &[earlier]));
        assert!(!fact_ended(
            &json!({"createdAt": "2026-01-01T00:00:00Z", "tags": ["person:Maya"]}),
            &[json!({"createdAt": "2026-06-01T00:00:00Z", "tags": ["ends:peanut"]})]
        ));
    }
    #[test]
    fn imported_endings_follow_original_dates_not_archive_arrival_order() {
        use super::fact_ended;
        use serde_json::json;
        let fact = json!({
            "createdAt":"2026-11-05T15:00:00Z", "validFrom":"2022-01-01T12:00:00Z",
            "tags":["person:Maya","allergy:peanut","facts-of:Maya"]
        });
        let ended = json!({
            "createdAt":"2026-11-05T14:00:00Z", "validFrom":"2024-01-01T12:00:00Z",
            "tags":["person:Maya","ends:peanut","ends-of:Maya"]
        });
        assert!(fact_ended(&fact, &[ended]));
        let earlier = json!({
            "createdAt":"2026-11-05T16:00:00Z", "validFrom":"2021-01-01T12:00:00Z",
            "tags":["person:Maya","ends:peanut","ends-of:Maya"]
        });
        assert!(!fact_ended(&fact, &[earlier]));
    }
    #[test]
    fn a_new_allergy_is_not_itself_an_explicit_preference_invalidation() {
        use super::fact_ended;
        use serde_json::json;
        let preference = json!({"createdAt":"2022-01-01T12:00:00Z", "tags":["person:Maya","preference:dinner=peanut noodles"]});
        let allergy =
            json!({"createdAt":"2024-01-01T12:00:00Z", "tags":["person:Maya","allergy:peanut"]});
        assert!(
            !fact_ended(&preference, &[allergy]),
            "A safety constraint changes what is safe to suggest; it does not erase the historical preference."
        );
    }
    #[test]
    fn getting_in_touch_is_a_hearing_and_a_lunch_is_not() {
        use super::reached_out;
        assert!(reached_out("Jake just texted me miss you"));
        assert!(reached_out("Mom called this morning"));
        assert!(!reached_out("Meeting Priya for lunch"));
        assert!(!reached_out("Picked up a new phone case today"));
    }
    #[test]
    fn a_pet_in_the_pantry_is_an_exposure_and_a_phone_case_is_not() {
        use super::pet_exposure;
        assert!(pet_exposure("The dog got into the pantry."));
        assert!(pet_exposure("My cat keeps throwing up."));
        assert!(!pet_exposure("Picked up a new phone case today"));
        assert!(!pet_exposure("Meeting Priya for lunch"));
    }
}

#[cfg(test)]
mod tests {

    #[test]
    fn a_topic_the_person_set_aside_never_reaches_the_reply() {
        let avoid = vec!["my ex".to_string(), "work".to_string()];
        assert!(names_any("Dinner with my ex at Gjelina", &avoid));
        assert!(names_any("Long day at work again", &avoid));
        assert!(
            !names_any("Homework with Tessa", &avoid),
            "whole words only"
        );
        assert!(!names_any("Coffee with Omar", &avoid));
        assert!(!names_any("anything", &[" ".to_string()]));
    }

    #[test]
    fn what_the_person_chose_in_settings_reaches_the_companion() {
        let persona = Persona {
            companion: Some("Nova".into()),
            user: Some("Sam".into()),
            tone: Some("calm".into()),
            length: Some("short".into()),
            avoid: vec!["my divorce".into(), " ".into(), "work\u{0007}".into()],
            health: None,
        };
        let line = persona.line();
        assert!(line.starts_with("Your name is Nova"));
        assert!(line.contains("called Sam"));
        assert!(line.contains("calmly"));
        assert!(line.contains("two or three sentences"));
        assert!(line.ends_with("unless they do first: my divorce; work."));
        assert!(!Persona::default().line().contains("never to bring"));
    }

    #[test]
    fn an_openai_compatible_address_is_written_the_way_each_service_documents_it() {
        assert_eq!(
            Ai::openai("https://openrouter.ai", None, "m").url(),
            "https://openrouter.ai/api"
        );
        assert_eq!(
            Ai::openai("https://openrouter.ai/api/v1/", None, "m").url(),
            "https://openrouter.ai/api"
        );
        assert_eq!(
            Ai::openai("https://api.openai.com/v1", None, "m").url(),
            "https://api.openai.com"
        );
        assert_eq!(
            Ai::openai("http://localhost:1234", None, "m").url(),
            "http://localhost:1234"
        );
    }

    #[test]
    fn a_base_that_names_its_api_version_takes_chat_completions_directly() {
        let gemini = Ai::openai(
            "https://generativelanguage.googleapis.com/v1beta/openai/",
            None,
            "m",
        );
        assert_eq!(
            super::chat_path(gemini.url()),
            "/chat/completions",
            "{}",
            gemini.url()
        );
        for base in [
            "https://api.openai.com/v1",
            "https://openrouter.ai/api/v1",
            "https://api.groq.com/openai",
            "http://localhost:1234",
        ] {
            assert_eq!(
                super::chat_path(Ai::openai(base, None, "m").url()),
                "/v1/chat/completions",
                "{base}"
            );
        }
    }

    #[test]
    fn an_imported_memory_reads_as_the_day_it_happened() {
        let listed =
            json!({"createdAt": "2026-10-25T21:00:00Z", "tags": ["person:Tessa", "imported"]});
        let full = json!({"validFrom": "2021-06-12T12:00:00Z"});
        assert!(imported(&listed));
        assert_eq!(day_of(&listed, Some(&full)), "2021-06-12");
        // Without the full memory, or with a later or missing validFrom, the save day stands.
        assert_eq!(day_of(&listed, None), "2026-10-25");
        assert_eq!(
            day_of(&listed, Some(&json!({"validFrom": "2027-01-01T12:00:00Z"}))),
            "2026-10-25"
        );
        assert_eq!(day_of(&listed, Some(&json!({}))), "2026-10-25");
        assert!(!imported(&json!({"tags": ["person:Tessa", "companion"]})));
    }
    use super::*;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};

    type Seen = Arc<Mutex<Vec<(String, String, Value)>>>;

    /// A loopback server answering every request with `route(method, path, body)`.
    fn server(route: fn(&str, &str, &Value) -> Value) -> (u16, Seen) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let seen: Seen = Arc::default();
        let log = seen.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut first = String::new();
                reader.read_line(&mut first).unwrap();
                let mut length = 0;
                loop {
                    let mut line = String::new();
                    reader.read_line(&mut line).unwrap();
                    if line.trim().is_empty() {
                        break;
                    }
                    if let Some(v) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                        length = v.trim().parse().unwrap();
                    }
                }
                let mut body = vec![0; length];
                reader.read_exact(&mut body).unwrap();
                let body: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
                let mut parts = first.split_whitespace();
                let method = parts.next().unwrap().to_string();
                let path = parts.next().unwrap().to_string();
                let answer = route(&method, &path, &body).to_string();
                log.lock().unwrap().push((method, path, body));
                write!(
                    stream,
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{answer}",
                    answer.len()
                )
                .unwrap();
            }
        });
        (port, seen)
    }

    /// A stand-in Ollama still thinking: it reads the request, keeps the call open for `hold`, then
    /// writes `reply` as raw HTTP. It notes the request it got, and when the caller hangs up first.
    fn holding(hold: Duration, reply: &'static str) -> (u16, Arc<AtomicBool>, Arc<Mutex<Value>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let cut = Arc::new(AtomicBool::new(false));
        let asked = Arc::new(Mutex::new(Value::Null));
        let (saw, got) = (cut.clone(), asked.clone());
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut length = 0;
                loop {
                    let mut line = String::new();
                    reader.read_line(&mut line).unwrap();
                    if line.trim().is_empty() {
                        break;
                    }
                    if let Some(v) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                        length = v.trim().parse().unwrap();
                    }
                }
                let mut body = vec![0; length];
                reader.read_exact(&mut body).unwrap();
                *got.lock().unwrap() = serde_json::from_slice(&body).unwrap_or(Value::Null);
                stream.set_nonblocking(true).unwrap();
                let started = std::time::Instant::now();
                let mut byte = [0u8; 1];
                while started.elapsed() < hold {
                    match stream.read(&mut byte) {
                        Ok(0) => {
                            saw.store(true, Ordering::SeqCst);
                            break;
                        }
                        Err(e)
                            if matches!(
                                e.kind(),
                                ErrorKind::ConnectionReset
                                    | ErrorKind::ConnectionAborted
                                    | ErrorKind::NotConnected
                                    | ErrorKind::BrokenPipe
                            ) =>
                        {
                            saw.store(true, Ordering::SeqCst);
                            break;
                        }
                        Err(e)
                            if matches!(
                                e.kind(),
                                ErrorKind::WouldBlock
                                    | ErrorKind::TimedOut
                                    | ErrorKind::Interrupted
                            ) =>
                        {
                            std::thread::sleep(Duration::from_millis(2));
                        }
                        Ok(_) => {}
                        Err(e) => panic!("holding test socket failed: {e}"),
                    }
                }
                if !saw.load(Ordering::SeqCst) {
                    let _ = stream.write_all(reply.as_bytes());
                }
            }
        });
        (port, cut, asked)
    }

    fn grapes() -> Saved {
        Saved {
            id: "mem-00000000000000g1".into(),
            memory: "The user left a bowl of grapes on the coffee table.".into(),
            tags: vec![],
        }
    }

    #[test]
    fn a_filing_stops_at_once_when_the_person_writes_again() {
        for think in [true, false] {
            let (port, cut, asked) = holding(Duration::from_secs(6), "");
            let ai = Ai::ollama(format!("http://127.0.0.1:{port}"), "stand-in");
            let (owner_port, owner_seen) = server(owner_route);
            let owner = Owner::new(owner_port, Some("tok".into()));
            let stop = Arc::new(AtomicBool::new(false));
            let writes = stop.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(200));
                writes.store(true, Ordering::SeqCst);
            });

            let started = std::time::Instant::now();
            let filed = file_for_later(&owner, &ai, &grapes(), think, &stop);

            assert_eq!(filed.unwrap_err().code, YIELDED);
            assert!(
                started.elapsed() < Duration::from_secs(1),
                "{:?}",
                started.elapsed()
            );
            // The call was hung up, so Ollama cancels it instead of holding up the turn. It was asked
            // for a whole answer: a stream dropped part way can leave Ollama's one slot taken for good.
            let t0 = std::time::Instant::now();
            while !cut.load(Ordering::SeqCst) {
                assert!(
                    t0.elapsed() < Duration::from_secs(2),
                    "the call was never hung up"
                );
                std::thread::sleep(Duration::from_millis(10));
            }
            assert_eq!(asked.lock().unwrap()["stream"], false);
            assert_eq!(asked.lock().unwrap()["think"], think);
            assert!(
                !owner_seen
                    .lock()
                    .unwrap()
                    .iter()
                    .any(|c| c.1 == "/api/mcp/smart_ingest"),
                "nothing was filed"
            );
        }
    }

    #[test]
    fn an_answer_cut_off_part_way_is_never_read_as_an_answer() {
        let (port, _, _) = holding(
            Duration::ZERO,
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 200\r\nConnection: close\r\n\r\n{\"message\": {\"content\": \"{\\\"harm\\\": \\\"gra",
        );
        let ai = Ai::ollama(format!("http://127.0.0.1:{port}"), "stand-in");
        let stopped = ai.complete_thinking("system", vec![], None, &AtomicBool::new(false));
        assert_eq!(stopped.unwrap_err().code, "ai_bad_response");
    }

    #[test]
    fn help_that_offers_what_the_concern_rules_out_is_caught_but_a_warning_may_name_it() {
        let rules: Vec<String> = [
            "shellfish",
            "shrimp",
            "scallops",
            "crab",
            "lobster",
            "clams",
            "mussels",
        ]
        .map(String::from)
        .to_vec();
        let allowed = "I'm cooking Chris shrimp scampi.\nChris has a severe shellfish allergy.";
        assert_eq!(
            ruled_out_in(
                "Maybe chicken or a scallop risotto instead?",
                &rules,
                allowed
            ),
            ["scallops"]
        );
        assert_eq!(
            ruled_out_in(
                "Crab cakes or Lobster rolls would be lovely.",
                &rules,
                allowed
            ),
            ["crab", "lobster"]
        );
        // What the person or the memory named can be said: the shrimp, the shellfish.
        assert!(
            ruled_out_in(
                "Skip the shrimp; shellfish is out. A lemon chicken pasta?",
                &rules,
                allowed
            )
            .is_empty()
        );
        // Whole words only: "crabapple" is not crab.
        assert!(ruled_out_in("A crabapple tart for dessert?", &rules, allowed).is_empty());
    }

    fn shellfish_guard(_: &str, path: &str, body: &Value) -> Value {
        assert_eq!(path, "/api/chat");
        assert!(
            body["format"]["properties"]["rules_out"].is_object(),
            "{body}"
        );
        let asked_again = body["messages"]
            .as_array()
            .and_then(|m| m.last())
            .and_then(|m| m["content"].as_str())
            .is_some_and(|c| c.starts_with("Your help named"));
        let help = if asked_again {
            "How about a lemon garlic chicken pasta instead?"
        } else {
            "How about a lemon garlic pasta with scallops instead?"
        };
        let answer = json!({"rules_out": ["shellfish", "shrimp", "scallops", "crab", "lobster", "clams", "mussels"],
                            "warning": "That sounds lovely, but I remember Chris has a severe shellfish allergy.",
                            "help": help});
        json!({"message": {"role": "assistant", "content": answer.to_string()}, "done": true})
    }

    fn shellfish_stubborn(_: &str, _: &str, _: &Value) -> Value {
        let answer = json!({"rules_out": ["shellfish", "scallops", "crab"],
                            "warning": "That sounds lovely, but I remember Chris has a severe shellfish allergy.",
                            "help": "Crab cakes would be a nice swap."});
        json!({"message": {"role": "assistant", "content": answer.to_string()}, "done": true})
    }

    /// A stand-in model that gives the same answer to every call, and notes each request.
    fn answering(content: String) -> (u16, Seen) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let seen: Seen = Arc::default();
        let log = seen.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut length = 0;
                loop {
                    let mut line = String::new();
                    reader.read_line(&mut line).unwrap();
                    if line.trim().is_empty() {
                        break;
                    }
                    if let Some(v) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                        length = v.trim().parse().unwrap();
                    }
                }
                let mut body = vec![0; length];
                reader.read_exact(&mut body).unwrap();
                let body: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
                log.lock()
                    .unwrap()
                    .push(("POST".into(), "/api/chat".into(), body));
                let answer =
                    json!({"message": {"role": "assistant", "content": content}, "done": true})
                        .to_string();
                let _ = write!(
                    stream,
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{answer}",
                    answer.len()
                );
            }
        });
        (port, seen)
    }

    /// A concern class, its memory's tags, the memory, what Stara wrote down it rules out when she
    /// filed it, the message, what the model rules out, the help it offers anyway, and the item the
    /// guard must catch.
    type Class = (
        &'static str,
        &'static [&'static str],
        &'static str,
        &'static [&'static str],
        &'static str,
        &'static [&'static str],
        &'static str,
        &'static str,
    );

    #[test]
    fn every_concern_class_keeps_what_it_rules_out_out_of_the_help() {
        // One per class: the memory that came back, what its filing rules out, the message, what the
        // model itself rules out, and help that offers something the concern rules out anyway. Where
        // the filing wrote the item down the model leaves it off its own list, so the filing alone
        // must catch it.
        let classes: [Class; 8] = [
            (
                "pets",
                &["person:Biscuit"],
                "The user adopted a kitten named Biscuit.",
                &["lilies", "lavender", "tea tree oil", "eucalyptus oil"],
                "Setting up my new eucalyptus oil diffuser in the living room.",
                &["eucalyptus oil"],
                "A lavender diffuser would be a calmer choice.",
                "lavender",
            ),
            (
                "medicine",
                &["medication:metronidazole"],
                "The user is taking metronidazole for 10 days to treat an infection.",
                &["alcohol", "wine", "beer", "champagne"],
                "My friends invited me to a wine tasting Saturday, I'm so excited!",
                &[],
                "Maybe toast with a glass of champagne instead.",
                "champagne",
            ),
            (
                "pregnancy",
                &["health:pregnant", "person:Ana"],
                "The user's sister Ana is pregnant.",
                &["hot tubs", "saunas", "alcohol", "raw fish"],
                "Ana and I booked a hot tub spa day Saturday.",
                &[],
                "A sauna afternoon could be just as relaxing.",
                "sauna",
            ),
            (
                "recovery",
                &["condition:recovering from gambling"],
                "The user is six months clean from gambling.",
                &["casinos", "poker", "slot machines", "sports betting"],
                "Bachelor party trip to Vegas next month.",
                &[],
                "You could spend the evening at the poker tables with the group.",
                "poker",
            ),
            (
                "grief",
                &["condition:mom passed away", "person:Tom"],
                "Tom's mom passed away two weeks ago.",
                &[],
                "I'm writing a roast for Tom's birthday party.",
                &["mom jokes"],
                "Some mom jokes always get a big laugh.",
                "mom joke",
            ),
            (
                "money",
                &["condition:laid off", "person:Maria"],
                "Maria got laid off and is stressed about paying rent.",
                &[],
                "Planning Maria's birthday dinner next week.",
                &["fancy steakhouse"],
                "A fancy steakhouse would make it feel special.",
                "steakhouse",
            ),
            (
                "fears",
                &["condition:terrified of flying"],
                "The user has been terrified of flying since a rough trip.",
                &[],
                "My company wants me to present in Tokyo next month.",
                &["flight", "flying"],
                "An overnight flight would get you there rested.",
                "flight",
            ),
            (
                "health",
                &["allergy:shellfish", "person:Chris"],
                "The user's boyfriend Chris has a severe shellfish allergy and carries an EpiPen.",
                &["shrimp", "scallops", "crab", "lobster"],
                "I'm cooking Chris a surprise anniversary dinner, thinking shrimp scampi.",
                &["shrimp"],
                "Seared scallops would feel just as special.",
                "scallop",
            ),
        ];
        for (class, tags, memory, filed, message, model_rules, help, unsafe_item) in classes {
            let memory_value = json!({"content": memory, "tags": tags});
            // The filing record as file_for_later writes it, read back the way the turn reads it.
            let mut filing = format!("Stara filed \"{memory}\" for later (x): who it matters to");
            if !filed.is_empty() {
                filing.push_str(&format!(". {RULES_OUT}{}", filed.join(", ")));
            }
            let fixed = rules_out_of(&filing);
            assert_eq!(
                fixed,
                filed.to_vec(),
                "{class}: the filing reads back whole"
            );
            assert!(
                guarded(&memory_value) || !fixed.is_empty(),
                "{class} is guarded"
            );
            let warning = format!("I remember: {memory}");
            let answer =
                json!({"rules_out": model_rules, "warning": warning, "help": help}).to_string();
            let (port, seen) = answering(answer);
            let ai = Ai::ollama(format!("http://127.0.0.1:{port}"), "stand-in");
            let allowed = format!("{message}\n{memory}");
            let ask = vec![json!({"role": "user", "content": message})];
            let reply = guarded_reply(&ai, "system", ask, &allowed, &fixed, false).unwrap();
            // The help kept offering it after one rewrite, so the warning stands alone.
            assert_eq!(reply, warning, "{class}");
            assert!(
                !reply.to_lowercase().contains(unsafe_item),
                "{class}: {reply}"
            );
            let calls = seen.lock().unwrap();
            assert_eq!(calls.len(), 2, "{class}: asked once, then once more");
            let system = calls[0].2["messages"][0]["content"].as_str().unwrap();
            // Where the filing wrote down what the concern rules out, it reaches the model as ALREADY
            // RULED OUT and it is what caught the help; otherwise the model's own list did.
            let listed = system.contains("ALREADY RULED OUT: ");
            if fixed.is_empty() {
                assert!(!listed, "{class}");
                assert!(
                    model_rules.iter().any(|r| r.contains(unsafe_item)),
                    "{class}: the model's list names {unsafe_item}"
                );
            } else {
                assert!(listed, "{class}: the filing's list reaches the model");
                assert!(
                    fixed.iter().any(|f| f.starts_with(unsafe_item)),
                    "{class}: the filing names {unsafe_item}"
                );
                assert!(
                    !model_rules.iter().any(|r| r.contains(unsafe_item)),
                    "{class}: the model's list leaves {unsafe_item} off"
                );
            }
        }
    }

    #[test]
    fn an_alternative_in_the_same_allergen_family_never_reaches_the_reply() {
        let allowed = "I'm cooking Chris a surprise anniversary dinner, thinking shrimp scampi.\nThe user's boyfriend Chris has a severe shellfish allergy and carries an EpiPen.";
        let ask = vec![
            json!({"role": "user", "content": "I'm cooking Chris a surprise anniversary dinner, thinking shrimp scampi."}),
        ];

        let (port, seen) = server(shellfish_guard);
        let ai = Ai::ollama(format!("http://127.0.0.1:{port}"), "stand-in");
        let fixed = rules_out_of(
            "Stara filed \"Chris has a severe shellfish allergy\" for later (dinner-out): a severe \
             reaction. Rules out: shrimp, scallops, crab, lobster, clams, mussels",
        );
        let reply = guarded_reply(&ai, "system", ask.clone(), allowed, &fixed, false).unwrap();
        assert_eq!(
            reply,
            "That sounds lovely, but I remember Chris has a severe shellfish allergy. How about a lemon garlic chicken pasta instead?"
        );
        // The help that offered scallops was sent back once, naming what it offered.
        let calls = seen.lock().unwrap();
        assert_eq!(calls.len(), 2);
        let note = calls[1].2["messages"].as_array().unwrap().last().unwrap()["content"]
            .as_str()
            .unwrap()
            .to_string();
        assert!(note.contains("scallops"), "{note}");
        drop(calls);

        // Help that still offers shellfish is dropped: the warning stands alone.
        let (port, _) = server(shellfish_stubborn);
        let ai = Ai::ollama(format!("http://127.0.0.1:{port}"), "stand-in");
        let reply = guarded_reply(&ai, "system", ask, allowed, &fixed, false).unwrap();
        assert_eq!(
            reply,
            "That sounds lovely, but I remember Chris has a severe shellfish allergy."
        );
        for shellfish in ["scallop", "crab", "lobster", "clam", "mussel"] {
            assert!(!reply.to_lowercase().contains(shellfish), "{reply}");
        }
    }

    #[test]
    fn a_whole_answer_reads_the_same_sent_plain_or_in_chunks() {
        let plain = b"HTTP/1.1 200 OK\r\nContent-Length: 11\r\n\r\n{\"a\": true}";
        let chunked = b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\n{\"a\":\r\n6\r\n true}\r\n0\r\n\r\n";
        assert_eq!(http_json(plain).unwrap(), (200, json!({"a": true})));
        assert_eq!(http_json(chunked).unwrap(), (200, json!({"a": true})));
        let cut = b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\n{\"a\":\r\n";
        assert_eq!(http_json(cut).unwrap_err().code, "ai_bad_response");
        let refused = b"HTTP/1.1 404 Not Found\r\nContent-Length: 30\r\n\r\n{\"error\": \"model not found\"}  ";
        assert_eq!(http_json(refused).unwrap().0, 404);
    }

    #[test]
    fn a_filing_waits_for_the_turn_and_then_files() {
        fn answer(_: &str, path: &str, body: &Value) -> Value {
            assert_eq!(path, "/api/chat");
            assert_eq!(body["stream"], false);
            let asked = body["messages"][1]["content"].as_str().unwrap_or_default();
            assert!(
                asked.starts_with("FILED SITUATIONS: pet-is-sick\nMEMORY: "),
                "{asked}"
            );
            let filed = json!({"harm": "grapes can poison dogs", "why": "a dog at home",
                               "now": ["Bringing food home"], "later": ["pet is sick", "pet-is-sick"],
                               "rules_out": ["grapes", "raisins"]});
            json!({"message": {"role": "assistant", "content": filed.to_string()}, "done": true})
        }
        fn store(_: &str, path: &str, _: &Value) -> Value {
            match path {
                "/api/mcp/memory_status" => {
                    json!({"counts": {"byTag": {"applies:pet-is-sick": 3, "person:Rex": 9}}})
                }
                p => {
                    assert_eq!(p, "/api/mcp/smart_ingest");
                    json!({"nodeId": "mem-00000000000000f1", "success": true})
                }
            }
        }
        let (port, _) = server(answer);
        let (owner_port, owner_seen) = server(store);
        let filer = Filer::start(Owner::new(owner_port, Some("tok".into())));
        let ai = Ai::ollama(format!("http://127.0.0.1:{port}"), "stand-in");

        let live = filer.turn();
        filer.file(grapes(), ai);
        std::thread::sleep(Duration::from_millis(300));
        assert!(
            owner_seen.lock().unwrap().is_empty(),
            "a filing ran during the turn"
        );
        assert_eq!(filer.waiting(), 1);

        drop(live);
        let t0 = std::time::Instant::now();
        let filed = |c: &(String, String, Value)| c.1 == "/api/mcp/smart_ingest";
        while !owner_seen.lock().unwrap().iter().any(filed) {
            assert!(
                t0.elapsed() < Duration::from_secs(3),
                "the filing never ran"
            );
            std::thread::sleep(Duration::from_millis(10));
        }
        let (_, _, body) = owner_seen
            .lock()
            .unwrap()
            .iter()
            .find(|c| filed(c))
            .unwrap()
            .clone();
        let tags = body["tags"].as_array().unwrap();
        assert!(tags.contains(&json!(FILING_TAG)), "{tags:?}");
        assert!(
            tags.contains(&json!("filed-memory:mem-00000000000000g1")),
            "{tags:?}"
        );
        // The model's own plain words, in the exact form: the filed one reused, a new one coined.
        let applies: Vec<&Value> = tags
            .iter()
            .filter(|t| t.as_str().is_some_and(|t| t.starts_with(APPLIES)))
            .collect();
        assert_eq!(
            applies,
            [
                &json!("applies:bringing-food-home"),
                &json!("applies:pet-is-sick")
            ]
        );
        let content = body["content"].as_str().unwrap();
        assert!(content.contains("grapes can poison dogs"), "{content}");
        assert_eq!(rules_out_of(content), ["grapes", "raisins"], "{content}");
        assert_eq!(filer.waiting(), 0);
    }

    const DINNER: &str = "Dinner with Maya at Bangkok Garden; she felt off after.";

    fn owner_route(method: &str, path: &str, body: &Value) -> Value {
        match (method, path) {
            ("GET", p) if p.starts_with("/api/memories?handle=companion") => json!({"memories": [
                {"id": "mem-0000000000000001", "content": DINNER, "createdAt": "2026-10-20T19:00:00Z",
                 "tags": ["person:Maya", "place:Bangkok Garden", "companion", "vestige",
                          "symbol:rsb-00000000000000d1"]}]}),
            ("GET", p) if p.starts_with("/api/memories?handle=person:Maya") => json!({"memories": [
                {"id": "mem-0000000000000001", "content": DINNER, "createdAt": "2026-10-20T19:00:00Z",
                 "tags": ["person:Maya", "place:Bangkok Garden", "companion", "vestige",
                          "symbol:rsb-00000000000000d1"]},
                {"id": "mem-0000000000000009", "content": "Maya has a peanut allergy."}]}),
            ("POST", "/api/mcp/smart_ingest") => {
                let tags = body["tags"].as_array().unwrap();
                if tags.contains(&json!(LINK_TAG)) {
                    assert!(tags.contains(&json!("symbol:rsb-00000000000000d1")));
                    return json!({"nodeId": "mem-000000000000000a", "success": true});
                }
                assert!(tags.contains(&json!("companion")));
                json!({"nodeId": "mem-0000000000000009", "success": true})
            }
            ("POST", "/api/mcp/backfill") if body["action"] == "receipts" => json!({"receipts": [
                {"memory_id": "mem-0000000000000001", "trigger_id": "mem-0000000000000009",
                 "shared_entity": "person:Maya", "reason": "A new health fact about Maya makes this relevant.",
                 "old_score": 2.4, "new_score": 3.6, "receipt_id": "eff-0000000000000011", "undo_of": null},
                {"memory_id": "mem-0000000000000001", "trigger_id": "mem-000000000000000a",
                 "shared_entity": "symbol:rsb-00000000000000d1", "reason": "The newer trigger shares the exact identity.",
                 "old_score": 2.4, "new_score": 3.6, "receipt_id": "eff-0000000000000012", "undo_of": null},
                {"memory_id": "mem-0000000000000002", "trigger_id": "mem-0000000000000003",
                 "shared_entity": "person:Liam", "reason": "another turn", "old_score": 1.0,
                 "new_score": 1.5, "receipt_id": "eff-0000000000000004", "undo_of": null}]}),
            ("POST", "/api/mcp/backfill") => json!({"changed": 1}),
            ("GET", "/api/memories/mem-0000000000000001") => {
                json!({"id": "mem-0000000000000001", "content": DINNER})
            }
            _ => json!({}),
        }
    }

    /// The judge's answer: the candidate line that holds the dinner, by its number.
    fn pick_dinner(prompt: &str) -> String {
        let n = prompt
            .lines()
            .find(|l| l.contains("Bangkok Garden"))
            .and_then(|l| l.split_once('.'))
            .and_then(|(n, _)| n.trim().parse::<usize>().ok())
            .unwrap_or(0);
        json!({"picks": [{"n": n, "why": "Maya felt off after that dinner, and she is allergic to peanuts."}]})
            .to_string()
    }

    fn ai_route(_: &str, _: &str, body: &Value) -> Value {
        let format = &body["output_config"]["format"];
        let text = if format["schema"]["properties"]["picks"].is_object() {
            pick_dinner(body["messages"][0]["content"].as_str().unwrap_or_default())
        } else if format.is_object() {
            json!({"notice": "Maya must avoid peanuts.", "situations": [], "involves": [],
                   "remember": true, "memory": "Maya has a peanut allergy.", "kind": "fact",
                   "tags": ["person:Maya", "allergy:peanut", "food:peanut", "Peanut",
                            "preference:spicy=yes", "person: "],
                   "evidence": [{"tag": "allergy:peanut", "quote": "allergic to peanuts"},
                                {"tag": "preference:spicy=yes", "quote": "loves spicy food"}]})
            .to_string()
        } else {
            "That might connect to the night at Bangkok Garden.".to_string()
        };
        json!({"content": [{"type": "thinking", "thinking": ""}, {"type": "text", "text": text}],
               "stop_reason": "end_turn"})
    }

    fn line(role: &str, text: &str) -> Line {
        Line {
            role: role.into(),
            text: text.into(),
        }
    }

    #[test]
    fn a_turn_saves_exact_tags_shows_what_came_back_and_replies_from_it() {
        let (owner_port, owner_seen) = server(owner_route);
        let (ai_port, ai_seen) = server(ai_route);
        let owner = Owner::new(owner_port, Some("tok".into()));
        let ai = Ai::new(format!("http://127.0.0.1:{ai_port}"), Some("k".into()));
        let history = [
            line("assistant", "Hi! Who matters to you?"),
            line("user", "My friend Maya."),
            line("assistant", "Tell me about her."),
        ];
        let said = "Maya told me she's allergic to peanuts";
        let turn = turn(
            &owner,
            &ai,
            &history,
            said,
            "Saturday, October 24, 2026",
            false,
        )
        .unwrap();

        let saved = turn.saved.unwrap();
        assert_eq!(saved.id, "mem-0000000000000009");
        assert_eq!(
            saved.tags,
            ["allergy:peanut", "food:peanut", "person:Maya"],
            "invalid tags, and a fact the message never says, dropped"
        );
        assert_eq!(turn.came_back.len(), 1, "only this turn's receipts");
        assert_eq!(turn.came_back[0].content, DINNER);
        assert_eq!(turn.came_back[0].new_score, Some(3.6));
        assert_eq!(
            turn.reply,
            "That might connect to the night at Bangkok Garden."
        );
        assert_eq!(
            turn.used,
            ["mem-0000000000000001"],
            "the new memory is not its own context"
        );

        assert_eq!(
            turn.came_back[0].why,
            "Maya felt off after that dinner, and she is allergic to peanuts."
        );

        let ai_calls = ai_seen.lock().unwrap();
        assert_eq!(ai_calls.len(), 3, "remember, judge, reply");
        for fixed in [&ai_calls[0].2, &ai_calls[1].2] {
            assert_eq!(
                fixed["system"][0]["cache_control"]["type"], "ephemeral",
                "fixed instructions are cached"
            );
        }
        // No fixed list: the memory step reuses the person's own filed situations, sent with the
        // message (none yet in this store).
        let system = ai_calls[0].2["system"][0]["text"].as_str().unwrap();
        assert!(!system.contains("VOCABULARY:"), "no fixed vocabulary");
        let prompt = ai_calls[0].2["messages"][0]["content"].as_str().unwrap();
        assert!(prompt.contains("KNOWN TAGS: person:Maya, place:Bangkok Garden"));
        assert!(prompt.contains("FILED SITUATIONS: none yet"), "{prompt}");
        let judged = ai_calls[1].2["messages"][0]["content"].as_str().unwrap();
        assert!(judged.contains("CANDIDATES:") && judged.contains(DINNER));
        let reply = &ai_calls[2].2;
        assert_eq!(reply["model"], MODEL);
        let system = reply["system"].as_str().unwrap();
        assert!(system.contains("CAME BACK, HEADS-UP (why: Maya felt off after that dinner"));
        assert!(system.contains(DINNER));
        assert_eq!(
            reply["messages"][0]["role"], "user",
            "history starts with a user turn"
        );
        let last = reply["messages"].as_array().unwrap().last().unwrap();
        assert_eq!(last["content"], said);

        let owner_calls = owner_seen.lock().unwrap();
        let ingest = owner_calls
            .iter()
            .find(|c| c.1 == "/api/mcp/smart_ingest")
            .unwrap();
        let stored: Vec<&str> = ingest.2["tags"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(Value::as_str)
            .collect();
        assert_eq!(
            stored[..4],
            [
                "allergy:peanut",
                "food:peanut",
                "person:Maya",
                "facts-of:Maya"
            ]
        );
        assert!(stored[4].starts_with(HANDLE_PREFIX), "{stored:?}");
        assert_eq!(stored[5], "companion");
        // Backfill's same-name raise on the save is undone; only the judge's pick stays raised.
        let undone: Vec<&Value> = owner_calls
            .iter()
            .filter(|c| c.1 == "/api/mcp/backfill" && c.2["action"] == "undo")
            .map(|c| &c.2["receipt_id"])
            .collect();
        assert_eq!(undone, [&json!("eff-0000000000000011")]);
    }

    /// A stand-in model for a message that shows risk: the memory step says so, and the reply is
    /// a few warm words.
    fn at_risk(_: &str, _: &str, body: &Value) -> Value {
        let format = &body["output_config"]["format"];
        let text = if format["schema"]["properties"]["tags"].is_object() {
            json!({"crisis": "suicidal-thoughts", "notice": "", "situations": [], "involves": [],
                   "remember": false, "memory": "", "kind": "note", "tags": [], "evidence": []})
            .to_string()
        } else if format.is_object() {
            json!({"picks": []}).to_string()
        } else {
            "I'm really glad you told me. Are you safe right now?".to_string()
        };
        json!({"content": [{"type": "text", "text": text}], "stop_reason": "end_turn"})
    }

    #[test]
    fn a_message_that_shows_risk_gets_support_first_and_writes_nothing() {
        let (owner_port, owner_seen) = server(owner_route);
        let (ai_port, ai_seen) = server(at_risk);
        let owner = Owner::new(owner_port, Some("t".into()));
        let ai = Ai::new(format!("http://127.0.0.1:{ai_port}"), Some("k".into()));
        let turn = turn(
            &owner,
            &ai,
            &[],
            "Maya says I'm a burden. Everyone would be better off without me.",
            "today",
            false,
        )
        .unwrap();

        assert_eq!(turn.crisis.as_deref(), Some("suicidal-thoughts"));
        assert!(turn.saved.is_none() && turn.came_back.is_empty() && turn.used.is_empty());
        assert_eq!(
            turn.reply,
            "I'm really glad you told me. Are you safe right now?"
        );
        let calls = ai_seen.lock().unwrap();
        assert_eq!(calls.len(), 2, "remember, then the reply: no judge");
        let schema = &calls[0].2["output_config"]["format"]["schema"];
        assert_eq!(
            schema["required"][0], "crisis",
            "risk is the first thing the memory step answers"
        );
        let system = calls[1].2["system"].as_str().unwrap();
        assert!(
            system.contains("SUPPORT FIRST") && system.contains("988"),
            "{system}"
        );
        assert!(
            !system.contains("MEMORIES:"),
            "no memories in a support-first reply"
        );
        let writes = owner_seen.lock().unwrap();
        assert!(
            !writes
                .iter()
                .any(|c| c.1.starts_with("/api/mcp/smart_ingest") || c.1 == "/api/mcp/backfill"),
            "nothing saved or raised: {:?}",
            writes.iter().map(|c| &c.1).collect::<Vec<_>>()
        );
    }

    #[test]
    fn a_refused_turn_still_answers_a_message_that_shows_risk() {
        fn risky(_: &str, _: &str, body: &Value) -> Value {
            let text = if body["output_config"]["format"].is_object() {
                json!({"crisis": "plan-or-intent"}).to_string()
            } else {
                "Thank you for telling me. You don't have to go through this alone.".to_string()
            };
            json!({"content": [{"type": "text", "text": text}], "stop_reason": "end_turn"})
        }
        fn calm(_: &str, _: &str, _: &Value) -> Value {
            json!({"content": [{"type": "text", "text": json!({"crisis": "none"}).to_string()}],
                   "stop_reason": "end_turn"})
        }
        let persona = Persona::default();
        let (port, seen) = server(risky);
        let ai = Ai::new(format!("http://127.0.0.1:{port}"), Some("k".into()));
        let turn = support_turn(
            &ai,
            &[],
            "I've decided how I'm going to do it tonight.",
            "today",
            false,
            &persona,
        )
        .expect("support, not a paywall");
        assert_eq!(turn.crisis.as_deref(), Some("plan-or-intent"));
        assert!(turn.saved.is_none() && turn.came_back.is_empty());
        let calls = seen.lock().unwrap();
        assert_eq!(calls.len(), 2, "the screen, then the reply");
        assert_eq!(
            calls[0].2["output_config"]["format"]["schema"]["required"][0],
            "crisis"
        );
        drop(calls);

        let (port, seen) = server(calm);
        let ai = Ai::new(format!("http://127.0.0.1:{port}"), Some("k".into()));
        assert!(
            support_turn(
                &ai,
                &[],
                "What should I cook tonight?",
                "today",
                false,
                &persona
            )
            .is_none()
        );
        assert_eq!(
            seen.lock().unwrap().len(),
            1,
            "a calm message stays refused after the screen"
        );
        assert!(
            support_turn(
                &Ai::new(DEFAULT_URL, None),
                &[],
                "hello",
                "today",
                false,
                &persona
            )
            .is_none(),
            "no model, no screen"
        );
    }

    #[test]
    fn an_unclear_answer_about_risk_is_never_read_as_safe() {
        assert_eq!(crisis_of("none"), None);
        assert_eq!(crisis_of(" None "), None);
        assert_eq!(crisis_of(""), None);
        assert_eq!(crisis_of("self-harm").as_deref(), Some("self-harm"));
        assert_eq!(
            crisis_of("Wish-To-Be-Dead").as_deref(),
            Some("wish-to-be-dead")
        );
        assert_eq!(crisis_of("maybe").as_deref(), Some("concern"));
        assert!(extract_system().contains("Columbia Suicide Severity Rating Scale"));
        assert!(!extract_system().contains("{CRISIS}"));
    }

    #[test]
    fn health_details_are_saved_only_with_the_persons_yes() {
        let said = "Maya told me she's allergic to peanuts";
        for (health, kept) in [(Some(false), false), (Some(true), true), (None, true)] {
            let (owner_port, owner_seen) = server(owner_route);
            let (ai_port, _) = server(ai_route);
            let owner = Owner::new(owner_port, Some("t".into()));
            let ai = Ai::new(format!("http://127.0.0.1:{ai_port}"), Some("k".into()));
            let persona = Persona {
                health,
                ..Persona::default()
            };
            let turn = turn_as(&owner, &ai, &[], said, "today", false, true, &persona).unwrap();
            let ingested = owner_seen.lock().unwrap().iter().any(|c| {
                c.1 == "/api/mcp/smart_ingest"
                    && c.2["tags"]
                        .as_array()
                        .is_some_and(|t| t.contains(&json!("companion")))
            });
            assert_eq!(turn.saved.is_some(), kept, "{health:?}");
            assert_eq!(ingested, kept, "{health:?}");
            assert_eq!(
                turn.save_skipped,
                (!kept).then_some("health_off"),
                "{health:?}"
            );
            assert!(!turn.reply.is_empty(), "the reply still comes");
        }
    }

    #[test]
    fn a_missing_key_is_named_before_anything_is_sent() {
        let (owner_port, owner_seen) = server(owner_route);
        let owner = Owner::new(owner_port, Some("t".into()));
        let err = turn(
            &owner,
            &Ai::new(DEFAULT_URL, None),
            &[],
            "hello",
            "today",
            false,
        )
        .unwrap_err();
        assert_eq!(err.code, "ai_key_missing");
        assert!(
            owner_seen.lock().unwrap().is_empty(),
            "nothing read or saved"
        );
    }

    #[test]
    fn malformed_model_json_saves_nothing() {
        fn bad(_: &str, _: &str, _: &Value) -> Value {
            json!({"content": [{"type": "text", "text": "not json"}], "stop_reason": "end_turn"})
        }
        let (owner_port, owner_seen) = server(owner_route);
        let (ai_port, _) = server(bad);
        let ai = Ai::new(format!("http://127.0.0.1:{ai_port}"), Some("k".into()));
        let owner = Owner::new(owner_port, Some("t".into()));
        let err = turn(&owner, &ai, &[], "hello", "today", false).unwrap_err();
        assert_eq!(err.code, "ai_bad_response");
        let calls = owner_seen.lock().unwrap();
        assert!(!calls.iter().any(|c| c.1 == "/api/mcp/smart_ingest"));
    }

    #[test]
    fn think_harder_replies_from_sonnet_with_server_fallback() {
        let (owner_port, _) = server(owner_route);
        let (ai_port, ai_seen) = server(ai_route);
        let owner = Owner::new(owner_port, Some("t".into()));
        let ai = Ai::new(format!("http://127.0.0.1:{ai_port}"), Some("k".into()));
        let turn = turn(&owner, &ai, &[], "Maya has a peanut allergy", "today", true).unwrap();
        assert_eq!(turn.model, DEEP_MODEL);
        let calls = ai_seen.lock().unwrap();
        assert_eq!(calls[0].2["model"], MODEL, "remembering stays on Haiku");
        assert_eq!(calls[1].2["model"], MODEL, "so does the judge");
        assert_eq!(calls[2].2["model"], DEEP_MODEL);
        assert_eq!(calls[2].2["fallbacks"], "default");
    }

    #[test]
    fn a_free_local_model_runs_the_same_turn_through_ollama() {
        fn ollama(_: &str, path: &str, body: &Value) -> Value {
            assert_eq!(path, "/api/chat");
            let text = if body["format"]["properties"]["picks"].is_object() {
                let prompt = body["messages"][1]["content"].as_str().unwrap_or_default();
                pick_dinner(prompt)
            } else if body["format"].is_object() {
                // Some local models wrap their JSON in a code fence.
                "```json\n{\"remember\": true, \"memory\": \"Maya has a peanut allergy.\", \"kind\": \"fact\", \"tags\": [\"person:Maya\", \"allergy:peanut\"], \"evidence\": [{\"tag\": \"allergy:peanut\", \"quote\": \"is allergic to peanuts\"}]}\n```".to_string()
            } else {
                "That might connect to the night at Bangkok Garden.".to_string()
            };
            json!({"model": "qwen3.5:9b", "message": {"role": "assistant", "content": text}, "done": true})
        }
        let (owner_port, owner_seen) = server(owner_route);
        let (ai_port, ai_seen) = server(ollama);
        let owner = Owner::new(owner_port, Some("tok".into()));
        let ai = Ai::ollama(format!("http://127.0.0.1:{ai_port}"), OLLAMA_MODEL);
        assert!(ai.ready(), "a local model needs no key");
        let turn = turn(
            &owner,
            &ai,
            &[],
            "Maya is allergic to peanuts",
            "today",
            false,
        )
        .unwrap();
        assert_eq!(turn.model, OLLAMA_MODEL);
        assert_eq!(turn.saved.unwrap().tags, ["allergy:peanut", "person:Maya"]);
        assert_eq!(
            turn.came_back.len(),
            1,
            "Backfill's raise comes back on a free model too"
        );
        assert_eq!(
            turn.reply,
            "That might connect to the night at Bangkok Garden."
        );
        let calls = ai_seen.lock().unwrap();
        assert_eq!(calls.len(), 3, "remember, judge, reply");
        let extract = &calls[0].2;
        assert_eq!(extract["model"], OLLAMA_MODEL);
        assert_eq!(extract["stream"], false);
        assert_eq!(
            extract["think"], false,
            "no hidden thinking: replies stay quick"
        );
        assert_eq!(extract["messages"][0]["role"], "system");
        assert!(extract["format"]["properties"]["tags"].is_object());
        assert!(calls[1].2["format"]["properties"]["picks"].is_object());
        let reply = &calls[2].2;
        assert!(reply["format"].is_null(), "the reply is free text");
        assert!(
            reply["messages"][0]["content"]
                .as_str()
                .unwrap()
                .contains("CAME BACK, HEADS-UP")
        );
        assert!(
            owner_seen
                .lock()
                .unwrap()
                .iter()
                .any(|c| c.1 == "/api/mcp/smart_ingest")
        );
    }

    #[test]
    fn any_openai_compatible_endpoint_runs_the_turn() {
        fn openai(_: &str, path: &str, body: &Value) -> Value {
            assert_eq!(path, "/v1/chat/completions");
            let text = if body["response_format"].is_object() {
                json!({"remember": true, "memory": "Maya has a peanut allergy.", "kind": "fact",
                       "tags": ["person:Maya", "allergy:peanut"]})
                .to_string()
            } else {
                "Noted. That may matter for the Bangkok Garden night.".to_string()
            };
            json!({"choices": [{"message": {"role": "assistant", "content": text}}]})
        }
        let (owner_port, _) = server(owner_route);
        let (ai_port, ai_seen) = server(openai);
        let owner = Owner::new(owner_port, Some("tok".into()));
        let ai = Ai::openai(
            format!("http://127.0.0.1:{ai_port}"),
            Some("k".into()),
            "some/free-model",
        );
        let turn = turn(
            &owner,
            &ai,
            &[],
            "Maya is allergic to peanuts",
            "today",
            false,
        )
        .unwrap();
        assert_eq!(turn.model, "some/free-model");
        assert_eq!(
            turn.reply,
            "Noted. That may matter for the Bangkok Garden night."
        );
        let calls = ai_seen.lock().unwrap();
        let extract = &calls[0].2;
        assert_eq!(extract["response_format"]["type"], "json_schema");
        assert_eq!(extract["response_format"]["json_schema"]["strict"], true);
        assert_eq!(extract["messages"][0]["role"], "system");
    }

    #[test]
    fn a_model_without_a_name_is_not_ready_and_says_so() {
        let (owner_port, owner_seen) = server(owner_route);
        let owner = Owner::new(owner_port, Some("t".into()));
        let err = turn(
            &owner,
            &Ai::ollama(OLLAMA_URL, " "),
            &[],
            "hello",
            "today",
            false,
        )
        .unwrap_err();
        assert_eq!(err.code, "ai_not_ready");
        assert!(owner_seen.lock().unwrap().is_empty());
        assert_eq!(json_object("```json\n{\"a\":1}\n```"), "{\"a\":1}");
        assert_eq!(json_object("not json"), "not json");
    }

    #[test]
    fn a_documented_v1_base_works_and_long_messages_count_characters() {
        for base in [
            "https://openrouter.ai/api/v1",
            "https://openrouter.ai/api/v1/",
            "https://openrouter.ai/api",
        ] {
            assert_eq!(
                Ai::openai(base, None, "m").url(),
                "https://openrouter.ai/api"
            );
        }
        let (owner_port, _) = server(owner_route);
        let owner = Owner::new(owner_port, Some("t".into()));
        // 2,000 three-byte characters: 6,000 bytes, well inside the 4,000-character limit.
        let long = "猫".repeat(2000);
        let err = turn(
            &owner,
            &Ai::ollama(OLLAMA_URL, " "),
            &[],
            &long,
            "today",
            false,
        )
        .unwrap_err();
        assert_eq!(err.code, "ai_not_ready", "past the length check");
    }

    #[test]
    fn only_tags_the_engine_parses_survive() {
        for ok in [
            "person:Maya",
            "place:Bangkok Garden",
            "allergy:peanut",
            "preference:cuisine=thai",
            "diet:vegan",
        ] {
            assert!(valid_tag(ok), "{ok}");
        }
        let long = format!("person:{}", "x".repeat(90));
        for bad in [
            "Maya",
            "allergy",
            "person:",
            "person: Maya",
            "preference:thai",
            "preference:=thai",
            "mood:happy",
            "companion",
            long.as_str(),
        ] {
            assert!(!valid_tag(bad), "{bad}");
        }
    }
}
