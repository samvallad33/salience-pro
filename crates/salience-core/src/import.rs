//! Bring your memories home. Passages come from another AI: a Quick Start line
//! the person pasted, or one conversation from an export archive, parsed on
//! this Mac. The chosen AI proposes standalone memories with exact identity
//! tags, each pointing back to its passage; the person reviews them; the kept
//! ones are saved oldest first with their original moment, so Backfill orders
//! imported history by when it happened, not by when it arrived.
use crate::companion::{Ai, COMPANION_TAG, json_object, memories_of, valid_tag};
use crate::owner::{Owner, OwnerError};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// Every imported memory carries this exact tag as well as `companion`.
pub const IMPORTED_TAG: &str = "imported";
const MAX_PASSAGES: usize = 40;
const MAX_PASSAGE_TEXT: usize = 6000;
const MAX_CALL_TEXT: usize = 12_000;
const MAX_DRAFTS: usize = 200;
const MAX_MEMORY: usize = 1000;

fn error(code: &'static str, message: impl Into<String>) -> OwnerError {
    OwnerError {
        code,
        message: message.into(),
    }
}

/// One piece of another AI's history, as parsed on this Mac.
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Passage {
    /// Stable source key: `chatgpt:<conversation>:<message>`, `pasted:<hash>`…
    pub key: String,
    pub text: String,
    /// When it was said or known, YYYY-MM-DD; absent when unknown.
    pub date: Option<String>,
    /// Where it came from, in words: "ChatGPT", "Claude", "Pasted from ChatGPT".
    pub source: String,
    /// The conversation's title, when there is one.
    pub title: Option<String>,
    /// What the Quick Start line said it was (fact, preference, event, instruction).
    pub kind: Option<String>,
}

/// A memory the AI proposed, for the person to keep or drop before anything is saved.
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Draft {
    /// The passage it came from.
    pub key: String,
    pub memory: String,
    pub kind: String,
    pub tags: Vec<String>,
    /// The original moment, YYYY-MM-DD; absent when unknown (never invented).
    pub date: Option<String>,
    pub source: String,
}

#[derive(Debug, Serialize, Default)]
pub struct Saved {
    pub saved: usize,
    /// Already in the store (a repeat import): replayed or reinforced, not duplicated.
    pub kept: usize,
    pub failed: Vec<Failed>,
    pub ids: Vec<String>,
    pub oldest: Option<String>,
    pub newest: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Failed {
    pub key: String,
    /// Exact reviewed draft, so retrying one failed memory does not requeue
    /// every memory extracted from the same source passage.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub intent_id: Option<String>,
    pub reason: String,
}

const IMPORT_SYSTEM: &str = "You help a person move their history from another AI into Vestige, their own memory.\n\
You get numbered PASSAGES: things the person told another AI, or a list that AI kept about them. Each has a date when one is known.\n\
Propose the memories worth keeping about the person and the people, places and things in their life. Skip small talk, coding help, homework and anything that is not about their life.\n\
Write each `memory` as one or two standalone sentences in third person, in plain words, keeping the specific, vivid details (names, objects, colors, places, what someone said). Never summarize details away and never add details that are not in the passage.\n\
`from` is the number of the passage it came from. `kind` is event, fact, preference or note.\n\
`date` is YYYY-MM-DD only when the passage gives it (its own date, or a date written in the text); otherwise an empty string. Never guess a date.\n\
`tags` use only these exact forms, and only for what the passage says:\n\
person:Name  place:Name  food:name  service:name\n\
allergy:thing  health:thing  condition:thing  medication:thing  diet:thing  preference:topic=value\n\
Names of people and places are in Title Case; things are lowercase. Tag every person named; write the user as no tag. Reuse the exact spelling of a tag under KNOWN TAGS when it names the same person, place or thing.\n\
Never include passwords, keys or other credentials.\n\
\n\
Example:\n\
PASSAGES:\n\
[1] (2021-06-12) Took Tessa to the planetarium, she loved the blue star map.\n\
[2] (date unknown) Please always answer in short paragraphs.\n\
{\"memories\":[{\"from\":1,\"memory\":\"The user took Tessa to the planetarium, and Tessa loved the blue star map.\",\"kind\":\"event\",\"date\":\"2021-06-12\",\"tags\":[\"person:Tessa\",\"place:Planetarium\"]},{\"from\":2,\"memory\":\"The user prefers answers written in short paragraphs.\",\"kind\":\"preference\",\"date\":\"\",\"tags\":[\"preference:answer style=short paragraphs\"]}]}";

fn schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "memories": {"type": "array", "items": {
                "type": "object",
                "properties": {
                    "from": {"type": "integer"},
                    "memory": {"type": "string"},
                    "kind": {"type": "string", "enum": ["event", "fact", "preference", "note"]},
                    "date": {"type": "string"},
                    "tags": {"type": "array", "items": {"type": "string"}}
                },
                "required": ["from", "memory", "kind", "date", "tags"],
                "additionalProperties": false
            }}
        },
        "required": ["memories"],
        "additionalProperties": false
    })
}

