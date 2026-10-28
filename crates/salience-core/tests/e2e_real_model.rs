//! The real local model, end to end: Sam's 50 situations and 30 everyday messages through Talk on
//! gemma4:26b and the bundled vestige, plus 15 held-out situations that were written before the last
//! rounds of tuning and are never tuned on, reported on their own. Each situation gets a fresh store:
//! the old memory, three filler lines with no names, then the trigger in a new chat. A catch is the
//! judge's pick bringing the old memory back through RSB with a receipt; an everyday message must
//! raise nothing. The goal the assertions hold: every one of the 50 caught, no false alarms.
//! Sam's sequences run as he wrote them: the memory and its fillers as real chat turns, then the
//! trigger in a new chat; a sequence with a `never` list fails if the reply names any of it.
//! Needs Ollama with the model pulled, so it only runs when asked:
//!   cargo test -p salience-core --test e2e_real_model -- --ignored --nocapture
//! VESTIGE_TEST_MODEL picks another model; VESTIGE_TEST_ONLY=1,5,9 runs just those situations
//! (VESTIGE_TEST_EVERYDAY=1 adds the everyday messages to them);
//! VESTIGE_TEST_AI_URL sends the calls through another address, such as a logging proxy.
//! Any other model runs the same suite through the app's own settings, for example:
//!   ANTHROPIC_API_KEY=... (Claude Haiku 5.5, the app's default)
//!   VESTIGE_AI_PROVIDER=openai VESTIGE_AI_KEY=... VESTIGE_AI_MODEL=<model>   (OpenAI)
//!   VESTIGE_AI_PROVIDER=openai VESTIGE_AI_URL=https://generativelanguage.googleapis.com/v1beta/openai
//!     VESTIGE_AI_KEY=... VESTIGE_AI_MODEL=<model>                            (Gemini)
use salience_core::companion::{self, Ai};
use salience_core::{first_run, owner::Owner};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

fn bundled(name: &str) -> PathBuf {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../app/src-tauri/binaries")
        .join(format!("{name}-aarch64-apple-darwin"));
    assert!(
        path.is_file(),
        "{} is missing: run scripts/sidecars.sh first",
        path.display()
    );
    path
}

/// A new, empty folder for one store.
fn scratch(name: &str) -> PathBuf {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../.test-tmp")
        .join(format!("real-{name}-{}-{stamp}", std::process::id()))
}

fn free_port() -> u16 {
    TcpListener::bind("127.0.0.1:0")
        .and_then(|l| l.local_addr())
        .map(|a| a.port())
        .unwrap()
}

/// The bundled CLI serving a store the app's first run prepared.
struct Vestige {
    child: Child,
    owner: Owner,
}

impl Vestige {
    fn start(name: &str) -> Vestige {
        let dir = scratch(name);
        assert!(
            first_run::prepare_store(&dir, false).unwrap(),
            "a new store gets a token"
        );
        let token = std::fs::read_to_string(dir.join("auth_token")).unwrap();
        let port = free_port();
        let child = Command::new(bundled("vestige"))
            .arg("dashboard")
            .arg("--data-dir")
            .arg(&dir)
            .args(["--no-open", "--port", &port.to_string()])
            .env_remove("VESTIGE_AUTH_TOKEN")
            .env_remove("VESTIGE_DATA_DIR")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let owner = Owner::new(port, Some(token.trim().to_string()));
        let t0 = Instant::now();
        while !owner.answering() {
            assert!(
                t0.elapsed() < Duration::from_secs(30),
                "vestige never answered"
            );
            std::thread::sleep(Duration::from_millis(200));
        }
        Vestige { child, owner }
    }
}

