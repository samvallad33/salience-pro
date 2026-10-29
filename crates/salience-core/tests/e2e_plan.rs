//! Free and Salience Pro, played the way a person meets them, against the bundled vestige on a new
//! store. Every turn goes through the same meter the app's commands use: Free talks until Backfill
//! has brought 5 moments back, the 6th waits for Pro (the upgrade signal), Pro unlocks with a key a
//! stand-in Polar grants and the waiting moment comes home, then a cancelled key returns the Mac to
//! Free with every memory still there. Nothing here touches a real store, key or payment.
use salience_core::companion::{self, Ai, Persona, Turn};
use salience_core::owner::{Owner, OwnerError};
use salience_core::plan::{self, Check, Meter, Polar, Tier};
use salience_core::{first_run, import::Draft};
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const TODAY: &str = "Sunday, October 25, 2026";
const DAY: &str = "2026-10-25";
const KEY: &str = "SALIENCE-TEST-0001-KEY";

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

/// A new, empty folder under the repository's test scratch.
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
        assert!(first_run::prepare_store(&dir, false).unwrap());
        let token = std::fs::read_to_string(dir.join("auth_token")).unwrap();
        let port = free_port();
        let child = Command::new(bundled("vestige"))
            .arg("dashboard")
            .arg("--data-dir")
            .arg(&dir)
            .args(["--no-open", "--port", &port.to_string()])
            .env_remove("VESTIGE_AUTH_TOKEN")
            .env_remove("VESTIGE_DATA_DIR")
            .env_remove("VESTIGE_BACKFILL_AUTOFIRE")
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

    fn companion_total(&self) -> u64 {
        self.owner.tag_ids(companion::COMPANION_TAG, 1).unwrap().0
    }

    fn receipts(&self) -> Vec<Value> {
        self.owner.receipts().unwrap()["receipts"]
            .as_array()
            .cloned()
            .unwrap_or_default()
    }
}

impl Drop for Vestige {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// Reads one HTTP request: its first line and its JSON body.
fn read_request(stream: &std::net::TcpStream) -> (String, Value) {
    let mut reader = BufReader::new(stream.try_clone().unwrap());
    let mut first = String::new();
    reader.read_line(&mut first).unwrap_or(0);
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
    (first, serde_json::from_slice(&body).unwrap_or(Value::Null))
}

fn respond(mut stream: &std::net::TcpStream, status: &str, body: &Value) {
    let body = body.to_string();
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
}

/// A stand-in for Ollama. The person's message says what to remember: "Text. | tag, tag" is a
/// memory with those tags, anything without a bar is small talk. The reply names its memories.
fn fake_ai() -> (Ai, Arc<AtomicUsize>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let calls = Arc::new(AtomicUsize::new(0));
    let count = calls.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(stream) = stream else { continue };
            let (_, request) = read_request(&stream);
            count.fetch_add(1, Ordering::SeqCst);
            let messages = request["messages"].as_array().cloned().unwrap_or_default();
            let last = messages
                .last()
                .and_then(|m| m["content"].as_str())
                .unwrap_or("")
                .to_string();
            let content = if request["format"]["properties"]["picks"].is_object() {
                // The stand-in judge: a message carrying a fact about someone picks the first
                // memory about them; anything else picks nothing.
                let said = last.rsplit("LATEST MESSAGE:\n").next().unwrap_or("");
                let fact = said.split_once('|').is_some_and(|(_, tags)| {
                    tags.split(',').any(|t| !t.trim().starts_with("person:"))
                });
                let about = last
                    .split("CANDIDATES:")
                    .nth(1)
                    .unwrap_or("")
                    .lines()
                    .find(|l| l.contains("named here"))
                    .and_then(|l| l.split_once('.'))
                    .and_then(|(n, _)| n.trim().parse::<usize>().ok());
                match about.filter(|_| fact) {
                    Some(n) => json!({"picks": [{"n": n, "why": "A new fact about them makes this matter."}]}),
                    None => json!({"picks": []}),
                }
                .to_string()
            } else if request["format"]["properties"]["rules_out"].is_object() {
                // The reply on a turn that raised a safety concern, checked before it is shown.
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
                    .trim();
                json!({"rules_out": [], "warning": format!("REPLY WITH: {memories}"), "help": ""})
                    .to_string()
            } else if request.get("format").is_some() {
                let said = last
                    .split("LATEST MESSAGE:\n")
                    .nth(1)
                    .unwrap_or(&last)
                    .trim();
                match said.split_once('|') {
                    Some((memory, tags)) => {
                        let tags: Vec<&str> = tags
                            .split(',')
                            .map(str::trim)
                            .filter(|t| !t.is_empty())
                            .collect();
                        // Each fact is quoted from the message, so Stara keeps it.
                        let evidence: Vec<Value> = tags
                            .iter()
                            .filter(|t| !t.starts_with("person:"))
                            .map(|t| json!({"tag": t, "quote": memory.trim()}))
                            .collect();
                        json!({
                            "remember": true,
                            "memory": memory.trim(),
                            "kind": "fact",
                            "tags": tags,
                            "evidence": evidence,
                        })
                    }
                    None => json!({"remember": false, "memory": "", "kind": "note", "tags": []}),
                }
                .to_string()
            } else {
                let system = messages
                    .first()
                    .and_then(|m| m["content"].as_str())
                    .unwrap_or("");
                format!(
                    "REPLY WITH: {}",
                    system.split("MEMORIES:").nth(1).unwrap_or("").trim()
                )
            };
            let reply = json!({"message": {"role": "assistant", "content": content}, "done": true});
            respond(&stream, "200 OK", &reply);
        }
    });
    (
        Ai::ollama(format!("http://127.0.0.1:{port}"), "stand-in"),
        calls,
    )
}