#[derive(Deserialize)]
struct Proposed {
    memories: Vec<ProposedMemory>,
}

#[derive(Deserialize)]
struct ProposedMemory {
    from: usize,
    memory: String,
    kind: String,
    date: String,
    tags: Vec<String>,
}

/// A real calendar date in YYYY-MM-DD form, no later than `today`.
pub fn past_date(date: &str, today: &str) -> Option<String> {
    let b = date.as_bytes();
    let shaped = b.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && b.iter()
            .enumerate()
            .all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit());
    if !shaped {
        return None;
    }
    let year: u32 = date[..4].parse().ok()?;
    let month: u32 = date[5..7].parse().ok()?;
    let day: u32 = date[8..].parse().ok()?;
    let leap = (year.is_multiple_of(4) && !year.is_multiple_of(100)) || year.is_multiple_of(400);
    let days = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return None,
    };
    (year >= 1900 && (1..=days).contains(&day) && date <= today).then(|| date.to_string())
}

fn bounded(passages: &[Passage]) -> Result<(), OwnerError> {
    if passages.is_empty() || passages.len() > MAX_PASSAGES {
        return Err(error("invalid_import", "Send 1 to 40 passages at a time"));
    }
    let total: usize = passages.iter().map(|p| p.text.chars().count()).sum();
    if total > MAX_CALL_TEXT
        || passages
            .iter()
            .any(|p| p.text.chars().count() > MAX_PASSAGE_TEXT)
    {
        return Err(error(
            "invalid_import",
            "That piece of history is too long for one step",
        ));
    }
    if passages.iter().any(|p| {
        p.key.trim().is_empty() || p.key.len() > 200 || p.key.chars().any(char::is_control)
    }) {
        return Err(error("invalid_import", "Every passage needs a source key"));
    }
    if passages.iter().any(|p| {
        p.source.trim().is_empty()
            || p.source.len() > 200
            || p.source.chars().any(char::is_control)
            || p.title.as_ref().is_some_and(|t| t.chars().count() > 300)
            || p.kind.as_ref().is_some_and(|k| k.len() > 40)
    }) {
        return Err(error(
            "invalid_import",
            "The source metadata is too long or invalid",
        ));
    }
    Ok(())
}

/// A model may repeat a supplied date, but cannot manufacture a day absent
/// from the source. Relative dates need review rather than a guessed calendar.
fn proposed_date(model_date: &str, passage: &Passage, today: &str) -> Option<String> {
    let original = passage.date.as_deref().and_then(|d| past_date(d, today));
    past_date(model_date.trim(), today)
        .filter(|d| original.as_deref() == Some(d.as_str()) || passage.text.contains(d))
        .or(original)
}

/// The exact tags already in the person's companion memories, so an import
/// spells Tessa the way Talk already does.
pub fn known_tags(owner: &Owner) -> Vec<String> {
    let mut known: Vec<String> = owner
        .newest(COMPANION_TAG, 50)
        .map(|v| memories_of(&v))
        .unwrap_or_default()
        .iter()
        .flat_map(|m| m["tags"].as_array().cloned().unwrap_or_default())
        .filter_map(|t| t.as_str().map(str::to_string))
        .filter(|t| valid_tag(t))
        .collect();
    known.sort();
    known.dedup();
    known.truncate(200);
    known
}

