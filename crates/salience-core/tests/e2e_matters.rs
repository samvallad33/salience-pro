//! "What could matter here?": the memory step reads the newest memories by number and names the
//! ones a message clashes with or that may explain it. A plan that clashes with a fact about the same
//! person brings that fact back through Backfill, with a receipt; a link with no shared identity
//! reaches the reply as WORTH A THOUGHT, with no receipt. Runs against the bundled vestige.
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

/// The number the memory step would give a memory: its line in RECENT MEMORIES that contains `cue`.
fn number_of(prompt: &str, cue: &str) -> Option<usize> {
    let block = prompt.split("RECENT MEMORIES:").nth(1)?;
    let block = block.split("LATEST MESSAGE:").next()?;
    block.lines().find(|l| l.contains(cue)).and_then(|l| {
        l.split_once('.')
            .and_then(|(n, _)| n.trim().parse::<usize>().ok())
    })
}

/// What the stand-in model remembers and finds relevant for each message the tests send.
fn extraction(prompt: &str) -> Value {
    let message = prompt.split("LATEST MESSAGE:").nth(1).unwrap_or("").trim();
    if message.contains("roller coaster") {
        let related: Vec<usize> = number_of(prompt, "pregnant").into_iter().collect();
        json!({"remember": true,
               "memory": "The user booked front-row roller coaster seats for themselves and Leah on Saturday.",
               "kind": "event", "tags": ["person:Leah", "place:Six Flags"], "related": related})
    } else if message.contains("Mochi") {
        let related: Vec<usize> = number_of(prompt, "lilies").into_iter().collect();
        json!({"remember": true,
               "memory": "The user's cat Mochi is throwing up and won't eat.",
               "kind": "event", "tags": ["person:Mochi", "health:vomiting"], "related": related})
    } else {
        json!({"remember": false, "memory": "", "kind": "note", "tags": [], "related": []})
    }
}

/// A stand-in for Ollama: the memory step answers with `extraction`, the reply echoes the
/// memories it was given, so a test can see exactly what context the reply had.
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
            let content = if request.get("format").is_some() {
                extraction(&last).to_string()
            } else {
                let system = messages
                    .first()
                    .and_then(|m| m["content"].as_str())
                    .unwrap_or("");
                let memories = system
                    .split("MEMORIES:")
                    .nth(1)
                    .unwrap_or("")
                    .trim()
                    .to_string();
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

fn remember(owner: &Owner, content: &str, tags: &[&str]) -> String {
    let mut tags: Vec<String> = tags.iter().map(|t| t.to_string()).collect();
    tags.push("companion".into());
    owner.ingest(content, "fact", &tags).unwrap()["nodeId"]
        .as_str()
        .unwrap()
        .to_string()
}

#[test]
fn a_plan_that_clashes_with_a_known_fact_brings_it_back_with_a_receipt() {
    let v = Vestige::start("matters-coaster");
    let pregnant = remember(
        &v.owner,
        "The user's sister Leah is pregnant.",
        &["person:Leah", "health:pregnant"],
    );
    remember(&v.owner, "The user fixed the squeaky kitchen door.", &[]);
    remember(
        &v.owner,
        "The user needs an oil change before the weekend.",
        &[],
    );
    let (ai, seen) = fake_ollama();

    // A new chat: no history, so only memory can make the link.
    let turn = companion::turn_with(
        &v.owner,
        &ai,
        &[],
        "Just booked Leah and me front-row seats on the new roller coaster at Six Flags for Saturday!",
        "Monday, October 26, 2026",
        false,
        true,
    )
    .unwrap();

    // The memory step was shown the pregnancy among the numbered recent memories.
    let requests = seen.lock().unwrap().clone();
    let asked = requests
        .iter()
        .find(|r| r.get("format").is_some())
        .and_then(|r| r["messages"].as_array()?.last()?["content"].as_str())
        .unwrap()
        .to_string();
    assert!(
        number_of(&asked, "pregnant").is_some(),
        "the memory step never saw the pregnancy:\n{asked}"
    );
    // Backfill raised it through the shared person, with a receipt the person can undo.
    let back = turn
        .came_back
        .iter()
        .find(|c| c.memory_id == pregnant)
        .unwrap_or_else(|| panic!("the pregnancy did not come back: {:?}", turn.came_back));
    assert!(back.receipt_id.is_some(), "no receipt: {back:?}");
    assert!(back.new_score > back.old_score, "not raised: {back:?}");
    // And it leads the reply's memories.
    let first = turn.reply.trim_start_matches("REPLY WITH:").trim();
    assert!(
        first.starts_with("- CAME BACK") && first.contains("Leah is pregnant"),
        "{}",
        turn.reply
    );
}

#[test]
fn a_link_with_no_shared_name_reaches_the_reply_as_worth_a_thought_without_a_receipt() {
    let v = Vestige::start("matters-lilies");
    let lilies = remember(
        &v.owner,
        "The user planted lilies by the porch this weekend.",
        &["place:Porch"],
    );
    remember(&v.owner, "The user had three meetings in a row today.", &[]);
    let (ai, _) = fake_ollama();

    let turn = companion::turn_with(
        &v.owner,
        &ai,
        &[],
        "My cat Mochi is throwing up and won't eat.",
        "Monday, October 26, 2026",
        false,
        true,
    )
    .unwrap();

    // Nothing shares an exact identity with Mochi, so nothing is raised and no receipt is written.
    assert!(turn.came_back.is_empty(), "{:?}", turn.came_back);
    // The lilies still reach the reply first, marked for the model to weigh.
    assert!(turn.used.contains(&lilies), "{:?}", turn.used);
    let first = turn.reply.trim_start_matches("REPLY WITH:").trim();
    assert!(
        first.starts_with("- WORTH A THOUGHT") && first.contains("lilies"),
        "{}",
        turn.reply
    );
}