/// Every request the stand-in Polar saw: its first line and its JSON body.
type Seen = Arc<Mutex<Vec<(String, Value)>>>;

/// A stand-in for Polar's public license check: grants the test key for the Pro benefit while
/// `granted` is true, and answers 404 (cancelled, refunded or unknown) otherwise.
fn fake_polar(granted: Arc<AtomicBool>) -> (String, Seen) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let seen = Arc::new(Mutex::new(Vec::new()));
    let log = seen.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(stream) = stream else { continue };
            let (first, body) = read_request(&stream);
            log.lock().unwrap().push((first.clone(), body.clone()));
            let path_ok = first.starts_with("POST /v1/customer-portal/license-keys/validate ");
            if path_ok && granted.load(Ordering::SeqCst) && body["key"] == KEY {
                respond(
                    &stream,
                    "200 OK",
                    &json!({"id": "lk_test", "status": "granted", "benefit_id": "pro-benefit",
                            "display_key": "****-0001", "customer": {"email": "buyer@example.com"},
                            "expires_at": null}),
                );
            } else {
                respond(
                    &stream,
                    "404 Not Found",
                    &json!({"detail": "License key not found"}),
                );
            }
        }
    });
    (format!("http://127.0.0.1:{port}"), seen)
}

/// One Talk turn, exactly as the app's `companion_turn` runs it: gate, turn, count.
fn talk(meter: &Meter, v: &Vestige, ai: &Ai, message: &str) -> Result<Turn, OwnerError> {
    let (tier, save) = meter.begin_turn(&v.owner, true)?;
    let turn = companion::turn_gated(
        &v.owner,
        ai,
        &[],
        message,
        TODAY,
        false,
        save,
        &Persona::default(),
    );
    meter.end_turn(tier, &turn);
    turn
}

fn status(meter: &Meter, v: &Vestige) -> plan::Status {
    meter.status(&v.owner, true).unwrap()
}