/// Ask the chosen AI which memories these passages hold. Nothing is saved.
pub fn propose(
    ai: &Ai,
    passages: &[Passage],
    known: &[String],
    today: &str,
) -> Result<Vec<Draft>, OwnerError> {
    bounded(passages)?;
    if !ai.ready() {
        return Err(error(
            "ai_not_ready",
            "Choose the AI that reads your history first.",
        ));
    }
    let listed: Vec<String> = passages
        .iter()
        .enumerate()
        .map(|(i, p)| {
            let date = p.date.as_deref().unwrap_or("date unknown");
            let title = p
                .title
                .as_deref()
                .map(|t| format!(" «{t}»"))
                .unwrap_or_default();
            let kind = p
                .kind
                .as_deref()
                .map(|k| format!(" [{k}]"))
                .unwrap_or_default();
            format!("[{}] ({date}){title}{kind} {}", i + 1, p.text.trim())
        })
        .collect();
    let known = if known.is_empty() {
        "none".to_string()
    } else {
        known.join(", ")
    };
    let answer = ai.complete(
        IMPORT_SYSTEM,
        vec![json!({"role": "user", "content": format!(
            "TODAY: {today}\nKNOWN TAGS: {known}\nPASSAGES:\n{}", listed.join("\n")
        )})],
        Some(schema()),
        false,
    )?;
    let proposed: Proposed = serde_json::from_str(json_object(&answer)).map_err(|e| {
        error(
            "ai_bad_response",
            format!("The import step returned bad JSON: {e}"),
        )
    })?;
    if proposed.memories.len() > MAX_DRAFTS
        || proposed
            .memories
            .iter()
            .any(|m| m.memory.chars().count() > MAX_MEMORY)
    {
        return Err(error(
            "ai_bad_response",
            "The AI proposed too much for one review step. Try a smaller piece of history; no memories were saved.",
        ));
    }
    Ok(proposed
        .memories
        .into_iter()
        .filter_map(|m| {
            let passage = passages.get(m.from.checked_sub(1)?)?;
            let memory = m.memory.trim();
            if memory.is_empty() {
                return None;
            }
            let mut tags: Vec<String> = m.tags.into_iter().filter(|t| valid_tag(t)).collect();
            tags.sort();
            tags.dedup();
            let kind = match m.kind.as_str() {
                k @ ("event" | "fact" | "preference" | "note") => k.to_string(),
                _ => "note".to_string(),
            };
            // A date the model gives must be real and past; otherwise the passage's own.
            let date = proposed_date(&m.date, passage, today);
            Some(Draft {
                key: passage.key.clone(),
                memory: memory.to_string(),
                kind,
                tags,
                date,
                source: passage.source.clone(),
            })
        })
        .collect())
}

