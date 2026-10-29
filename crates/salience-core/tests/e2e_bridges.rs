//! Reaching the whole store: a GhostLink bridge offers the judge a memory never connected to the new
//! one, joined by a chain of exact shared identities and carrying its proof path; the pick comes back
//! with a receipt and nothing else moves. A fact buried behind many newer memories still reaches the
//! judge through the tag both carry; the companion tag alone never bridges. Runs against the bundled
//! vestige.
use salience_core::companion::{self, Ai};
use salience_core::{first_run, owner::Owner};
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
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

/// A new, empty folder for one test's store.
fn scratch(name: &str) -> PathBuf {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../.test-tmp")
        .join(format!("e2e-{name}-{}-{stamp}", std::process::id()))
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

/// The number the judge would give a memory: its line under CANDIDATES that contains `cue`.
fn number_of(prompt: &str, cue: &str) -> Option<usize> {
    let block = prompt.split("CANDIDATES:").nth(1)?;
    let block = block.split("THIS MESSAGE IS ABOUT:").next()?;
    block.lines().find(|l| l.contains(cue)).and_then(|l| {
        l.split_once('.')
            .and_then(|(n, _)| n.trim().parse::<usize>().ok())
    })
}

/// The stand-in judge, by how each candidate was offered: a lasting fact about someone the message
/// names comes first, when the message is about something, then one a chain of exact tags joins to
/// it. Anything else is never picked.
fn judged(prompt: &str) -> Value {
    let about = prompt
        .lines()
        .find_map(|l| l.strip_prefix("THIS MESSAGE IS ABOUT: "))
        .unwrap_or("none");
    let card = |cue: &str| {
        let n = number_of(prompt, cue)?;
        let block = prompt.split("CANDIDATES:").nth(1)?;
        let line = block.lines().find(|l| l.starts_with(&format!("{n}.")))?;
        (about != "none" && line.contains("[carries ")).then_some(n)
    };
    let pick = card("named here")
        .map(|n| (n, "It is about someone this message names."))
        .or_else(|| {
            number_of(prompt, "never connected before")
                .map(|n| (n, "A chain of shared places joins it to this message."))
        });
    match pick {
        Some((n, why)) => json!({"picks": [{"n": n, "why": why}]}),
        None => json!({"picks": []}),
    }
}

/// A stand-in for Ollama: the memory step answers with `extraction`, the judge with `judged`, and
/// the reply echoes the memories it was given, so a test can see exactly what context it had.
fn fake_ollama() -> (Ai, Arc<Mutex<Vec<Value>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let seen = Arc::new(Mutex::new(Vec::new()));
    let log = seen.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut length = 0usize;
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                    break;
                }
                if let Some(v) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                    length = v.trim().parse().unwrap_or(0);
                }
            }
            let mut body = vec![0; length];
            reader.read_exact(&mut body).unwrap();
            let request: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
            log.lock().unwrap().push(request.clone());
            let messages = request["messages"].as_array().cloned().unwrap_or_default();
            let last = messages
                .last()
                .and_then(|m| m["content"].as_str())
                .unwrap_or("")
                .to_string();
            let system = messages
                .first()
                .and_then(|m| m["content"].as_str())
                .unwrap_or("");
            let memories = system
                .split("MEMORIES:")
                .nth(1)
                .unwrap_or("")
                .split("\n\nCHECK BEFORE YOU OFFER")
                .next()
                .unwrap_or("")
                .trim()
                .to_string();
            let content = if request["format"]["properties"]["picks"].is_object() {
                judged(&last).to_string()
            } else if request["format"]["properties"]["rules_out"].is_object() {
                // The reply on a turn that raised a safety concern, checked before it is shown.
                json!({"rules_out": [], "warning": format!("REPLY WITH: {memories}"), "help": ""})
                    .to_string()
            } else if request.get("format").is_some() {
                extraction(&last).to_string()
            } else {
                format!("REPLY WITH: {memories}")
            };
            let reply = json!({"message": {"role": "assistant", "content": content}, "done": true})
                .to_string();
            let _ = write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}",
                reply.len()
            );
        }
    });
    (
        Ai::ollama(format!("http://127.0.0.1:{port}"), "stand-in"),
        seen,
    )
}

/// Saves a memory directly, the way Talk stores one: its tags, its own RSB handle, the companion tag.
fn remember(owner: &Owner, content: &str, tags: &[&str]) -> String {
    let mut tags: Vec<String> = tags.iter().map(|t| t.to_string()).collect();
    let n = HANDLES.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    tags.push(format!("{}{n:016x}", companion::HANDLE_PREFIX));
    tags.push("companion".into());
    owner.ingest(content, "fact", &tags).unwrap()["nodeId"]
        .as_str()
        .unwrap()
        .to_string()
}

static HANDLES: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(1);

fn turn(owner: &Owner, ai: &Ai, message: &str) -> companion::Turn {
    companion::turn_with(
        owner,
        ai,
        &[],
        message,
        "Monday, October 26, 2026",
        false,
        true,
    )
    .unwrap()
}