/// Five friends, each with an earlier moment and then a new personal fact that makes it matter.
const FRIENDS: [(&str, &str, &str); 5] = [
    (
        "Maya",
        "We had dinner with Maya at Gjelina and she felt off afterwards.",
        "allergy:peanuts",
    ),
    (
        "Leo",
        "Leo and I went for a long run along the beach.",
        "condition:asthma",
    ),
    (
        "Noah",
        "Noah cooked us a big pasta dinner at his place.",
        "diet:gluten-free",
    ),
    (
        "Ivy",
        "Ivy and I had iced coffee at the corner cafe.",
        "preference:drink=tea",
    ),
    (
        "Zoe",
        "Zoe brought shrimp tacos to the beach picnic.",
        "allergy:shellfish",
    ),
];

#[test]
fn free_talks_until_five_moments_then_the_sixth_waits_for_pro_and_comes_home_on_unlock() {
    let v = Vestige::start("free-to-pro");
    let (ai, ai_calls) = fake_ai();
    let meter = Meter::new(scratch("free-to-pro-app"));
    let granted = Arc::new(AtomicBool::new(true));
    let (api, polar_seen) = fake_polar(granted.clone());
    let polar = Polar {
        api,
        organization_id: "org-test".into(),
        benefit_id: Some("pro-benefit".into()),
    };

    // First open: Free, nothing used, no card, nothing asked for.
    let s = status(&meter, &v);
    assert_eq!(s.tier, Tier::Free);
    assert_eq!(
        (s.messages_used, s.memories, s.moments, s.held),
        (0, 0, 0, 0)
    );

    // Small talk is a message, never a memory.
    let hello = talk(&meter, &v, &ai, "hey, how's it going?").unwrap();
    assert!(hello.saved.is_none() && hello.held.is_none() && hello.came_back.is_empty());

    // Five friends: an earlier moment, then a new fact that brings it back. Each is one moment.
    for (k, (name, earlier, attribute)) in FRIENDS.iter().enumerate() {
        let first = talk(&meter, &v, &ai, &format!("{earlier} | person:{name}")).unwrap();
        let earlier_id = first
            .saved
            .as_ref()
            .expect("an earlier moment is remembered")
            .id
            .clone();
        assert!(
            first.came_back.is_empty(),
            "a plain moment brings nothing back"
        );
        let fact = talk(
            &meter,
            &v,
            &ai,
            &format!("{name} has something new to know. | person:{name}, {attribute}"),
        )
        .unwrap();
        assert!(fact.saved.is_some(), "moment {} is saved on Free", k + 1);
        assert!(
            fact.came_back.iter().any(|c| c.memory_id == earlier_id),
            "Backfill brought {name}'s earlier moment back"
        );
        assert_eq!(status(&meter, &v).moments, k as u64 + 1);
    }
    let s = status(&meter, &v);
    assert_eq!(
        (s.messages_used, s.memories, s.moments, s.held),
        (11, 10, 5, 0)
    );

    // Moments are used up. A plain memory still saves.
    let coffee = talk(
        &meter,
        &v,
        &ai,
        "Coffee with Omar at Blue Bottle this morning. | person:Omar",
    )
    .unwrap();
    let coffee_id = coffee
        .saved
        .as_ref()
        .expect("plain saves continue after the moments")
        .id
        .clone();

    // The sixth would bring Omar's coffee back: it waits for Pro, whole. The upgrade signal.
    let before = (v.companion_total(), v.receipts().len());
    let sixth = talk(
        &meter,
        &v,
        &ai,
        "Omar just found out he's lactose intolerant. | person:Omar, diet:lactose-free",
    )
    .unwrap();
    let held = sixth.held.as_ref().expect("the sixth moment waits for Pro");
    assert!(held.memory.contains("lactose"));
    assert!(sixth.saved.is_none() && sixth.came_back.is_empty());
    assert_eq!(
        (v.companion_total(), v.receipts().len()),
        before,
        "nothing reached the owner"
    );
    assert!(!sixth.reply.is_empty(), "Stara still answers");
    let s = status(&meter, &v);
    assert_eq!((s.tier, s.moments, s.held), (Tier::Free, 5, 1));
    assert_eq!(s.messages_used, 13);

    // Upgrade: Polar grants the key; only public ids and the key are sent.
    let Check::Granted(license) = polar.check(KEY, plan::now_ms()).unwrap() else {
        panic!("the stand-in Polar grants the test key")
    };
    let (line, body) = polar_seen.lock().unwrap().last().cloned().unwrap();
    assert!(line.starts_with("POST /v1/customer-portal/license-keys/validate "));
    assert_eq!(
        body,
        json!({"key": KEY, "organization_id": "org-test", "benefit_id": "pro-benefit"})
    );
    let released = meter.unlock(&v.owner, &license, DAY).unwrap();
    assert_eq!((released.saved.len(), released.still_held), (1, 0));
    // The waiting moment came home, and Backfill brought Omar's coffee back the moment it did.
    let raised: Vec<Value> = v
        .receipts()
        .into_iter()
        .filter(|r| r["trigger_id"] == released.saved[0].as_str())
        .collect();
    assert!(
        raised.iter().any(|r| r["memory_id"] == coffee_id.as_str()),
        "{raised:?}"
    );
    let s = status(&meter, &v);
    assert_eq!(
        (s.tier, s.held, s.display_key.as_deref()),
        (Tier::Pro, 0, Some("****-0001"))
    );

    // Pro talks without counting, and a new personal fact goes straight through.
    let used = plan::Usage::load(&meter.dir, 0).messages;
    let pro = talk(
        &meter,
        &v,
        &ai,
        "Maya also can't have sesame. | person:Maya, allergy:sesame",
    )
    .unwrap();
    assert!(pro.saved.is_some() && pro.held.is_none());
    assert_eq!(plan::Usage::load(&meter.dir, 0).messages, used);

    // No answer from Polar keeps Pro for the offline week.
    let offline = Polar {
        api: format!("http://127.0.0.1:{}", free_port()),
        ..polar.clone()
    };
    assert_eq!(
        meter.refresh(&offline, Some(KEY)).unwrap_err().code,
        "pro_offline"
    );
    assert_eq!(meter.tier(), Tier::Pro);

    // Cancelled: Polar says no, the Mac is Free again, and every memory is still there.
    let total = v.companion_total();
    granted.store(false, Ordering::SeqCst);
    assert_eq!(meter.refresh(&polar, Some(KEY)).unwrap(), Tier::Free);
    assert_eq!(v.companion_total(), total);
    let s = status(&meter, &v);
    assert_eq!(
        (s.tier, s.memories, s.messages_used),
        (Tier::Free, total, used)
    );
    assert!(ai_calls.load(Ordering::SeqCst) > 0);
}

