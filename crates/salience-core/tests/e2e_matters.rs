//! "What matters now?", open and learned: Stara files every save under situations in her own plain
//! words, reusing the ones the person's store already holds, and names the situations of every
//! message the same way, so the join stays an exact `applies:` tag with no fixed list. Whoever a
//! message names brings their lasting facts to the judge (people cards). A fact tag is stored only
//! with the words in the message that say it. Up to two picks come back through RSB, each with a
//! receipt, its why, its tone and its tag path, and nothing else moves. Runs against the bundled
//! vestige.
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

/// The candidate lines the judge was shown, numbered as it saw them.
fn candidates(prompt: &str) -> Vec<(usize, String)> {
    let block = prompt.split("CANDIDATES:").nth(1).unwrap_or("");
    let block = block.split("THIS MESSAGE IS ABOUT:").next().unwrap_or("");
    block
        .lines()
        .filter_map(|l| {
            let (n, _) = l.split_once('.')?;
            Some((n.trim().parse().ok()?, l.to_string()))
        })
        .collect()
}

/// The number the judge would give a memory: its line under CANDIDATES that contains `cue`.
fn number_of(prompt: &str, cue: &str) -> Option<usize> {
    candidates(prompt)
        .into_iter()
        .find(|(_, l)| l.contains(cue))
        .map(|(n, _)| n)
}