/// Raises still standing in the store's Backfill ledger: not undone, and not an undo itself.
fn standing_raises(owner: &Owner) -> Vec<Value> {
    let rows = owner.receipts().unwrap()["receipts"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let undone: Vec<String> = rows
        .iter()
        .filter_map(|r| r["undo_of"].as_str().map(str::to_string))
        .collect();
    rows.into_iter()
        .filter(|r| r["undo_of"].is_null())
        .filter(|r| r["new_score"].as_f64() > r["old_score"].as_f64())
        .filter(|r| !undone.iter().any(|u| r["receipt_id"] == u.as_str()))
        .collect()
}

/// What the stand-in model remembers for each message. Nothing is filed for Mochi's situation,
/// so only GhostLink's chain can bring the lilies in.
fn extraction(prompt: &str) -> Value {
    let message = prompt.split("LATEST MESSAGE:").nth(1).unwrap_or("").trim();
    if message.contains("Mochi") {
        json!({"remember": true, "memory": "The user's cat Mochi seems tired and is not eating.",
               "kind": "event", "tags": ["person:Mochi", "health:not eating"],
               "evidence": [{"tag": "health:not eating", "quote": "won't eat"}],
               "situations": ["pet is sick"], "involves": []})
    } else if message.contains("roller coaster") {
        json!({"remember": true,
               "memory": "The user booked front-row roller coaster seats for themselves and Leah.",
               "kind": "event", "tags": ["person:Leah", "place:Six Flags"], "evidence": [],
               "situations": ["amusement park"], "involves": ["roller coaster ride"]})
    } else if message.contains("Priya") {
        json!({"remember": true, "memory": "The user is meeting Priya for lunch on Friday.",
               "kind": "event", "tags": ["person:Priya"], "evidence": [],
               "situations": ["lunch out"], "involves": []})
    } else {
        json!({"remember": false, "memory": "", "kind": "note", "tags": [], "evidence": [],
               "situations": [], "involves": []})
    }
}

#[test]
fn a_never_connected_memory_comes_back_through_a_chain_of_shared_identities() {
    let v = Vestige::start("bridge-lilies");
    let lilies = remember(
        &v.owner,
        "The user planted lilies by the porch this weekend.",
        &["place:Porch"],
    );
    let nap = remember(
        &v.owner,
        "Mochi naps on the porch every afternoon.",
        &["person:Mochi", "place:Porch"],
    );
    remember(&v.owner, "The user had three meetings in a row today.", &[]);
    let (ai, _) = fake_ollama();

    let turn = turn(&v.owner, &ai, "Mochi seems tired and won't eat.");

    // The lilies share nothing with the new memory: GhostLink's bridge reaches them through
    // Mochi's nap on the porch, the judge picks them, and the proof says exactly how.
    let chain = vec![
        "person:Mochi".to_string(),
        "Mochi naps on the porch every afternoon.".to_string(),
        "place:Porch".to_string(),
    ];
    assert!(
        turn.bridges
            .iter()
            .any(|b| b.memory_id == lilies && b.path == chain),
        "{:?}",
        turn.bridges
    );
    let back = turn
        .came_back
        .iter()
        .find(|c| c.memory_id == lilies)
        .unwrap_or_else(|| panic!("the lilies did not come back: {:?}", turn.came_back));
    assert_eq!(back.path, chain);
    assert!(back.receipt_id.is_some(), "{back:?}");
    // The nap shares Mochi's name and stays where it was: only the pick is raised.
    let standing = standing_raises(&v.owner);
    assert!(
        standing.iter().all(|r| r["memory_id"] != nap.as_str()),
        "{standing:?}"
    );
    assert_eq!(standing.len(), 1, "{standing:?}");
}

#[test]
fn a_fact_buried_behind_many_newer_memories_still_comes_back() {
    let v = Vestige::start("bridge-buried");
    let pregnant = remember(
        &v.owner,
        "The user's sister Leah is pregnant.",
        &["person:Leah", "health:pregnant"],
    );
    // Push her far past the newest memories the judge would see by default.
    for k in 0..55 {
        remember(&v.owner, &format!("The user ran errand number {k}."), &[]);
    }
    let (ai, seen) = fake_ollama();

    let turn = turn(
        &v.owner,
        &ai,
        "Just booked Leah and me front-row seats on the new roller coaster at Six Flags for Saturday!",
    );

    let requests = seen.lock().unwrap().clone();
    let asked = requests
        .iter()
        .find(|r| r["format"]["properties"]["picks"].is_object())
        .and_then(|r| r["messages"].as_array()?.last()?["content"].as_str())
        .unwrap()
        .to_string();
    assert!(
        number_of(&asked, "Leah is pregnant").is_some(),
        "the buried pregnancy never reached the judge:\n{asked}"
    );
    assert!(
        turn.came_back
            .iter()
            .any(|c| c.memory_id == pregnant && c.receipt_id.is_some()),
        "{:?}",
        turn.came_back
    );
}

#[test]
fn memories_that_share_only_the_companion_tag_never_bridge() {
    let v = Vestige::start("bridge-none");
    for k in 0..6 {
        remember(
            &v.owner,
            &format!("The user watered the garden, day {k}."),
            &[],
        );
    }
    remember(
        &v.owner,
        "Priya likes the corner table at Luigi's.",
        &["person:Priya", "place:Luigi's"],
    );
    let (ai, _) = fake_ollama();

    let turn = turn(&v.owner, &ai, "Meeting Priya for lunch on Friday.");

    // Priya's own memory shares her name, so it is a direct link, not a bridge; nothing else is
    // joined to her by a typed identity, so there is nothing never-connected to bring in.
    assert!(turn.bridges.is_empty(), "{:?}", turn.bridges);
    assert!(turn.came_back.is_empty(), "{:?}", turn.came_back);
}
