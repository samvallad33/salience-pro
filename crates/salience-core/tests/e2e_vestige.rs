//! End to end against a real Vestige: the `vestige` and `vestige-mcp` the app bundles
//! (app/src-tauri/binaries, filled by scripts/sidecars.sh), a brand-new store prepared exactly as
//! the app's first run prepares one, and a stand-in AI that answers like Ollama. Every save goes
//! through the real gate, and Backfill fires for real.
use salience_core::companion::{self, Ai, Line};
use salience_core::{connect, first_run, owner::Owner};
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
    dir: PathBuf,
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
        Vestige { child, owner, dir }
    }

    fn stop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Drop for Vestige {
    fn drop(&mut self) {
        self.stop();
    }
}

/// What the stand-in AI decides to remember for each message the tests send. It reads only the
/// message itself, never the KNOWN TAGS line above it (which names earlier places and people).
/// The stand-in judge: a peanut allergy makes the pad thai dinner matter; nothing else is picked.
fn judged(prompt: &str) -> Value {
    let latest = prompt.rsplit("LATEST MESSAGE:").next().unwrap_or(prompt);
    let candidates = prompt
        .split("CANDIDATES:")
        .nth(1)
        .and_then(|c| c.split("THIS MESSAGE IS ABOUT:").next())
        .unwrap_or("");
    let number = |cue: &str| {
        candidates
            .lines()
            .find(|l| l.contains(cue))
            .and_then(|l| l.split_once('.'))
            .and_then(|(n, _)| n.trim().parse::<usize>().ok())
    };
    match number("pad thai").filter(|_| latest.contains("allergic to peanuts")) {
        Some(n) => {
            json!({"picks": [{"n": n, "why": "Pad thai often has peanuts, and Maya is allergic."}]})
        }
        None => json!({"picks": []}),
    }
}