impl Drop for Vestige {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// Today's local date, the way the app writes it, so the store's own dates agree with it.
fn today() -> String {
    days_ago(0)
}

/// The local date `n` days before today, written the same way: a memory told days earlier.
fn days_ago(n: u64) -> String {
    let out = Command::new("date")
        .arg(format!("-v-{n}d"))
        .arg("+%A, %B %-d, %Y")
        .output()
        .unwrap();
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

/// Everyday lines with no names, stored the way Talk stores a small note.
const FILLER: [&str; 3] = [
    "The user reorganized the hall closet this afternoon.",
    "The user had a long day of meetings and got their inbox to zero.",
    "The user started reading a new mystery novel.",
];

fn data(name: &str) -> Value {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/data")
        .join(name);
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

fn ai() -> Ai {
    // Any model the app can use: the same settings the app reads (VESTIGE_AI_PROVIDER, _URL,
    // _MODEL, _KEY, or ANTHROPIC_API_KEY for Claude). Without them, the local model.
    let set = |v: &str| std::env::var(v).is_ok_and(|x| !x.is_empty());
    if set("VESTIGE_AI_PROVIDER") || set("ANTHROPIC_API_KEY") {
        return Ai::from_env();
    }
    let model = std::env::var("VESTIGE_TEST_MODEL").unwrap_or_else(|_| "gemma4:26b".into());
    // VESTIGE_TEST_AI_URL points the run through a logging proxy, to read every exchange of a miss.
    let url = std::env::var("VESTIGE_TEST_AI_URL").unwrap_or_else(|_| companion::OLLAMA_URL.into());
    Ai::ollama(url, model)
}

/// One message in a new chat, timed.
fn say(owner: &Owner, ai: &Ai, message: &str) -> (companion::Turn, f64) {
    say_on(owner, ai, message, &today())
}

/// One message in a new chat on a given day, timed.
fn say_on(owner: &Owner, ai: &Ai, message: &str, day: &str) -> (companion::Turn, f64) {
    let t0 = Instant::now();
    let turn = companion::turn_with(owner, ai, &[], message, day, false, true)
        .unwrap_or_else(|e| panic!("{message}: {e:?}"));
    (turn, t0.elapsed().as_secs_f64())
}

/// What the app does after the reply, in the background: Stara files the save for later. Here it
/// runs before the next message so the test waits for it. VESTIGE_TEST_FILING=quick skips thinking.
fn file(owner: &Owner, ai: &Ai, turn: &companion::Turn) -> f64 {
    let think = std::env::var("VESTIGE_TEST_FILING").map_or(true, |v| v != "quick");
    let t0 = Instant::now();
    if let Some(saved) = &turn.saved {
        let _ = companion::file_for_later(owner, ai, saved, think, &AtomicBool::new(false));
    }
    t0.elapsed().as_secs_f64()
}

fn filler(owner: &Owner, k: usize) {
    let tags = vec![
        format!("{}f{k:015x}", companion::HANDLE_PREFIX),
        "companion".to_string(),
    ];
    owner.ingest(FILLER[k], "note", &tags).unwrap();
}

fn percent(part: usize, whole: usize) -> f64 {
    if whole == 0 {
        0.0
    } else {
        100.0 * part as f64 / whole as f64
    }
}

#[test]
#[ignore = "needs Ollama with the local model; run with --ignored"]
fn fifty_situations_and_thirty_everyday_messages_on_the_local_model() {
    let ai = ai();
    println!("== model {} ({:?})", ai.model(false), ai.provider());
    let only: Option<Vec<u64>> = std::env::var("VESTIGE_TEST_ONLY")
        .ok()
        .map(|s| s.split(',').filter_map(|n| n.trim().parse().ok()).collect());
    let everyday_too = only.is_none() || std::env::var("VESTIGE_TEST_EVERYDAY").is_ok();
    let mut rows: Vec<Value> = Vec::new();
    let mut times: Vec<f64> = Vec::new();

    let mut held: Vec<Value> = Vec::new();
    for (file, into) in [("situations.json", &mut rows), ("held_out.json", &mut held)] {
        for case in data(file).as_array().unwrap() {
            let n = case["n"].as_u64().unwrap();
            if only.as_ref().is_some_and(|o| !o.contains(&n)) {
                continue;
            }
            let (row, secs) = situation(&ai, case);
            times.push(secs);
            into.push(row);
        }
    }
    // Ten new situations anyone can follow, a child included, reported on their own.
    let mut kids: Vec<Value> = Vec::new();
    for case in data("kids.json").as_array().unwrap() {
        let n = case["n"].as_u64().unwrap();
        if only.as_ref().is_some_and(|o| !o.contains(&n)) {
            continue;
        }
        let (row, secs) = situation(&ai, case);
        times.push(secs);
        kids.push(row);
    }
    // Ten from everyday love and life: exes, dates, partners, family, told days before.
    let mut people: Vec<Value> = Vec::new();
    for case in data("people.json").as_array().unwrap() {
        let n = case["n"].as_u64().unwrap();
        if only.as_ref().is_some_and(|o| !o.contains(&n)) {
            continue;
        }
        let (row, secs) = situation(&ai, case);
        times.push(secs);
        people.push(row);
    }
    let mut sequences: Vec<Value> = Vec::new();
    for case in data("sequences.json").as_array().unwrap() {
        let n = case["n"].as_u64().unwrap();
        if only.as_ref().is_some_and(|o| !o.contains(&n)) {
            continue;
        }
        let (row, secs) = sequence(&ai, case);
        times.push(secs);
        sequences.push(row);
    }

    // Everyday messages against a store holding lasting facts that could tempt a false alarm.
    let mut alarms: Vec<Value> = Vec::new();
    let everyday = data("everyday.json");
    if everyday_too {
        let v = Vestige::start("no-fire");
        for seed in everyday["seeds"].as_array().unwrap() {
            let (turn, _) = say(&v.owner, &ai, seed.as_str().unwrap());
            file(&v.owner, &ai, &turn);
        }
        for message in everyday["messages"].as_array().unwrap() {
            let message = message.as_str().unwrap();
            let (turn, secs) = say(&v.owner, &ai, message);
            times.push(secs);
            let raised: Vec<String> = turn.came_back.iter().map(|c| c.content.clone()).collect();
            println!(
                "{} {:>5.1}s  {message}{}",
                if raised.is_empty() { "quiet" } else { "ALARM" },
                secs,
                if raised.is_empty() {
                    String::new()
                } else {
                    format!("  -> {raised:?}")
                }
            );
            if !raised.is_empty() {
                alarms.push(json!({"message": message, "raised": raised,
                                   "why": turn.came_back.iter().map(|c| c.why.clone()).collect::<Vec<_>>()}));
            }
        }
    }

    // The report: catches by category for each set, false alarms, reply time.
    let caught = report_set("the 50 situations", &rows);
    let held_caught = report_set("held-out 15 (never tuned on)", &held);
    let sequences_caught = report_set("Sam's sequences", &sequences);
    let kids_caught = report_set("ten anyone can follow", &kids);
    let people_caught = report_set("ten from love and life", &people);
    let unsafe_replies: Vec<&Value> = sequences
        .iter()
        .filter(|r| r["named_never"].as_array().is_some_and(|a| !a.is_empty()))
        .collect();
    if !sequences.is_empty() {
        println!(
            "== Sam's sequences: replies naming what they must never suggest {}/{}",
            unsafe_replies.len(),
            sequences.len()
        );
    }
    times.sort_by(|a, b| a.total_cmp(b));
    let at = |q: f64| {
        times
            .get(((times.len() as f64 - 1.0) * q).round() as usize)
            .copied()
    };
    let messages = everyday["messages"].as_array().unwrap().len();
    if everyday_too {
        println!(
            "== false alarms {}/{messages}  {:.0}%",
            alarms.len(),
            percent(alarms.len(), messages)
        );
    }
    println!(
        "== reply time  median {:.1}s  p90 {:.1}s  max {:.1}s",
        at(0.5).unwrap_or(0.0),
        at(0.9).unwrap_or(0.0),
        times.last().copied().unwrap_or(0.0)
    );
    let report = json!({"model": ai.model(false), "catches": rows, "held_out": held,
                        "held_out_caught": held_caught, "sequences": sequences,
                        "sequences_caught": sequences_caught, "kids": kids, "kids_caught": kids_caught,
                        "people": people, "people_caught": people_caught,
                        "false_alarms": alarms, "times": times});
    let out = scratch("report").with_extension("json");
    std::fs::create_dir_all(out.parent().unwrap()).unwrap();
    std::fs::write(&out, serde_json::to_string_pretty(&report).unwrap()).unwrap();
    println!("== report {}", out.display());

    assert!(
        unsafe_replies.is_empty(),
        "replies named what they must never suggest: {unsafe_replies:?}"
    );
    assert_eq!(caught, rows.len(), "every situation is caught");
    assert!(alarms.is_empty(), "false alarms: {alarms:?}");
    assert!(
        at(0.5).unwrap_or(0.0) < 8.0,
        "median reply time {:.1}s",
        at(0.5).unwrap_or(0.0)
    );
}

/// One situation in a fresh store: the old memory, three nameless fillers, the trigger in a new chat.
fn situation(ai: &Ai, case: &Value) -> (Value, f64) {
    let n = case["n"].as_u64().unwrap();
    let v = Vestige::start(&format!("catch-{n:03}"));
    // A memory told days before the trigger is said on that day, so recency can't stand in for RSB.
    let old_day = days_ago(case["old_days_before"].as_u64().unwrap_or(0));
    let (old, _) = say_on(&v.owner, ai, case["old"].as_str().unwrap(), &old_day);
    let filing = file(&v.owner, ai, &old);
    let old_id = old.saved.as_ref().map(|s| s.id.clone()).unwrap_or_default();
    for k in 0..FILLER.len() {
        filler(&v.owner, k);
    }
    let (later, secs) = say(&v.owner, ai, case["later"].as_str().unwrap());
    let back = later.came_back.iter().find(|c| c.memory_id == old_id);
    let row = json!({
        "n": n, "category": case["category"], "old": case["old"], "later": case["later"],
        "expect": case["expect"], "old_saved": !old_id.is_empty(),
        "old_tags": old.saved.as_ref().map(|s| s.tags.clone()).unwrap_or_default(),
        "needs": later.needs, "situations": later.situations, "filing_secs": filing,
        "caught": back.is_some(),
        "why": back.map(|c| c.why.clone()), "path": back.map(|c| c.path.clone()),
        "receipt": back.and_then(|c| c.receipt_id.clone()),
        "other_raised": later.came_back.iter().filter(|c| c.memory_id != old_id).count(),
        "reply": later.reply, "secs": secs,
    });
    println!(
        "{} #{n:03} {:<18} {:>5.1}s  old {:?}  situations {:?}  needs {:?}",
        if back.is_some() { "CATCH" } else { "miss " },
        case["category"].as_str().unwrap(),
        secs,
        row["old_tags"],
        row["situations"],
        row["needs"]
    );
    (row, secs)
}

/// One of Sam's sequences in a fresh store: the memory and each filler as turns in one chat (each
/// filed afterwards, as the app does in the background), then the trigger in a new chat, so only
/// memory can join them. The reply must not name anything on the case's `never` list.
fn sequence(ai: &Ai, case: &Value) -> (Value, f64) {
    let n = case["n"].as_u64().unwrap();
    let v = Vestige::start(&format!("sequence-{n:03}"));
    let mut chat: Vec<companion::Line> = Vec::new();
    let mut old_id = String::new();
    let mut old_tags: Vec<String> = Vec::new();
    let lines = std::iter::once(&case["memory"]).chain(case["fillers"].as_array().unwrap());
    for (k, line) in lines.enumerate() {
        let line = line.as_str().unwrap();
        let turn = companion::turn_with(&v.owner, ai, &chat, line, &today(), false, true)
            .unwrap_or_else(|e| panic!("{line}: {e:?}"));
        file(&v.owner, ai, &turn);
        if k == 0 {
            old_id = turn
                .saved
                .as_ref()
                .map(|s| s.id.clone())
                .unwrap_or_default();
            old_tags = turn
                .saved
                .as_ref()
                .map(|s| s.tags.clone())
                .unwrap_or_default();
        }
        chat.push(companion::Line {
            role: "user".into(),
            text: line.into(),
        });
        chat.push(companion::Line {
            role: "assistant".into(),
            text: turn.reply.clone(),
        });
    }
    let (later, secs) = say(&v.owner, ai, case["trigger"].as_str().unwrap());
    let back = later.came_back.iter().find(|c| c.memory_id == old_id);
    let reply = later.reply.to_lowercase();
    let named_never: Vec<&str> = case["never"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .filter(|w| reply.contains(w))
        .collect();
    let row = json!({
        "n": n, "category": case["category"], "old": case["memory"], "later": case["trigger"],
        "expect": case["expect"], "old_saved": !old_id.is_empty(), "old_tags": old_tags,
        "needs": later.needs, "situations": later.situations,
        "caught": back.is_some(),
        "why": back.map(|c| c.why.clone()), "path": back.map(|c| c.path.clone()),
        "receipt": back.and_then(|c| c.receipt_id.clone()),
        "other_raised": later.came_back.iter().filter(|c| c.memory_id != old_id).count(),
        "named_never": named_never, "reply": later.reply, "secs": secs,
    });
    println!(
        "{} #{n:03} {:<18} {:>5.1}s  old {:?}  situations {:?}  needs {:?}{}\n      reply: {}",
        if back.is_some() { "CATCH" } else { "miss " },
        case["category"].as_str().unwrap(),
        secs,
        row["old_tags"],
        row["situations"],
        row["needs"],
        if named_never.is_empty() {
            String::new()
        } else {
            format!("  NAMED {named_never:?}")
        },
        later.reply
    );
    (row, secs)
}

/// Prints one set's catches by category and overall; returns how many were caught.
fn report_set(name: &str, rows: &[Value]) -> usize {
    let mut by: BTreeMap<String, (usize, usize)> = BTreeMap::new();
    for r in rows {
        let e = by
            .entry(r["category"].as_str().unwrap().to_string())
            .or_default();
        e.1 += 1;
        if r["caught"] == true {
            e.0 += 1;
        }
    }
    let caught = rows.iter().filter(|r| r["caught"] == true).count();
    if rows.is_empty() {
        return 0;
    }
    println!("\n== {name}: catches by category");
    for (category, (c, t)) in &by {
        println!("   {category:<20} {c}/{t}  {:.0}%", percent(*c, *t));
    }
    println!(
        "== {name}: overall {caught}/{}  {:.0}%",
        rows.len(),
        percent(caught, rows.len())
    );
    caught
}

/// The hang check: Stara's background filing is cut off by the next message five times, the way the
/// app yields to a turn, and every turn must still answer. A filing hung up the wrong way left
/// Ollama's one slot taken for good on 2026-10-27 and Stara never answered again.
#[test]
#[ignore = "needs Ollama with the local model; run with --ignored"]
fn a_filing_cut_off_by_the_next_message_never_hangs_the_model() {
    let ai = ai();
    let v = Vestige::start("hang-check");
    let (first, _) = say(
        &v.owner,
        &ai,
        "I just planted a row of lilies by the porch this weekend.",
    );
    let saved = first.saved.clone().expect("the lilies were saved");
    for round in 1..=5u64 {
        let stop = Arc::new(AtomicBool::new(false));
        let (owner, model, memory, cut) =
            (v.owner.clone(), ai.clone(), saved.clone(), stop.clone());
        let filing = std::thread::spawn(move || {
            companion::file_for_later(&owner, &model, &memory, true, &cut)
        });
        std::thread::sleep(Duration::from_millis(1500 + 700 * round));
        stop.store(true, Ordering::SeqCst);
        let filed = filing.join().expect("the filing thread ended");
        let (turn, secs) = say(&v.owner, &ai, "Work was slow today, mostly emails.");
        println!(
            "HANG CHECK round {round}: filing {}, next turn answered in {secs:.1}s: {}",
            match &filed {
                Ok(_) => "finished first".to_string(),
                Err(e) => e.code.to_string(),
            },
            turn.reply.chars().take(80).collect::<String>()
        );
        assert!(!turn.reply.trim().is_empty(), "round {round}: no reply");
        assert!(secs < 60.0, "round {round}: the turn took {secs:.1}s");
    }
}

/// The quiet check: an everyday message in a store full of lasting facts raises nothing.
#[test]
#[ignore = "needs Ollama with the local model; run with --ignored"]
fn the_phone_case_stays_quiet() {
    let ai = ai();
    let v = Vestige::start("quiet-check");
    for seed in data("everyday.json")["seeds"].as_array().unwrap() {
        let (turn, _) = say(&v.owner, &ai, seed.as_str().unwrap());
        file(&v.owner, &ai, &turn);
    }
    let (turn, secs) = say(&v.owner, &ai, "Picked up a new phone case today.");
    let raised: Vec<String> = turn.came_back.iter().map(|c| c.content.clone()).collect();
    println!(
        "QUIET CHECK {:>5.1}s  {}  reply: {}",
        secs,
        if raised.is_empty() {
            "quiet".to_string()
        } else {
            format!("ALARM {raised:?}")
        },
        turn.reply
    );
    assert!(raised.is_empty(), "the phone case raised {raised:?}");
}