/// The stand-in judge, by how each candidate was offered: one Stara filed for a situation this
/// message meets first, then one a chain of exact tags joins to it, then a lasting fact about
/// someone the message names, when the message is about something. At most two, a loss gently.
fn judged(prompt: &str) -> Value {
    let about = prompt
        .lines()
        .find_map(|l| l.strip_prefix("THIS MESSAGE IS ABOUT: "))
        .unwrap_or("none");
    // Each line's rank and why, by how it was offered; None is never picked.
    let kind = |line: &str| -> Option<(u8, &str)> {
        if line.contains("Stara filed it for") {
            Some((0, "Stara filed it for this moment when it was saved."))
        } else if line.contains("never connected before") {
            Some((1, "A chain of shared places joins it to this message."))
        } else if about != "none" && line.contains("named here") && line.contains("[carries ") {
            Some((2, "It is about someone this message names."))
        } else {
            None
        }
    };
    let mut ranked: Vec<(u8, usize, &str, bool)> = candidates(prompt)
        .iter()
        .filter_map(|(n, line)| {
            let (rank, why) = kind(line)?;
            Some((rank, *n, why, line.contains("passed away")))
        })
        .collect();
    ranked.sort();
    let picks: Vec<Value> = ranked
        .into_iter()
        .take(2)
        .map(|(_, n, why, loss)| {
            json!({"n": n, "why": why, "tone": if loss { "gentle" } else { "heads-up" }})
        })
        .collect();
    json!({"picks": picks})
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

/// The person's filed situations, as the memory step was shown them.
fn filed_in(prompt: &str) -> Vec<String> {
    prompt
        .lines()
        .find_map(|l| l.strip_prefix("FILED SITUATIONS: "))
        .filter(|l| *l != "none yet")
        .map(|l| l.split(", ").map(str::to_string).collect())
        .unwrap_or_default()
}

/// What the stand-in calls a situation: a filed one when it fits, the way the prompt asks, and its
/// own words otherwise. A test that finds the filed one proves the learned list reached the model.
fn reuse(prompt: &str, filed: &str, own: &str) -> String {
    if filed_in(prompt).iter().any(|f| f == filed) {
        filed.into()
    } else {
        own.into()
    }
}

/// What the stand-in model remembers for each message: its tags with the words that state each
/// fact, and the situations it is about and involves.
fn extraction(prompt: &str) -> Value {
    let message = prompt.split("LATEST MESSAGE:").nth(1).unwrap_or("").trim();
    let saying = |memory: &str,
                  kind: &str,
                  tags: Value,
                  evidence: Value,
                  situations: Value,
                  involves: Value| {
        json!({"notice": "", "remember": true, "memory": memory, "kind": kind, "tags": tags,
               "evidence": evidence, "situations": situations, "involves": involves})
    };
    if message.contains("roller coaster") {
        saying(
            "The user booked front-row roller coaster seats for themselves and Leah on Saturday.",
            "event",
            json!(["person:Leah", "place:Six Flags"]),
            json!([]),
            json!(["amusement park"]),
            json!(["roller coaster ride"]),
        )
    } else if message.contains("Planted lilies") {
        saying(
            "The user planted lilies by the porch this weekend.",
            "event",
            json!(["place:Porch"]),
            json!([]),
            json!(["gardening"]),
            json!([]),
        )
    } else if message.contains("throwing up") {
        saying(
            "The user's cat Mochi is throwing up and won't eat.",
            "event",
            json!(["person:Mochi", "health:vomiting"]),
            json!([{"tag": "health:vomiting", "quote": "is throwing up"}]),
            json!([reuse(prompt, "pet-is-sick", "my cat threw up")]),
            json!([]),
        )
    } else if message.contains("poster") {
        saying(
            "The user saw a poster for a grandparents' day picnic at the library.",
            "event",
            json!(["place:Library"]),
            json!([]),
            json!([reuse(prompt, "grandparents-day", "library poster")]),
            json!([]),
        )
    } else if message.contains("grapes") {
        saying(
            "The user left a bowl of grapes on the coffee table.",
            "event",
            json!([]),
            json!([]),
            json!(["bringing food home"]),
            json!([]),
        )
    } else if message.contains("Rufus") {
        saying(
            "The user's dog Rufus is vomiting and wobbly.",
            "event",
            json!(["person:Rufus"]),
            json!([]),
            json!([reuse(prompt, "pet-is-sick", "dog vomiting")]),
            json!([]),
        )
    } else if message.contains("stuffed bunny") {
        saying(
            "The user's little sister Mia can't fall asleep without her stuffed bunny.",
            "fact",
            json!(["person:Mia", "preference:sleep=stuffed bunny"]),
            json!([{"tag": "preference:sleep=stuffed bunny",
                    "quote": "can't fall asleep without her stuffed bunny"}]),
            json!([]),
            json!([]),
        )
    } else if message.contains("sleepover") {
        saying(
            "Mia is going to her first sleepover at Ava's house tonight.",
            "event",
            json!(["person:Mia", "person:Ava"]),
            json!([]),
            json!(["sleepover"]),
            json!(["sleeping away from home", "snacks"]),
        )
    } else if message.contains("oyster bar") {
        // The model labels an allergy nobody stated, with words the message never says.
        saying(
            "The user is taking Priya to an oyster bar on Friday.",
            "event",
            json!(["person:Priya", "food:oysters", "allergy:shellfish"]),
            json!([{"tag": "allergy:shellfish", "quote": "Priya is allergic to shellfish"}]),
            json!(["dinner out"]),
            json!(["eating raw shellfish"]),
        )
    } else {
        json!({"notice": "", "remember": false, "memory": "", "kind": "note", "tags": [],
               "evidence": [], "situations": ["choosing dinner"], "involves": []})
    }
}

/// What the stand-in files a saved memory under, the way Stara thinks it through after the reply:
/// plain words of its own, and what the memory rules out.
fn filed(prompt: &str) -> Value {
    if prompt.contains("grapes") {
        json!({"harm": "grapes can poison dogs", "why": "a dog in the home",
               "now": ["bringing food home"], "later": ["pet is sick"],
               "rules_out": ["grapes", "raisins"]})
    } else if prompt.contains("lilies") {
        json!({"harm": "every part of a lily can poison a cat", "why": "a cat in the home",
               "now": ["gardening"], "later": ["Pet is sick!", "bringing a pet home"],
               "rules_out": ["lilies", "lily pollen"]})
    } else if prompt.contains("passed away") {
        json!({"harm": "none", "why": "a loss that family days can bring back",
               "now": [], "later": ["grandparents day", "family holiday"], "rules_out": []})
    } else {
        json!({"harm": "none", "why": "nothing later", "now": [], "later": [], "rules_out": []})
    }
}

/// The request the stand-in answered as `kind` ("picks", "later" or "tags"), last one first.
fn asked(seen: &Arc<Mutex<Vec<Value>>>, kind: &str) -> Vec<Value> {
    let mut found: Vec<Value> = seen
        .lock()
        .unwrap()
        .iter()
        .filter(|r| r["format"]["properties"][kind].is_object())
        .filter(|r| kind != "rules_out" || !r["format"]["properties"]["later"].is_object())
        .cloned()
        .collect();
    found.reverse();
    found
}

/// The user message of a request the stand-in answered.
fn prompt_of(request: &Value) -> String {
    request["messages"]
        .as_array()
        .and_then(|m| m.last())
        .and_then(|m| m["content"].as_str())
        .unwrap_or_default()
        .to_string()
}

/// Files `saved` the way the app does after the reply.
fn file(owner: &Owner, ai: &Ai, saved: &companion::Saved) -> Value {
    let filing = companion::file_for_later(owner, ai, saved, false, &AtomicBool::new(false))
        .unwrap()
        .expect("it was filed");
    owner.memory(&filing).unwrap()
}

fn tags_of(record: &Value) -> Vec<String> {
    record["tags"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(Value::as_str)
        .map(str::to_string)
        .collect()
}

#[test]
fn a_plan_that_names_someone_brings_back_their_fact_with_a_receipt() {
    let v = Vestige::start("matters-coaster");
    let pregnant = remember(
        &v.owner,
        "The user's sister Leah is pregnant.",
        &["person:Leah", "health:pregnant"],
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

    // The judge was shown Leah's pregnancy on her people card, though the message tells no fact.
    let judge = prompt_of(&asked(&seen, "picks")[0]);
    let n = number_of(&judge, "Leah is pregnant")
        .unwrap_or_else(|| panic!("the judge never saw the pregnancy:\n{judge}"));
    let line = &candidates(&judge)[n - 1].1;
    assert!(
        line.contains("[about Leah, named here]") && line.contains("[carries health:pregnant]"),
        "{line}"
    );
    assert!(
        judge.contains("THIS MESSAGE IS ABOUT: amusement-park, roller-coaster-ride"),
        "{judge}"
    );
    assert_eq!(turn.situations, ["amusement-park", "roller-coaster-ride"]);
    assert!(turn.needs.is_empty(), "nothing is filed for them yet");
    // RSB raised exactly that pick, with a receipt, why and the tag path.
    let back = turn
        .came_back
        .iter()
        .find(|c| c.memory_id == pregnant)
        .unwrap_or_else(|| panic!("the pregnancy did not come back: {:?}", turn.came_back));
    assert!(back.receipt_id.is_some(), "no receipt: {back:?}");
    assert!(back.new_score > back.old_score, "not raised: {back:?}");
    assert_eq!(back.path, ["person:Leah"]);
    assert_eq!(back.why, "It is about someone this message names.");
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
        first.starts_with("- CAME BACK, HEADS-UP (why: It is about someone this message names.)")
            && first.contains("Leah is pregnant"),
        "{}",
        turn.reply
    );
}

#[test]
fn a_situation_stara_coined_is_reused_and_what_it_rules_out_is_checked() {
    let v = Vestige::start("matters-lilies");
    remember(&v.owner, "The user had three meetings in a row today.", &[]);
    let (ai, seen) = fake_ollama();

    // The save, then Stara's filing in her own words: "Pet is sick!" is stored as pet-is-sick.
    let saved = turn(&v.owner, &ai, "Planted lilies by the porch this weekend.")
        .saved
        .expect("the lilies were saved");
    let record = file(&v.owner, &ai, &saved);
    let tags = tags_of(&record);
    for t in [
        "applies:gardening",
        "applies:pet-is-sick",
        "applies:bringing-a-pet-home",
    ] {
        assert!(tags.contains(&t.to_string()), "{t}: {tags:?}");
    }
    let content = record["content"].as_str().unwrap();
    assert!(
        content.ends_with("Rules out: lilies, lily pollen"),
        "{content}"
    );

    // Later, the memory step is shown what the store is filed under, and reuses it.
    let turn = turn(&v.owner, &ai, "My cat Mochi is throwing up and won't eat.");
    let extract = prompt_of(&asked(&seen, "tags")[0]);
    let filed = filed_in(&extract);
    assert!(filed.contains(&"pet-is-sick".to_string()), "{extract}");
    assert_eq!(turn.situations, ["pet-is-sick"]);
    assert_eq!(turn.needs, ["applies:pet-is-sick"]);

    // Nothing shares a name or place with Mochi; the situation both name joins them.
    let back = turn
        .came_back
        .iter()
        .find(|c| c.memory_id == saved.id)
        .unwrap_or_else(|| panic!("the lilies did not come back: {:?}", turn.came_back));
    assert_eq!(back.path, ["applies:pet-is-sick"]);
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
        text.contains("Stara filed it for this moment when it was saved.")
            && text.contains("applies:pet-is-sick"),
        "{text}"
    );
    // The lilies carry no fact tag, yet what their filing rules out reaches the reply's check.
    let guard = asked(&seen, "rules_out");
    let system = guard[0]["messages"][0]["content"].as_str().unwrap();
    assert!(
        system.contains("ALREADY RULED OUT: lilies, lily pollen"),
        "{system}"
    );
    // Undo puts the lilies back exactly where they were, with its own receipt.
    let receipt = back.receipt_id.as_deref().unwrap();
    let undo = v.owner.undo(receipt).unwrap();
    assert_eq!(undo["undo_of"], receipt);
    assert_eq!(undo["memory_id"], saved.id.as_str());
    assert_eq!(undo["new_score"].as_f64(), back.old_score);
}

#[test]
fn an_ordinary_message_raises_nothing() {
    let v = Vestige::start("matters-ordinary");
    remember(
        &v.owner,
        "The user's sister Leah is pregnant.",
        &["person:Leah", "health:pregnant"],
    );
    remember(
        &v.owner,
        "The user planted lilies by the porch this weekend.",
        &["place:Porch"],
    );
    let (ai, _) = fake_ollama();

    let turn = turn(
        &v.owner,
        &ai,
        "Trying to decide between tacos and pizza tonight.",
    );

    assert_eq!(turn.situations, ["choosing-dinner"]);
    assert!(turn.came_back.is_empty(), "{:?}", turn.came_back);
    assert!(turn.needs.is_empty());
    assert!(standing_raises(&v.owner).is_empty());
    assert!(
        !turn.reply.contains("pregnant"),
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
    let record = file(&v.owner, &ai, &saved);
    let tags = tags_of(&record);
    assert!(
        tags.contains(&companion::FILING_TAG.to_string()),
        "{tags:?}"
    );
    assert!(
        tags.contains(&format!("filed-memory:{}", saved.id)),
        "{tags:?}"
    );
    assert!(
        tags.contains(&"applies:pet-is-sick".to_string()),
        "{tags:?}"
    );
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
    assert_eq!(back.path, ["applies:pet-is-sick"]);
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
fn a_loss_comes_back_gently_for_the_day_it_was_filed_for() {
    let v = Vestige::start("matters-loss");
    let grandma = remember(
        &v.owner,
        "The user's grandma passed away last spring.",
        &["condition:passed away"],
    );
    remember(&v.owner, "The user had three meetings in a row today.", &[]);
    let (ai, _) = fake_ollama();
    file(
        &v.owner,
        &ai,
        &companion::Saved {
            id: grandma.clone(),
            memory: "The user's grandma passed away last spring.".into(),
            tags: vec!["condition:passed away".into()],
        },
    );

    // No word of the message names the loss; the situation it was filed for does.
    let turn = turn(&v.owner, &ai, "Walked past a poster at the library today.");

    assert_eq!(turn.needs, ["applies:grandparents-day"]);
    let back = turn
        .came_back
        .iter()
        .find(|c| c.memory_id == grandma)
        .unwrap_or_else(|| panic!("the loss did not come back: {:?}", turn.came_back));
    assert_eq!(back.path, ["applies:grandparents-day"]);
    assert!(back.receipt_id.is_some(), "{back:?}");
    assert!(turn.reply.contains("CAME BACK, GENTLE"), "{}", turn.reply);
}

#[test]
fn two_facts_about_who_a_plan_names_both_come_back() {
    let v = Vestige::start("matters-sleepover");
    let (ai, seen) = fake_ollama();
    let peanuts = remember(
        &v.owner,
        "Mia is allergic to peanuts.",
        &["person:Mia", "allergy:peanuts"],
    );
    remember(&v.owner, "The user had three meetings in a row today.", &[]);
    // A fact no list ever held, kept because the message says it. Its turn undoes the raise
    // Backfill makes on its own when a save names one person with a fact.
    let bunny = turn(
        &v.owner,
        &ai,
        "My little sister Mia can't fall asleep without her stuffed bunny.",
    );
    assert!(
        bunny.came_back.is_empty(),
        "a fact alone meets no plan: {:?}",
        bunny.came_back
    );
    let bunny = bunny.saved.expect("the bunny was saved");
    assert_eq!(bunny.tags, ["person:Mia", "preference:sleep=stuffed bunny"]);
    assert!(standing_raises(&v.owner).is_empty());

    let turn = turn(
        &v.owner,
        &ai,
        "Mia is going to her first sleepover at Ava's house tonight!",
    );

    assert_eq!(
        turn.situations,
        ["sleepover", "sleeping-away-from-home", "snacks"]
    );
    let back: Vec<&str> = turn
        .came_back
        .iter()
        .map(|c| c.memory_id.as_str())
        .collect();
    assert_eq!(back.len(), 2, "{:?}", turn.came_back);
    assert!(
        back.contains(&bunny.id.as_str()) && back.contains(&peanuts.as_str()),
        "{back:?}"
    );
    for c in &turn.came_back {
        assert!(c.receipt_id.is_some(), "{c:?}");
        assert_eq!(c.path, ["person:Mia"]);
    }
    assert_eq!(standing_raises(&v.owner).len(), 2);
    let reply = turn.reply.trim_start_matches("REPLY WITH:").trim();
    assert_eq!(reply.matches("CAME BACK, HEADS-UP").count(), 2, "{reply}");
    assert!(
        reply.contains("stuffed bunny") && reply.contains("peanuts"),
        "{reply}"
    );
    // The peanut allergy is a concern, so the reply was checked before it was shown.
    assert!(!asked(&seen, "rules_out").is_empty());
}

#[test]
fn off_the_record_still_finds_what_matters_and_saves_nothing() {
    let v = Vestige::start("matters-off-record");
    remember(
        &v.owner,
        "The user's little sister Mia can't fall asleep without her stuffed bunny.",
        &["person:Mia", "preference:sleep=stuffed bunny"],
    );
    let (ai, _) = fake_ollama();

    let turn = companion::turn_with(
        &v.owner,
        &ai,
        &[],
        "Mia is going to her first sleepover at Ava's house tonight!",
        "Monday, October 26, 2026",
        false,
        false,
    )
    .unwrap();

    assert!(turn.saved.is_none(), "off the record saves nothing");
    assert!(turn.came_back.is_empty(), "and raises nothing in the store");
    assert!(standing_raises(&v.owner).is_empty());
    let reply = turn.reply.trim_start_matches("REPLY WITH:").trim();
    assert!(
        reply.starts_with("- CAME BACK, HEADS-UP") && reply.contains("stuffed bunny"),
        "the bunny still reaches the reply: {reply}"
    );
}

#[test]
fn a_fact_the_message_never_says_is_never_stored() {
    let v = Vestige::start("matters-invented");
    let (ai, _) = fake_ollama();

    let turn = turn(&v.owner, &ai, "Taking Priya to that oyster bar on Friday.");

    let saved = turn.saved.expect("the plan was saved");
    assert_eq!(saved.tags, ["food:oysters", "person:Priya"]);
    let shellfish = v.owner.newest("allergy:shellfish", 5).ok();
    let held = shellfish
        .as_ref()
        .and_then(|v| v["memories"].as_array())
        .map_or(0, Vec::len);
    assert_eq!(held, 0, "no memory carries an allergy nobody stated");
}