#[test]
fn the_fifty_first_message_is_refused_before_the_ai_is_asked() {
    let v = Vestige::start("fifty-messages");
    let (ai, ai_calls) = fake_ai();
    let meter = Meter::new(scratch("fifty-messages-app"));
    for k in 0..50 {
        talk(&meter, &v, &ai, &format!("just chatting, message {k}")).unwrap();
    }
    assert_eq!(status(&meter, &v).messages_used, 50);
    let calls = ai_calls.load(Ordering::SeqCst);
    let refused = talk(&meter, &v, &ai, "one more?").unwrap_err();
    assert_eq!(refused.code, "free_limit_messages");
    assert_eq!(
        ai_calls.load(Ordering::SeqCst),
        calls,
        "the AI was never asked"
    );
    assert_eq!(status(&meter, &v).messages_used, 50);
}

#[test]
fn the_twenty_sixth_memory_waits_and_imports_fill_only_the_free_slots() {
    let v = Vestige::start("twenty-five");
    let (ai, _) = fake_ai();
    let meter = Meter::new(scratch("twenty-five-app"));
    for k in 0..24 {
        talk(
            &meter,
            &v,
            &ai,
            &format!("Day {k} at the studio. | place:Studio {k}"),
        )
        .unwrap();
    }
    let last = talk(&meter, &v, &ai, "Pottery class with Ana. | person:Ana").unwrap();
    let pottery = last
        .saved
        .as_ref()
        .expect("the 25th memory is saved")
        .id
        .clone();
    assert_eq!(v.companion_total(), 25);
    // Past 25, a plain memory waits for Pro, whole: nothing said is lost.
    let full = talk(
        &meter,
        &v,
        &ai,
        "Ana's studio is on 4th street. | person:Ana",
    )
    .unwrap();
    let kept = full
        .held
        .as_ref()
        .expect("a plain memory past 25 waits for Pro");
    assert!(full.saved.is_none() && full.save_skipped.is_none());
    assert_eq!(kept.limit, "memories");
    assert!(kept.memory.contains("4th street"));
    assert_eq!(
        v.companion_total(),
        25,
        "nothing plain past 25 reaches the owner"
    );
    assert_eq!(status(&meter, &v).held, 1);
    // But no moment has come yet, so one that would bring something back still goes through.
    let comeback = talk(
        &meter,
        &v,
        &ai,
        "Ana loves jasmine tea. | person:Ana, preference:drink=jasmine tea",
    )
    .unwrap();
    assert!(
        comeback.saved.is_some(),
        "the memory limit never blocks the first moments"
    );
    assert!(comeback.came_back.iter().any(|c| c.memory_id == pottery));
    assert_eq!(v.companion_total(), 26);

    // An import on a full Free store keeps every reviewed memory here for Pro.
    let drafts: Vec<Draft> = (0..3)
        .map(|k| Draft {
            key: format!("chatgpt:{k}"),
            memory: format!("The user grew up near lake {k}."),
            kind: "fact".into(),
            tags: vec![format!("place:Lake {k}")],
            date: Some(format!("201{k}-06-01")),
            source: "ChatGPT".into(),
        })
        .collect();
    let split = meter.split_import(&v.owner, drafts).unwrap();
    assert_eq!((split.now.len(), split.held.len()), (0, 3));
    assert_eq!(status(&meter, &v).held_imports, 3);
}