/// The idempotency key for one draft: the same memory from the same source
/// passage replays instead of saving twice.
pub fn intent_id(draft: &Draft) -> String {
    // FNV-1a over the source key and the memory: stable across runs and builds.
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in draft.key.bytes().chain([0]).chain(draft.memory.bytes()) {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    format!("import:{hash:016x}")
}

/// The saved form of one draft, as a `smart_ingest` batch item.
pub fn item(draft: &Draft) -> Value {
    let mut tags = draft.tags.clone();
    tags.push(COMPANION_TAG.into());
    tags.push(IMPORTED_TAG.into());
    let mut item = json!({
        "content": draft.memory,
        "node_type": draft.kind,
        "tags": tags,
        "source": format!("Imported from {} [{}]", draft.source, draft.key),
        "intent_id": intent_id(draft),
    });
    if let Some(date) = &draft.date {
        item["occurredAt"] = json!(date);
        // vestige 5.0.1 keeps the original moment as the memory's validFrom (occurredAt is not read).
        // Noon UTC is the same calendar day from UTC-12 to UTC+11, so the day reads right anywhere.
        item["validFrom"] = json!(format!("{date}T12:00:00Z"));
    }
    item
}

/// Oldest first, undated last (they arrive as today), keeping the person's order otherwise.
pub fn chronological(drafts: &[Draft]) -> Vec<Draft> {
    let mut ordered = drafts.to_vec();
    ordered.sort_by(|a, b| match (&a.date, &b.date) {
        (Some(x), Some(y)) => x.cmp(y),
        (Some(_), None) => std::cmp::Ordering::Less,
        (None, Some(_)) => std::cmp::Ordering::Greater,
        (None, None) => std::cmp::Ordering::Equal,
    });
    ordered
}

/// Save the drafts the person kept, oldest first, 20 at a time.
pub fn checked(drafts: &[Draft], today: &str) -> Result<Vec<Draft>, OwnerError> {
    if drafts.is_empty() || drafts.len() > MAX_DRAFTS {
        return Err(error("invalid_import", "Save 1 to 200 memories at a time"));
    }
    let mut checked = Vec::with_capacity(drafts.len());
    for draft in drafts {
        if draft.key.trim().is_empty()
            || draft.key.len() > 200
            || draft.key.chars().any(char::is_control)
            || draft.source.trim().is_empty()
            || draft.source.len() > 200
            || draft.source.chars().any(char::is_control)
            || draft.tags.len() > 200
        {
            return Err(error(
                "invalid_import",
                "Each memory needs bounded source metadata and tags",
            ));
        }
        let archive = draft.key.strip_prefix("archive:");
        if archive.is_some_and(|key| {
            key.len() != 64
                || !key
                    .bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        }) {
            return Err(error(
                "invalid_import",
                "An archive excerpt needs its exact source key",
            ));
        }
        // Raw archive excerpts are source text, not AI-written proposals.
        // Whitespace is part of that text and of its stable retry identity.
        let memory = if archive.is_some() {
            draft.memory.as_str()
        } else {
            draft.memory.trim()
        };
        if memory.trim().is_empty() || memory.chars().count() > MAX_MEMORY {
            return Err(error(
                "invalid_import",
                "Each memory needs 1 to 1,000 characters",
            ));
        }
        if !matches!(
            draft.kind.as_str(),
            "event" | "fact" | "preference" | "note"
        ) {
            return Err(error("invalid_import", "Unknown kind of memory"));
        }
        let mut clean = draft.clone();
        clean.memory = memory.to_string();
        clean.tags.retain(|t| valid_tag(t));
        clean.tags.sort();
        clean.tags.dedup();
        clean.date = draft.date.as_deref().and_then(|d| past_date(d, today));
        checked.push(clean);
    }
    Ok(checked)
}

pub fn has_health(draft: &Draft) -> bool {
    draft.tags.iter().any(|tag| {
        crate::companion::HEALTH
            .iter()
            .any(|prefix| tag.starts_with(prefix))
    })
}

/// Explicitly report consent exclusions, instead of holding them as if paid
/// access could authorize a health memory later.
pub fn consented(drafts: Vec<Draft>, health_allowed: bool) -> (Vec<Draft>, Vec<Failed>) {
    let mut allowed = Vec::new();
    let mut failed = Vec::new();
    for draft in drafts {
        if !health_allowed && has_health(&draft) {
            failed.push(Failed {
                key: draft.key.clone(),
                intent_id: Some(intent_id(&draft)),
                reason: "Health details were not imported because health memory consent is off."
                    .into(),
            });
        } else {
            allowed.push(draft);
        }
    }
    (allowed, failed)
}

pub fn retry_drafts(drafts: &[Draft], saved: &Saved) -> Vec<Draft> {
    drafts
        .iter()
        .filter(|draft| {
            saved.failed.iter().any(|failed| {
                failed.intent_id.as_deref().map_or_else(
                    || failed.key == draft.key,
                    |intent| intent == intent_id(draft),
                )
            })
        })
        .cloned()
        .collect()
}

/// Save the drafts the person kept, oldest first, 20 at a time. A later batch
/// outage returns the committed progress and every remaining retryable draft.
pub fn save(owner: &Owner, drafts: &[Draft], today: &str) -> Result<Saved, OwnerError> {
    let ordered = chronological(&checked(drafts, today)?);
    let mut out = Saved::default();
    for (chunk_index, chunk) in ordered.chunks(20).enumerate() {
        let items: Vec<Value> = chunk.iter().map(item).collect();
        let response = match owner.ingest_batch(&items) {
            Ok(response) => response,
            Err(reason) => {
                out.failed
                    .extend(ordered[chunk_index * 20..].iter().map(|draft| Failed {
                        key: draft.key.clone(),
                        intent_id: Some(intent_id(draft)),
                        reason: format!(
                            "This batch could not be confirmed; retrying is safe: {}",
                            reason.message
                        ),
                    }));
                break;
            }
        };
        let results = response["results"].as_array().cloned().unwrap_or_default();
        for (i, draft) in chunk.iter().enumerate() {
            let result = results
                .iter()
                .find(|r| r["index"].as_u64() == Some(i as u64));
            let status = result
                .and_then(|r| r["status"].as_str())
                .unwrap_or("missing");
            let decision = result
                .and_then(|r| r["decision"].as_str())
                .unwrap_or_default();
            let id = result.and_then(|r| r["nodeId"].as_str().or_else(|| r["replayOf"].as_str()));
            match (status, id) {
                (_, Some(id))
                    if decision == "create" && status != "error" && status != "rejected" =>
                {
                    out.saved += 1;
                    out.ids.push(id.to_string());
                    saved_day(&mut out, draft.date.as_deref());
                }
                // A replayed intent or a reinforced duplicate: already remembered.
                (_, Some(id)) if status != "error" && status != "rejected" => {
                    out.kept += 1;
                    out.ids.push(id.to_string());
                    saved_day(&mut out, draft.date.as_deref());
                }
                _ => out.failed.push(Failed {
                    key: draft.key.clone(),
                    intent_id: Some(intent_id(draft)),
                    reason: result
                        .and_then(|r| r["reason"].as_str().or_else(|| r["error"].as_str()))
                        .unwrap_or("Vestige did not save this one")
                        .to_string(),
                }),
            }
        }
    }
    Ok(out)
}

fn saved_day(out: &mut Saved, date: Option<&str>) {
    if let Some(date) = date {
        if out.oldest.as_deref().is_none_or(|old| date < old) {
            out.oldest = Some(date.into());
        }
        if out.newest.as_deref().is_none_or(|new| date > new) {
            out.newest = Some(date.into());
        }
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::io::{Read, Write};

    pub(crate) fn serving(responses: Vec<(u16, Value)>) -> (Owner, std::thread::JoinHandle<()>) {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let handle = std::thread::spawn(move || {
            for (status, response) in responses {
                let (mut socket, _) = listener.accept().unwrap();
                socket
                    .set_read_timeout(Some(std::time::Duration::from_secs(5)))
                    .unwrap();
                let mut received = Vec::new();
                loop {
                    let mut buf = [0; 4096];
                    let n = socket.read(&mut buf).unwrap();
                    if n == 0 {
                        break;
                    }
                    received.extend_from_slice(&buf[..n]);
                    if let Some(end) = received.windows(4).position(|w| w == b"\r\n\r\n") {
                        let header = String::from_utf8_lossy(&received[..end]);
                        let length = header
                            .lines()
                            .find_map(|line| {
                                line.to_lowercase()
                                    .strip_prefix("content-length:")
                                    .and_then(|n| n.trim().parse::<usize>().ok())
                            })
                            .unwrap_or(0);
                        if received.len() >= end + 4 + length {
                            break;
                        }
                    }
                }
                let body = response.to_string();
                write!(socket, "HTTP/1.1 {status} Test\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
            }
        });
        (Owner::new(port, Some("test-token".into())), handle)
    }

    fn draft(memory: &str, date: Option<&str>) -> Draft {
        Draft {
            key: format!("pasted:{memory}"),
            memory: memory.into(),
            kind: "fact".into(),
            tags: vec!["person:Maya".into()],
            date: date.map(str::to_string),
            source: "ChatGPT".into(),
        }
    }

    #[test]
    fn dates_are_real_and_never_in_the_future() {
        assert_eq!(
            past_date("2021-06-12", "2026-10-25").as_deref(),
            Some("2021-06-12")
        );
        assert_eq!(
            past_date("2024-02-29", "2026-10-25").as_deref(),
            Some("2024-02-29")
        );
        for bad in [
            "2023-02-29",
            "2021-13-01",
            "2027-01-01",
            "unknown",
            "2021-6-1",
            "",
            "1899-01-01",
        ] {
            assert_eq!(past_date(bad, "2026-10-25"), None, "{bad}");
        }
    }

    #[test]
    fn proposed_dates_must_be_grounded_in_the_source() {
        let mut passage = Passage {
            key: "chat:1".into(),
            text: "I met Rosa in Lisbon.".into(),
            date: Some("2021-06-12".into()),
            source: "ChatGPT".into(),
            title: None,
            kind: None,
        };
        assert_eq!(
            proposed_date("2018-09-14", &passage, "2026-11-05").as_deref(),
            Some("2021-06-12")
        );
        passage.date = None;
        assert!(proposed_date("2018-09-14", &passage, "2026-11-05").is_none());
        passage.text.push_str(" The day was 2018-09-14.");
        assert_eq!(
            proposed_date("2018-09-14", &passage, "2026-11-05").as_deref(),
            Some("2018-09-14")
        );
    }

    #[test]
    fn validation_and_consent_run_before_any_native_write_or_pro_hold() {
        let mut health = draft("Maya is allergic to peanuts", Some("2021-05-01"));
        health.tags = vec![
            "person:Maya".into(),
            "allergy:peanut".into(),
            "person:Maya".into(),
            "not-a-tag".into(),
        ];
        let cleaned = checked(&[health.clone()], "2026-11-05").unwrap();
        assert_eq!(cleaned[0].tags, vec!["allergy:peanut", "person:Maya"]);
        let (allowed, excluded) = consented(cleaned, false);
        assert!(allowed.is_empty());
        assert_eq!(excluded.len(), 1);
        assert_eq!(
            excluded[0].intent_id.as_deref(),
            Some(intent_id(&health).as_str())
        );
        let mut malformed = health;
        malformed.key = String::new();
        assert!(checked(&[malformed], "2026-11-05").is_err());
    }

    #[test]
    fn archive_excerpts_keep_exact_whitespace_unicode_and_retry_identity() {
        let text = " \tMia wrote: “café”\r\nLine two.\n  ";
        let raw = Draft {
            key: format!("archive:{}", "ab".repeat(32)),
            memory: text.into(),
            ..draft("unused", Some("2021-06-12"))
        };
        let checked = checked(&[raw.clone()], "2026-11-05").unwrap();
        assert_eq!(checked[0].memory.as_bytes(), text.as_bytes());
        assert_eq!(
            item(&checked[0])["content"].as_str().unwrap().as_bytes(),
            text.as_bytes()
        );
        assert_eq!(intent_id(&checked[0]), intent_id(&raw));
        let legacy = super::checked(&[draft("  ordinary proposal  ", None)], "2026-11-05").unwrap();
        assert_eq!(legacy[0].memory, "ordinary proposal");
    }

    #[test]
    fn archive_whitespace_preservation_does_not_bypass_validation() {
        let mut raw = draft(" \t\n ", None);
        raw.key = format!("archive:{}", "ab".repeat(32));
        assert!(checked(&[raw.clone()], "2026-11-05").is_err());
        raw.memory = "x".repeat(1001);
        assert!(checked(&[raw.clone()], "2026-11-05").is_err());
        raw.memory = "a valid excerpt".into();
        raw.key = "archive:not-a-source-digest".into();
        assert!(checked(&[raw], "2026-11-05").is_err());
    }

    #[test]
    fn later_batch_failure_keeps_committed_progress_and_exact_retry_keys() {
        let drafts: Vec<Draft> = (0..21)
            .map(|i| draft(&format!("memory {i}"), None))
            .collect();
        let first = json!({"results": (0..20).map(|i| json!({"index": i, "status": "ok", "decision": "create", "nodeId": format!("mem-{i:016x}")})).collect::<Vec<_>>()});
        let (owner, server) = serving(vec![
            (200, first),
            (503, json!({"error": "owner unavailable"})),
        ]);
        let saved = save(&owner, &drafts, "2026-11-05").unwrap();
        server.join().unwrap();
        assert_eq!(saved.saved, 20);
        assert_eq!(saved.failed.len(), 1);
        assert_eq!(retry_drafts(&drafts, &saved), vec![drafts[20].clone()]);
    }

    #[test]
    fn rejected_items_are_not_counted_as_saved_even_when_an_id_is_returned() {
        let drafts = vec![
            draft("one", None),
            Draft {
                memory: "two".into(),
                ..draft("one", None)
            },
        ];
        let (owner, server) = serving(vec![(
            200,
            json!({"results":[
                {"index":0,"status":"ok","decision":"create","nodeId":"mem-0000000000000001"},
                {"index":1,"status":"rejected","decision":"create","nodeId":"mem-0000000000000002","reason":"not admitted"}
            ]}),
        )]);
        let saved = save(&owner, &drafts, "2026-11-05").unwrap();
        server.join().unwrap();
        assert_eq!(saved.saved, 1);
        assert_eq!(saved.failed.len(), 1);
        assert_eq!(retry_drafts(&drafts, &saved), vec![drafts[1].clone()]);
    }

    #[test]
    fn history_is_saved_oldest_first_with_undated_last() {
        let ordered = chronological(&[
            draft("c", None),
            draft("b", Some("2023-01-01")),
            draft("a", Some("2019-05-01")),
        ]);
        let order: Vec<&str> = ordered.iter().map(|d| d.memory.as_str()).collect();
        assert_eq!(order, ["a", "b", "c"]);
    }

    #[test]
    fn a_saved_item_keeps_its_original_moment_source_and_key() {
        let d = draft("Maya is allergic to peanuts", Some("2021-05-01"));
        let saved = item(&d);
        assert_eq!(saved["occurredAt"], "2021-05-01");
        assert_eq!(
            saved["source"],
            format!("Imported from ChatGPT [{}]", d.key)
        );
        assert_eq!(
            saved["tags"],
            json!(["person:Maya", "companion", "imported"])
        );
        let id = saved["intent_id"].as_str().unwrap();
        assert!(id.starts_with("import:") && id.len() == 23);
        assert!(id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b':'));
        assert_eq!(id, intent_id(&d), "a repeat import replays");
        assert!(
            item(&draft("Maya is allergic to peanuts", None))
                .get("occurredAt")
                .is_none()
        );
    }

    #[test]
    fn passages_are_bounded() {
        let p = |text: &str| Passage {
            key: "k".into(),
            text: text.into(),
            date: None,
            source: "ChatGPT".into(),
            title: None,
            kind: None,
        };
        assert!(bounded(&[]).is_err());
        assert!(bounded(&[p(&"x".repeat(6001))]).is_err());
        assert!(bounded(&vec![p("hi"); 41]).is_err());
        assert!(bounded(&[p("hi")]).is_ok());
    }

    #[test]
    fn an_imported_memory_keeps_its_original_day_as_valid_from() {
        let d = Draft {
            key: "chatgpt:1".into(),
            memory: "The user met Rosa in Lisbon.".into(),
            kind: "event".into(),
            tags: vec!["person:Rosa".into()],
            date: Some("2018-09-14".into()),
            source: "ChatGPT".into(),
        };
        let v = item(&d);
        assert_eq!(v["validFrom"], "2018-09-14T12:00:00Z");
        assert_eq!(v["occurredAt"], "2018-09-14");
        let undated = Draft { date: None, ..d };
        assert!(
            item(&undated).get("validFrom").is_none(),
            "an unknown date is never invented"
        );
    }
}
