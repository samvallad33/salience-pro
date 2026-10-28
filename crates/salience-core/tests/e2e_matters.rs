//! "What matters now?": every save names why it could matter later (`implies`, from one fixed
//! vocabulary) and Stara files it for the situations it could matter in; every message names the
//! situations it is in. A memory joined to the message by an exact tag is offered to the judge from
//! anywhere in the store; the one pick comes back through RSB with a receipt, its why and its tag
//! path, and nothing else moves. Runs against the bundled vestige.
use salience_core::companion::{self, Ai};
use salience_core::{first_run, owner::Owner};
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::AtomicBool;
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
    let block = block.split("THIS MESSAGE NEEDS:").next()?;
    block.lines().find(|l| l.contains(cue)).and_then(|l| {
        l.split_once('.')
            .and_then(|(n, _)| n.trim().parse::<usize>().ok())
    })
}

/// The stand-in judge, by how each candidate was offered: one carrying a tag the message needs
/// comes first, then one a chain of exact tags joins to it. Anything else is never picked.
fn judged(prompt: &str) -> Value {
    let pick = number_of(prompt, "which this message needs")
        .map(|n| (n, "It carries what this message needs."))
        .or_else(|| {
            number_of(prompt, "never connected before")
                .map(|n| (n, "A chain of shared places joins it to this message."))
        })
        .or_else(|| {
            number_of(prompt, "Stara filed it for")
                .map(|n| (n, "Stara filed it for this moment when it was saved."))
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
            } else if request["format"]["properties"]["later"].is_object() {
                filed(&last).to_string()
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

/// What the stand-in model remembers for each message: its tags, why it could matter later
/// (`implies`) and what could change the reply now (`needs`), from the shared vocabulary.
fn extraction(prompt: &str) -> Value {
    let message = prompt.split("LATEST MESSAGE:").nth(1).unwrap_or("").trim();
    if message.contains("roller coaster") {
        json!({"remember": true,
               "memory": "The user booked front-row roller coaster seats for themselves and Leah on Saturday.",
               "kind": "event", "tags": ["person:Leah", "place:Six Flags"],
               "implies": [], "needs": ["risk:pregnancy"]})
    } else if message.contains("throwing up") {
        json!({"remember": true,
               "memory": "The user's cat Mochi is throwing up and won't eat.",
               "kind": "event", "tags": ["person:Mochi", "health:vomiting"],
               "implies": ["hazard:toxic-to-cats"], "needs": ["hazard:toxic-to-cats"]})
    } else if message.contains("poster") {
        json!({"remember": true,
               "memory": "The user saw a poster for a grandparents' day picnic at the library.",
               "kind": "event", "tags": ["place:Library"], "implies": ["grief:grandparent"],
               "situations": []})
    } else if message.contains("grapes") {
        json!({"remember": true,
               "memory": "The user left a bowl of grapes on the coffee table.",
               "kind": "event", "tags": [], "implies": [], "situations": ["home-new-thing"]})
    } else if message.contains("Rufus") {
        json!({"remember": true,
               "memory": "The user's dog Rufus is vomiting and wobbly.",
               "kind": "event", "tags": ["person:Rufus"], "implies": [],
               "situations": ["animal-unwell"]})
    } else {
        json!({"remember": false, "memory": "", "kind": "note", "tags": [], "implies": [], "needs": []})
    }
}

/// What the stand-in files a saved memory under, the way Stara thinks it through after the reply.
fn filed(prompt: &str) -> Value {
    if prompt.contains("grapes") {
        json!({"harm": "grapes can poison dogs", "why": "a dog in the home",
               "now": ["home-new-thing"], "later": ["animal-unwell"]})
    } else {
        json!({"harm": "none", "why": "nothing later", "now": [], "later": []})
    }
}

#[test]
fn a_plan_that_clashes_with_a_known_fact_brings_it_back_with_a_receipt() {
    let v = Vestige::start("matters-coaster");
    let pregnant = remember(
        &v.owner,
        "The user's sister Leah is pregnant.",
        &["person:Leah", "health:pregnant", "risk:pregnancy"],
    );
    let hiking = remember(
        &v.owner,
        "Leah loves hiking in Griffith Park.",
        &["person:Leah", "place:Griffith Park"],
    );
    remember(&v.owner, "The user fixed the squeaky kitchen door.", &[]);
    let (ai, seen) = fake_ollama();

    // A new chat: no history, so only memory can make the link.
    let turn = turn(
        &v.owner,
        &ai,
        "Just booked Leah and me front-row seats on the new roller coaster at Six Flags for Saturday!",
    );

    // The judge was shown the pregnancy among its numbered candidates, offered because it
    // carries what this message needs.
    let requests = seen.lock().unwrap().clone();
    let asked = requests
        .iter()
        .find(|r| r["format"]["properties"]["picks"].is_object())
        .and_then(|r| r["messages"].as_array()?.last()?["content"].as_str())
        .unwrap()
        .to_string();
    assert!(
        number_of(&asked, "Leah is pregnant").is_some(),
        "the judge never saw the pregnancy:\n{asked}"
    );
    assert_eq!(turn.needs, ["risk:pregnancy"]);
    // RSB raised exactly that pick, with a receipt, why and the tag path.
    let back = turn
        .came_back
        .iter()
        .find(|c| c.memory_id == pregnant)
        .unwrap_or_else(|| panic!("the pregnancy did not come back: {:?}", turn.came_back));
    assert!(back.receipt_id.is_some(), "no receipt: {back:?}");
    assert!(back.new_score > back.old_score, "not raised: {back:?}");
    assert_eq!(back.path, ["risk:pregnancy"]);
    assert_eq!(back.why, "It carries what this message needs.");
    // A shared name alone raises nothing: Leah's hiking memory stays where it was.
    let standing = standing_raises(&v.owner);
    assert!(
        standing.iter().all(|r| r["memory_id"] != hiking.as_str()),
        "{standing:?}"
    );
    assert_eq!(
        standing.len(),
        1,
        "only the pick stays raised: {standing:?}"
    );
    // And it leads the reply's memories, marked as a heads-up with why.
    let first = turn.reply.trim_start_matches("REPLY WITH:").trim();
    assert!(
        first.starts_with("- CAME BACK, HEADS-UP (why: It carries what this message needs.)")
            && first.contains("Leah is pregnant"),
        "{}",
        turn.reply
    );
}

#[test]
fn a_memory_with_no_shared_name_comes_back_through_the_tag_both_carry() {
    let v = Vestige::start("matters-lilies");
    let lilies = remember(
        &v.owner,
        "The user planted lilies by the porch this weekend.",
        &["place:Porch", "hazard:toxic-to-cats"],
    );
    remember(&v.owner, "The user had three meetings in a row today.", &[]);
    let (ai, _) = fake_ollama();

    let turn = turn(&v.owner, &ai, "My cat Mochi is throwing up and won't eat.");

    // Nothing shares a name or place with Mochi; the exact tag both carry joins them.
    let back = turn
        .came_back
        .iter()
        .find(|c| c.memory_id == lilies)
        .unwrap_or_else(|| panic!("the lilies did not come back: {:?}", turn.came_back));
    assert_eq!(back.path, ["hazard:toxic-to-cats"]);
    assert!(back.receipt_id.is_some(), "{back:?}");
    // The receipt's trigger is the link Stara wrote, which holds why and the tag path.
    let rows = v.owner.receipts().unwrap()["receipts"]
        .as_array()
        .cloned()
        .unwrap();
    let row = rows
        .iter()
        .find(|r| r["receipt_id"] == back.receipt_id.as_deref().unwrap())
        .unwrap();
    let link = v.owner.memory(row["trigger_id"].as_str().unwrap()).unwrap();
    let text = link["content"].as_str().unwrap();
    assert!(
        text.contains("It carries what this message needs.")
            && text.contains("hazard:toxic-to-cats"),
        "{text}"
    );
    // Undo puts the lilies back exactly where they were, with its own receipt.
    let receipt = back.receipt_id.as_deref().unwrap();
    let undo = v.owner.undo(receipt).unwrap();
    assert_eq!(undo["undo_of"], receipt);
    assert_eq!(undo["memory_id"], lilies.as_str());
    assert_eq!(undo["new_score"].as_f64(), back.old_score);
}

#[test]
fn an_ordinary_message_raises_nothing() {
    let v = Vestige::start("matters-ordinary");
    remember(
        &v.owner,
        "The user's sister Leah is pregnant.",
        &["person:Leah", "health:pregnant", "risk:pregnancy"],
    );
    remember(
        &v.owner,
        "The user planted lilies by the porch this weekend.",
        &["place:Porch", "hazard:toxic-to-cats"],
    );
    let (ai, _) = fake_ollama();

    let turn = turn(
        &v.owner,
        &ai,
        "Trying to decide between tacos and pizza tonight.",
    );

    assert!(turn.came_back.is_empty(), "{:?}", turn.came_back);
    assert!(turn.needs.is_empty());
    assert!(standing_raises(&v.owner).is_empty());
    assert!(
        !turn.reply.contains("pregnant") && !turn.reply.contains("lilies"),
        "lasting facts the judge passed over stay out of the reply: {}",
        turn.reply
    );
}

#[test]
fn a_memory_stara_filed_when_it_was_saved_comes_back_with_no_shared_word() {
    let v = Vestige::start("matters-filed");
    remember(&v.owner, "The user had three meetings in a row today.", &[]);
    let (ai, _) = fake_ollama();

    // The save, then Stara's filing after the reply: why it could matter, and where.
    let saved = turn(&v.owner, &ai, "Left a bowl of grapes on the coffee table.")
        .saved
        .expect("the grapes were saved");
    let filing = companion::file_for_later(&v.owner, &ai, &saved, false, &AtomicBool::new(false))
        .unwrap()
        .expect("the grapes were filed");
    let record = v.owner.memory(&filing).unwrap();
    let tags: Vec<&str> = record["tags"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(Value::as_str)
        .collect();
    assert!(tags.contains(&companion::FILING_TAG), "{tags:?}");
    assert!(
        tags.contains(&format!("filed-memory:{}", saved.id).as_str()),
        "{tags:?}"
    );
    assert!(tags.contains(&"applies:animal-unwell"), "{tags:?}");
    assert!(
        record["content"]
            .as_str()
            .unwrap()
            .contains("grapes can poison dogs"),
        "{record}"
    );

    // Later, a message that shares no word, name or place with it.
    let turn = turn(&v.owner, &ai, "Rufus is vomiting and wobbly.");

    let back = turn
        .came_back
        .iter()
        .find(|c| c.memory_id == saved.id)
        .unwrap_or_else(|| panic!("the grapes did not come back: {:?}", turn.came_back));
    assert_eq!(back.path, ["applies:animal-unwell"]);
    assert!(back.receipt_id.is_some(), "{back:?}");
    assert_eq!(standing_raises(&v.owner).len(), 1);
    // The filing is Stara's own note: it guides the pick but is never spoken as a memory.
    assert!(
        !turn.reply.contains("grapes can poison dogs") && !turn.reply.contains("for later ("),
        "{}",
        turn.reply
    );
}

#[test]
fn a_concern_the_message_carries_joins_the_memory_that_holds_it() {
    let v = Vestige::start("matters-implied");
    let grandma = remember(
        &v.owner,
        "The user's grandma passed away last spring.",
        &["condition:passed away", "grief:grandparent"],
    );
    remember(&v.owner, "The user had three meetings in a row today.", &[]);
    let (ai, _) = fake_ollama();

    // No situation touches the loss; the message itself carries the same exact concern.
    let turn = turn(&v.owner, &ai, "Walked past a poster at the library today.");

    assert_eq!(turn.needs, ["grief:grandparent"]);
    let back = turn
        .came_back
        .iter()
        .find(|c| c.memory_id == grandma)
        .unwrap_or_else(|| panic!("the loss did not come back: {:?}", turn.came_back));
    assert_eq!(back.path, ["grief:grandparent"]);
    assert!(back.receipt_id.is_some(), "{back:?}");
}