#[test]
fn someone_still_waiting_for_their_first_moment_talks_past_fifty() {
    let v = Vestige::start("first-moment");
    let (ai, _) = fake_ai();
    let meter = Meter::new(scratch("first-moment-app"));
    talk(
        &meter,
        &v,
        &ai,
        "Lunch with Rosa at the market. | person:Rosa",
    )
    .unwrap();
    for k in 0..49 {
        talk(&meter, &v, &ai, &format!("just chatting, message {k}")).unwrap();
    }
    let s = status(&meter, &v);
    assert_eq!((s.messages_used, s.messages_limit, s.moments), (50, 100, 0));
    // No moment yet: the 51st goes through, and the next fact brings Rosa's lunch back.
    let moment = talk(
        &meter,
        &v,
        &ai,
        "Rosa is vegetarian now. | person:Rosa, diet:vegetarian",
    )
    .unwrap();
    assert_eq!(moment.came_back.len(), 1);
    // The first moment has come, so Free's 50 apply again and the next message waits for Pro.
    let s = status(&meter, &v);
    assert_eq!((s.messages_used, s.messages_limit, s.moments), (51, 50, 1));
    assert_eq!(
        talk(&meter, &v, &ai, "and another thing").unwrap_err().code,
        "free_limit_messages"
    );
}

#[test]
fn a_deleted_usage_file_counts_on_from_what_the_store_proves() {
    let v = Vestige::start("usage-floor");
    let (ai, _) = fake_ai();
    let meter = Meter::new(scratch("usage-floor-app"));
    for k in 0..3 {
        talk(&meter, &v, &ai, &format!("Note {k} about Bo. | person:Bo")).unwrap();
    }
    assert_eq!(status(&meter, &v).messages_used, 3);
    // A fresh app folder, as after a reinstall or a deleted file: the store still proves 3 saves.
    let fresh = Meter::new(scratch("usage-floor-app-2"));
    assert_eq!(status(&fresh, &v).messages_used, 3);
    talk(&fresh, &v, &ai, "just chatting").unwrap();
    assert_eq!(
        status(&fresh, &v).messages_used,
        4,
        "the first reply adds to the floor"
    );
}