fn extraction(prompt: &str) -> Value {
    let latest = prompt.rsplit("LATEST MESSAGE:").next().unwrap_or(prompt);
    let said = |s: &str| latest.contains(s);
    if said("Bangkok Garden") {
        json!({"remember": true, "memory": "The user had dinner with Maya at Bangkok Garden, and she loved the pad thai.", "kind": "event", "tags": ["person:Maya", "place:Bangkok Garden"]})
    } else if said("allergic to peanuts") {
        json!({"remember": true, "memory": "Maya is allergic to peanuts.", "kind": "fact", "tags": ["person:Maya", "allergy:peanut"], "evidence": [{"tag": "allergy:peanut", "quote": "allergic to peanuts"}]})
    } else if said("Planning a dinner") {
        json!({"remember": true, "memory": "The user is planning a dinner for Maya this weekend.", "kind": "event", "tags": ["person:Maya"]})
    } else {
        json!({"remember": false, "memory": "", "kind": "note", "tags": []})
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
            let content = if request["format"]["properties"]["picks"].is_object() {
                judged(&last).to_string()
            } else if request.get("format").is_some() {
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

const TODAY: &str = "Sunday, October 25, 2026";

fn talk(
    v: &Vestige,
    ai: &Ai,
    history: &mut Vec<Line>,
    said: &str,
    remember: bool,
) -> companion::Turn {
    let turn = companion::turn_with(&v.owner, ai, history, said, TODAY, false, remember).unwrap();
    history.push(Line {
        role: "user".into(),
        text: said.into(),
    });
    history.push(Line {
        role: "assistant".into(),
        text: turn.reply.clone(),
    });
    turn
}

fn total(v: &Vestige) -> u64 {
    v.owner.health().unwrap()["totalMemories"].as_u64().unwrap()
}

#[test]
fn a_first_run_store_takes_writes_and_its_signed_log_verifies() {
    let mut v = Vestige::start("first-run");
    let saved = v
        .owner
        .ingest("The user's name is Sam.", "fact", &["person:Sam".into()])
        .unwrap();
    assert!(saved["nodeId"].as_str().unwrap().starts_with("mem-"));
    assert_eq!(total(&v), 1);
    v.stop();
    let verify = Command::new(bundled("vestige"))
        .arg("strata-verify")
        .arg(&v.dir)
        .output()
        .unwrap();
    assert!(
        verify.status.success(),
        "strata-verify: {}{}",
        String::from_utf8_lossy(&verify.stdout),
        String::from_utf8_lossy(&verify.stderr)
    );
}

#[test]
fn a_store_without_its_token_refuses_writes() {
    let v = Vestige::start("no-token");
    let stranger = Owner::new(v.owner.port, None);
    assert!(
        stranger
            .ingest("Someone else's note.", "note", &[])
            .is_err()
    );
    assert_eq!(total(&v), 0, "nothing was written");
}

#[test]
fn talk_saves_exact_tags_and_backfill_brings_the_older_memory_back() {
    let v = Vestige::start("talk-rsb");
    let (ai, seen) = fake_ollama();
    let mut history = Vec::new();
    let dinner = talk(
        &v,
        &ai,
        &mut history,
        "Dinner with Maya at Bangkok Garden last Friday, she loved the pad thai.",
        true,
    );
    let dinner_id = dinner.saved.as_ref().unwrap().id.clone();
    assert_eq!(
        dinner.saved.as_ref().unwrap().tags,
        ["person:Maya", "place:Bangkok Garden"]
    );
    assert!(
        dinner.came_back.is_empty(),
        "nothing older to bring back yet"
    );

    let allergy = talk(
        &v,
        &ai,
        &mut history,
        "Maya told me she is allergic to peanuts.",
        true,
    );
    assert_eq!(
        allergy.saved.as_ref().unwrap().tags,
        ["allergy:peanut", "person:Maya"]
    );
    let back = allergy
        .came_back
        .iter()
        .find(|c| c.memory_id == dinner_id)
        .expect("the dinner came back");
    assert_eq!(back.shared_entity, "person:Maya");
    assert!(
        back.receipt_id
            .as_deref()
            .is_some_and(|r| r.starts_with("eff-"))
    );
    assert!(
        back.new_score.unwrap() > back.old_score.unwrap(),
        "raised, not lowered"
    );
    assert!(back.content.contains("Bangkok Garden"));
    assert_eq!(
        back.why,
        "Pad thai often has peanuts, and Maya is allergic."
    );
    // The reply was written with the raised memory first, marked as having come back, with why.
    assert!(
        allergy
            .reply
            .contains("CAME BACK, HEADS-UP (why: Pad thai often has peanuts"),
        "{}",
        allergy.reply
    );
    assert_eq!(allergy.used.first(), Some(&dinner_id));
    // The receipt is in the store's own Backfill ledger. Its trigger is the link Stara wrote for
    // the pick, which holds why; Backfill's own same-name raise on the save was undone.
    let rows = v.owner.receipts().unwrap()["receipts"]
        .as_array()
        .cloned()
        .unwrap();
    let receipt = back.receipt_id.as_deref().unwrap();
    let row = rows.iter().find(|r| r["receipt_id"] == receipt).unwrap();
    assert_eq!(row["memory_id"], dinner_id.as_str());
    let link = v.owner.memory(row["trigger_id"].as_str().unwrap()).unwrap();
    assert!(
        link["tags"]
            .as_array()
            .unwrap()
            .contains(&json!(companion::LINK_TAG))
    );
    assert!(
        link["content"]
            .as_str()
            .unwrap()
            .contains("Pad thai often has peanuts")
    );
    let save = allergy.saved.as_ref().unwrap().id.as_str();
    let undone: Vec<&str> = rows.iter().filter_map(|r| r["undo_of"].as_str()).collect();
    assert!(
        rows.iter()
            .filter(|r| r["trigger_id"] == save && r["undo_of"].is_null())
            .all(|r| undone.contains(&r["receipt_id"].as_str().unwrap())),
        "only the pick stays raised"
    );
    // The first turn had nothing to judge: remember, reply. The second: remember, judge, reply.
    assert_eq!(seen.lock().unwrap().len(), 5);
}

#[test]
fn off_the_record_saves_nothing_and_still_replies_from_memory() {
    let v = Vestige::start("off-record");
    let (ai, seen) = fake_ollama();
    let mut history = Vec::new();
    talk(
        &v,
        &ai,
        &mut history,
        "Dinner with Maya at Bangkok Garden last Friday, she loved the pad thai.",
        true,
    );
    let before = total(&v);
    let quiet = talk(
        &v,
        &ai,
        &mut history,
        "Maya told me she is allergic to peanuts.",
        false,
    );
    assert!(quiet.saved.is_none());
    assert!(quiet.came_back.is_empty());
    assert_eq!(total(&v), before, "the store is unchanged");
    assert!(
        quiet.reply.contains("Bangkok Garden"),
        "the reply still draws on memory"
    );
    // Off the record the memory step still reads the message, so what matters is found and
    // reaches the reply, while nothing is written: remember, judge, reply.
    assert!(
        quiet.reply.contains("CAME BACK, HEADS-UP"),
        "what matters still comes back off the record: {}",
        quiet.reply
    );
    let calls = seen.lock().unwrap();
    assert!(calls.last().unwrap().get("format").is_none());
    assert_eq!(calls.len(), 5);
}

#[test]
fn the_next_reply_starts_from_what_was_learned() {
    let v = Vestige::start("next-reply");
    let (ai, _) = fake_ollama();
    let mut history = Vec::new();
    talk(
        &v,
        &ai,
        &mut history,
        "Dinner with Maya at Bangkok Garden last Friday, she loved the pad thai.",
        true,
    );
    talk(
        &v,
        &ai,
        &mut history,
        "Maya told me she is allergic to peanuts.",
        true,
    );
    let plan = talk(
        &v,
        &ai,
        &mut history,
        "Planning a dinner for Maya this weekend, any ideas?",
        true,
    );
    assert!(plan.reply.contains("allergic to peanuts"), "{}", plan.reply);
}

#[test]
fn the_seal_recomputes_the_whole_chain() {
    let v = Vestige::start("seal");
    let saved = v.owner.ingest("A memory to seal.", "note", &[]).unwrap();
    let id = saved["nodeId"].as_str().unwrap();
    let seal = v.owner.seal(id).unwrap();
    let check = &seal["attestation"]["verification"];
    assert_eq!(check["chainValid"], true);
    assert_eq!(check["gateAllowed"], true);
    assert_eq!(check["locallyVerified"], true);
    assert!(check["framesVerified"].as_u64().unwrap() >= 1);
    assert!(
        v.owner.seal("../health").is_err(),
        "only an exact memory id is sent"
    );
}

/// One JSON-RPC exchange with an MCP server over stdio.
fn rpc(
    stdin: &mut impl Write,
    out: &mut impl BufRead,
    id: u64,
    method: &str,
    params: Value,
) -> Value {
    writeln!(
        stdin,
        "{}",
        json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params})
    )
    .unwrap();
    stdin.flush().unwrap();
    loop {
        let mut line = String::new();
        assert!(
            out.read_line(&mut line).unwrap() > 0,
            "the MCP server closed during {method}"
        );
        let Ok(message) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if message["id"] == id {
            return message;
        }
    }
}

#[test]
fn an_ai_connected_by_the_app_writes_into_the_same_store_and_backfill_fires() {
    let v = Vestige::start("connect");
    let (ai, _) = fake_ollama();
    let mut history = Vec::new();
    let dinner = talk(
        &v,
        &ai,
        &mut history,
        "Dinner with Maya at Bangkok Garden last Friday, she loved the pad thai.",
        true,
    );
    let dinner_id = dinner.saved.unwrap().id;

    // Connect Claude Desktop in a stand-in home folder, as the app's Connect button does.
    let home = scratch("connect-home");
    std::fs::create_dir_all(home.join("Library/Application Support/Claude")).unwrap();
    // In the shipped app the sidecar is named exactly vestige-mcp (Tauri drops the target triple).
    let bin = scratch("connect-bin");
    std::fs::create_dir_all(&bin).unwrap();
    let server = bin.join("vestige-mcp");
    #[cfg(unix)]
    std::os::unix::fs::symlink(bundled("vestige-mcp"), &server).unwrap();
    #[cfg(windows)]
    std::fs::copy(bundled("vestige-mcp"), &server).unwrap();
    let agent = connect::agents_for(&home, &server, Some(&v.dir))
        .into_iter()
        .find(|a| a.id == "claude_desktop")
        .unwrap();
    assert!(agent.installed && !agent.connected);
    connect::connect(&agent).unwrap();
    let config: Value =
        serde_json::from_str(&std::fs::read_to_string(&agent.config).unwrap()).unwrap();
    let entry = &config["mcpServers"]["vestige"];
    let again = connect::agents_for(&home, &server, Some(&v.dir));
    assert!(
        again
            .iter()
            .find(|a| a.id == "claude_desktop")
            .unwrap()
            .connected
    );

    // Start the server exactly as Claude Desktop would from that entry, and save through it.
    let args: Vec<String> = entry["args"]
        .as_array()
        .unwrap()
        .iter()
        .map(|a| a.as_str().unwrap().to_string())
        .collect();
    let mut mcp = Command::new(entry["command"].as_str().unwrap())
        .args(&args)
        .env_remove("VESTIGE_DATA_DIR")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    let mut stdin = mcp.stdin.take().unwrap();
    let mut out = BufReader::new(mcp.stdout.take().unwrap());
    let init = rpc(
        &mut stdin,
        &mut out,
        1,
        "initialize",
        json!({"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "companion-e2e", "version": "1"}}),
    );
    assert!(init.get("result").is_some(), "{init}");
    writeln!(
        stdin,
        "{}",
        json!({"jsonrpc": "2.0", "method": "notifications/initialized"})
    )
    .unwrap();
    let tools = rpc(&mut stdin, &mut out, 2, "tools/list", json!({}));
    assert!(
        tools["result"]["tools"]
            .as_array()
            .unwrap()
            .iter()
            .any(|t| t["name"] == "smart_ingest")
    );
    let call = rpc(
        &mut stdin,
        &mut out,
        3,
        "tools/call",
        json!({"name": "smart_ingest", "arguments": {
        "content": "Maya is allergic to peanuts, she told Claude today.",
        "node_type": "fact", "tags": ["companion-e2e"],
        "entities": ["person:Maya"], "attributes": ["allergy:peanut"], "source": "Claude Desktop"}}),
    );
    assert!(call["result"]["isError"] != true, "{call}");
    let _ = mcp.kill();
    let _ = mcp.wait();

    // The other AI's save is in the app's store, and it brought the Talk memory back.
    let receipts = v.owner.receipts().unwrap();
    let raised = receipts["receipts"]
        .as_array()
        .unwrap()
        .iter()
        .any(|r| r["memory_id"] == dinner_id.as_str());
    assert!(
        raised,
        "Backfill raised the dinner from the other AI's save: {receipts}"
    );
    let recent = v.owner.recent(5).unwrap();
    assert!(recent["memories"].as_array().unwrap().iter().any(|m| {
        m["content"]
            .as_str()
            .unwrap_or("")
            .contains("told Claude today")
    }));
}
