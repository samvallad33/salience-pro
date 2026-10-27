//! "✦ Came back": the RSB moment surfaced outside any one AI. Whichever agent
//! saved the trigger, a new Backfill receipt in the user's store becomes one
//! notification naming the raised memory and what made it matter.
use serde_json::Value;
use std::collections::HashSet;

const MAX_LINE: usize = 110;

fn clip(s: &str) -> String {
    let s = s.trim();
    match s.char_indices().nth(MAX_LINE) {
        Some((i, _)) => format!("{}…", &s[..i]),
        None => s.to_string(),
    }
}

/// Receipt ids in a `backfill` `receipts` listing.
pub fn receipt_ids(rows: &[Value]) -> HashSet<String> {
    rows.iter()
        .filter_map(|r| r["receipt_id"].as_str().map(str::to_string))
        .collect()
}

/// Raises admitted since `seen`, oldest first. Undos and lowers never notify.
pub fn fresh<'a>(seen: &HashSet<String>, rows: &'a [Value]) -> Vec<&'a Value> {
    let mut fresh: Vec<&Value> = rows
        .iter()
        .filter(|r| r["undo_of"].is_null())
        .filter(
            |r| match (r["old_score"].as_f64(), r["new_score"].as_f64()) {
                (Some(old), Some(new)) => new > old,
                _ => true,
            },
        )
        .filter(|r| {
            r["receipt_id"]
                .as_str()
                .is_some_and(|id| !seen.contains(id))
        })
        .collect();
    fresh.sort_by_key(|r| r["timestamp_ms"].as_i64().unwrap_or(0));
    fresh
}

/// Title and body for one raise; contents come from the owner, ids if missing.
pub fn note(row: &Value, memory: Option<&str>, trigger: Option<&str>) -> (String, String) {
    let id = |key: &str| row[key].as_str().unwrap_or_default().to_string();
    let memory = memory.map(clip).unwrap_or_else(|| id("memory_id"));
    let trigger = trigger.map(clip).unwrap_or_else(|| id("trigger_id"));
    (
        "✦ Came back".to_string(),
        format!("{memory}\nBecause: {trigger}"),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn rows() -> Vec<Value> {
        vec![
            json!({"receipt_id": "eff-000000000000000e", "memory_id": "mem-0000000000000005",
                   "trigger_id": "mem-000000000000000d", "old_score": 2.4, "new_score": 3.6,
                   "timestamp_ms": 2, "undo_of": null}),
            json!({"receipt_id": "eff-0000000000000011", "memory_id": "mem-0000000000000001",
                   "trigger_id": "mem-000000000000000d", "old_score": 2.4, "new_score": 3.6,
                   "timestamp_ms": 1, "undo_of": null}),
            json!({"receipt_id": "eff-0000000000000020", "memory_id": "mem-0000000000000001",
                   "old_score": 3.6, "new_score": 2.4, "timestamp_ms": 3,
                   "undo_of": "eff-0000000000000011"}),
            json!({"receipt_id": "eff-0000000000000030", "memory_id": "mem-0000000000000007",
                   "old_score": 3.0, "new_score": 2.0, "timestamp_ms": 4, "undo_of": null}),
        ]
    }

    #[test]
    fn only_unseen_raises_notify_oldest_first() {
        let rows = rows();
        let none = HashSet::new();
        let ids: Vec<_> = fresh(&none, &rows)
            .iter()
            .map(|r| r["receipt_id"].as_str().unwrap())
            .collect();
        assert_eq!(ids, ["eff-0000000000000011", "eff-000000000000000e"]);
        assert!(
            fresh(&receipt_ids(&rows), &rows).is_empty(),
            "seen once, never again"
        );
    }

    #[test]
    fn the_note_names_the_memory_and_what_made_it_matter() {
        let rows = rows();
        let (title, body) = note(
            &rows[1],
            Some("Dinner with Maya at Bangkok Garden; she felt off after."),
            Some("Maya has a peanut allergy."),
        );
        assert_eq!(title, "✦ Came back");
        assert_eq!(
            body,
            "Dinner with Maya at Bangkok Garden; she felt off after.\nBecause: Maya has a peanut allergy."
        );
        let (_, fallback) = note(&rows[1], None, None);
        assert_eq!(
            fallback,
            "mem-0000000000000001\nBecause: mem-000000000000000d"
        );
        let long = "x".repeat(300);
        let (_, clipped) = note(&rows[1], Some(&long), Some("y"));
        assert!(clipped.starts_with(&format!("{}…", "x".repeat(110))));
    }
}
