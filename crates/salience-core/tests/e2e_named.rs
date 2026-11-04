//! Talk answers about someone by name from what is already remembered about them, in a new chat,
//! even when the question itself gives the memory step nothing to tag. Runs against the bundled vestige.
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

/// The stand-in AI finds nothing to remember in a question: the case that hid Tessa from Talk.
fn extraction(_prompt: &str) -> Value {
    json!({"remember": false, "memory": "", "kind": "note", "tags": []})
}

const TESSA: [&str; 5] = [
    "The user spent the afternoon with their friend Tessa visiting an old planetarium.",
    "Tessa used to have a tradition with her father of looking for shooting stars.",
    "Last week, the user and Tessa went shopping downtown and ate pizza together.",
    "Tessa prefers small, personal celebrations with handwritten notes.",
    "Tessa keeps a blue star map above her desk.",
];

#[test]
fn a_tag_listing_comes_back_newest_first_even_past_its_first_page() {
    let v = Vestige::start("newest-first");
    let mut ids = Vec::new();
    for k in 0..12 {
        let saved = v
            .owner
            .ingest(
                &format!("Note {k} about Ivy."),
                "event",
                &["person:Ivy".into()],
            )
            .unwrap();
        ids.push(saved["nodeId"].as_str().unwrap().to_string());
    }
    let newest = v.owner.newest("person:Ivy", 5).unwrap();
    let got: Vec<&str> = newest["memories"]
        .as_array()
        .unwrap()
        .iter()
        .map(|m| m["id"].as_str().unwrap())
        .collect();
    let want: Vec<&str> = ids.iter().rev().take(5).map(String::as_str).collect();
    assert_eq!(got, want);
}

/// The reply prompt the stand-in AI received last.
fn last_reply_prompt(seen: &Arc<Mutex<Vec<Value>>>) -> String {
    seen.lock()
        .unwrap()
        .iter()
        .rev()
        .find(|r| r.get("format").is_none())
        .and_then(|r| r["messages"][0]["content"].as_str().map(str::to_string))
        .expect("a reply request")
}

#[test]
fn a_question_finds_a_tag_only_one_memory_carries_in_a_store_full_of_busier_tags() {
    let v = Vestige::start("whole-store");
    // 210 busier topics, two memories each, so the store's most-used-tags list never reaches a tag
    // that one memory carries: the list Stara used to rely on.
    for k in 0..42 {
        let tags: Vec<String> = (0..10)
            .map(|j| format!("topic-{:03}", (k * 5 + j) % 210))
            .collect();
        v.owner
            .ingest(&format!("Work note {k}."), "note", &tags)
            .unwrap();
    }
    // Saved by another agent, with plain tags and no person tag: the shape of Sam's Kaivon memory.
    let kaivon = v
        .owner
        .ingest(
            "Kaivon is the user's favorite music artist; the user has a Kaivon tattoo.",
            "fact",
            &["kaivon".into(), "favorite-artist".into()],
        )
        .unwrap()["nodeId"]
        .as_str()
        .unwrap()
        .to_string();
    let mira = v
        .owner
        .ingest(
            "Mira is the user's climbing partner and lives in Lisbon.",
            "fact",
            &["person:Mira".into(), "companion".into()],
        )
        .unwrap()["nodeId"]
        .as_str()
        .unwrap()
        .to_string();
    let listed = v.owner.tag_counts().unwrap();
    assert!(
        listed.get("favorite-artist").is_none() && listed.get("person:Mira").is_none(),
        "the test needs both tags off the most-used list"
    );
    let (ai, seen) = fake_ollama();

    let turn = companion::turn_with(
        &v.owner,
        &ai,
        &[],
        "well who is my favorite artist",
        "Tuesday, October 27, 2026",
        false,
        true,
    )
    .unwrap();
    assert!(turn.used.contains(&kaivon), "{:?}", turn.used);
    assert!(last_reply_prompt(&seen).contains("Kaivon is the user's favorite music artist"));

    // Any form of the same words finds the same memory: plural, capitals, a possessive, a typo.
    for asked in [
        "who is my favorite artists",
        "WHO ARE MY FAVORITE ARTISTS?",
        "tell me about my favorite artist's music",
        "what do you know about Kaivon's tattoo",
        "who is my favorite artst",
        "what do you know about kaivn",
    ] {
        let turn = companion::turn_with(
            &v.owner,
            &ai,
            &[],
            asked,
            "Tuesday, October 27, 2026",
            false,
            true,
        )
        .unwrap();
        assert!(turn.used.contains(&kaivon), "{asked}: {:?}", turn.used);
    }

    // A word the store already uses is taken as written, never bent into a nearby tag.
    let winner = v
        .owner
        .ingest(
            "The user won the chili cook-off this fall.",
            "event",
            &["winner".into()],
        )
        .unwrap()["nodeId"]
        .as_str()
        .unwrap()
        .to_string();
    v.owner
        .ingest(
            "Made pasta for dinner with Mira.",
            "event",
            &["cooking".into()],
        )
        .unwrap();
    companion::warm_tag_index(&v.owner);
    std::thread::sleep(Duration::from_secs(2));
    let turn = companion::turn_with(
        &v.owner,
        &ai,
        &[],
        "what should I make for dinner tonight",
        "Tuesday, October 27, 2026",
        false,
        true,
    )
    .unwrap();
    assert!(!turn.used.contains(&winner), "{:?}", turn.used);
    // The same index does read a real typo of that tag, so the line above is a real check.
    let turn = companion::turn_with(
        &v.owner,
        &ai,
        &[],
        "who was the winer again",
        "Tuesday, October 27, 2026",
        false,
        true,
    )
    .unwrap();
    assert!(turn.used.contains(&winner), "{:?}", turn.used);

    // Typed in lowercase, in a new chat: the name still finds her.
    let turn = companion::turn_with(
        &v.owner,
        &ai,
        &[],
        "where does mira live again",
        "Tuesday, October 27, 2026",
        false,
        true,
    )
    .unwrap();
    assert!(turn.used.contains(&mira), "{:?}", turn.used);
    assert!(last_reply_prompt(&seen).contains("lives in Lisbon"));
}

#[test]
fn a_new_topic_in_the_same_chat_reaches_its_memories_marked_with_that_topic() {
    let v = Vestige::start("topic-change");
    // Project notes whose own text never names the project: only their tag says what they are.
    let mut notes = Vec::new();
    for text in [
        "V85 assembly fix landed: the parse gate caught the broken paste before the push.",
        "V83 scored 0.00 on the hidden set: every game returned zero.",
        "Qwen deep-doc synthesis: the model identity is locked for the next run.",
    ] {
        notes.push(
            v.owner
                .ingest(text, "event", &["arc-agi-3".into()])
                .unwrap()["nodeId"]
                .as_str()
                .unwrap()
                .to_string(),
        );
    }
    v.owner
        .ingest(
            "Kaivon is the user's favorite music artist.",
            "fact",
            &["kaivon".into(), "favorite-artist".into()],
        )
        .unwrap();
    let (ai, seen) = fake_ollama();
    let today = "Tuesday, October 27, 2026";
    let first = companion::turn_with(
        &v.owner,
        &ai,
        &[],
        "who is my favorite artist",
        today,
        false,
        true,
    )
    .unwrap();
    // The subject changes in the same chat.
    let history = [
        companion::Line {
            role: "user".into(),
            text: "who is my favorite artist".into(),
        },
        companion::Line {
            role: "assistant".into(),
            text: first.reply.clone(),
        },
    ];
    let turn = companion::turn_with(
        &v.owner,
        &ai,
        &history,
        "what can you tell me about arc-agi-3",
        today,
        false,
        true,
    )
    .unwrap();
    for id in &notes {
        assert!(turn.used.contains(id), "{id} not used: {:?}", turn.used);
    }
    let prompt = last_reply_prompt(&seen);
    assert!(
        prompt.contains("FILED UNDER arc-agi-3: V85 assembly fix landed"),
        "{prompt}"
    );
    assert!(prompt.contains("FILED UNDER arc-agi-3: Qwen deep-doc synthesis"));
}

#[test]
fn a_new_chat_answers_who_is_tessa_from_her_existing_memories() {
    let v = Vestige::start("who-is-tessa");
    // Older memories about someone else come first, as in the demo store where Tessa arrived last:
    // a lookup that reads the oldest companion memories never reaches her.
    for k in 0..8 {
        v.owner
            .ingest(
                &format!("Leo and the user went running, lap {k}."),
                "event",
                &["person:Leo".into(), "companion".into()],
            )
            .unwrap();
    }
    let mut tessa = Vec::new();
    for memory in TESSA {
        let saved = v
            .owner
            .ingest(
                memory,
                "event",
                &["person:Tessa".into(), "companion".into()],
            )
            .unwrap();
        tessa.push(saved["nodeId"].as_str().unwrap().to_string());
    }
    let before = v.owner.health().unwrap()["totalMemories"].as_u64().unwrap();
    let (ai, seen) = fake_ollama();

    // A brand-new chat: no history at all.
    let turn = companion::turn_with(
        &v.owner,
        &ai,
        &[],
        "Who is Tessa?",
        "Sunday, October 25, 2026",
        false,
        true,
    )
    .unwrap();

    // The model was handed every one of her memories, by id and by content.
    for id in &tessa {
        assert!(
            turn.used.contains(id),
            "memory {id} was not given to the model: {:?}",
            turn.used
        );
    }
    let requests = seen.lock().unwrap().clone();
    let reply_request = requests
        .iter()
        .rev()
        .find(|r| r.get("format").is_none())
        .expect("a reply request");
    let system = reply_request["messages"][0]["content"].as_str().unwrap();
    for memory in TESSA {
        assert!(
            system.contains(memory),
            "the reply prompt is missing: {memory}\n---\n{system}"
        );
    }
    assert!(turn.reply.contains("planetarium"), "{}", turn.reply);
    // Asking about her saved nothing new, and nothing was lost.
    assert_eq!(
        v.owner.health().unwrap()["totalMemories"].as_u64().unwrap(),
        before
    );
}

/// Saves a memory and returns its id.
fn save(v: &Vestige, text: &str, tags: &[&str]) -> String {
    let tags: Vec<String> = tags.iter().map(|t| t.to_string()).collect();
    v.owner.ingest(text, "fact", &tags).unwrap()["nodeId"]
        .as_str()
        .unwrap()
        .to_string()
}

/// Newer everyday chats, so a memory is never reached just because it is among the newest.
fn bury(v: &Vestige, n: usize) {
    for k in 0..n {
        save(
            v,
            &format!("The user went for a walk, day {k}."),
            &["companion"],
        );
    }
}

#[test]
fn facts_stara_saved_herself_are_found_by_what_they_are_about() {
    let v = Vestige::start("stara-facts");
    let color = save(
        &v,
        "The user's favorite color is teal.",
        &["preference:favorite color=teal", "companion"],
    );
    let artist = save(
        &v,
        "The user's favorite artist is Kaivon.",
        &["preference:favorite artist=Kaivon", "companion"],
    );
    let peanut = save(
        &v,
        "The user is allergic to peanuts.",
        &["allergy:peanut", "companion"],
    );
    let bangkok = save(
        &v,
        "The user had dinner with Maya at Bangkok Garden.",
        &["place:Bangkok Garden", "person:Maya", "companion"],
    );
    bury(&v, 8);
    let (ai, _) = fake_ollama();
    for (asked, want) in [
        ("what's my favorite color", &color),
        ("favourite colour?", &color),
        ("teal", &color),
        ("who's my favorite artist", &artist),
        ("who is my fav artst", &artist),
        ("kaivon", &artist),
        ("what am I allergic to", &peanut),
        ("any peanut stuff I should know", &peanut),
        ("what did I eat in bangkok", &bangkok),
    ] {
        let turn = companion::turn_with(
            &v.owner,
            &ai,
            &[],
            asked,
            "Tuesday, October 27, 2026",
            false,
            true,
        )
        .unwrap();
        assert!(turn.used.contains(want), "{asked}: {:?}", turn.used);
    }
}

/// Every message in the real-talk set, the way people type to companions in 2026, against Sam's
/// memories saved with plain tags, buried under newer everyday chats. Prints every miss by group,
/// then fails if any message missed a memory it must reach, or reached one when it should not.
#[test]
fn real_people_typing_reaches_their_memories() {
    let set: Value = serde_json::from_str(
        &std::fs::read_to_string(
            Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/data/real_talk.json"),
        )
        .unwrap(),
    )
    .unwrap();
    let v = Vestige::start("real-talk");
    let mut ids = std::collections::HashMap::new();
    for m in set["memories"].as_array().unwrap() {
        let tags: Vec<&str> = m["tags"]
            .as_array()
            .unwrap()
            .iter()
            .map(|t| t.as_str().unwrap())
            .collect();
        ids.insert(
            m["id"].as_str().unwrap().to_string(),
            save(&v, m["text"].as_str().unwrap(), &tags),
        );
    }
    bury(&v, 8);
    let (ai, _) = fake_ollama();
    let today = "Tuesday, October 27, 2026";
    let mut misses: Vec<String> = Vec::new();
    let asks = set["asks"].as_array().unwrap();
    for ask in asks {
        let say = ask["say"].as_str().unwrap();
        let history: Vec<companion::Line> = ask["before"]
            .as_str()
            .map(|b| {
                vec![
                    companion::Line {
                        role: "user".into(),
                        text: b.into(),
                    },
                    companion::Line {
                        role: "assistant".into(),
                        text: "Okay.".into(),
                    },
                ]
            })
            .unwrap_or_default();
        let turn = companion::turn_with(&v.owner, &ai, &history, say, today, false, true).unwrap();
        let want: Vec<&str> = ask["want"]
            .as_array()
            .unwrap()
            .iter()
            .map(|w| w.as_str().unwrap())
            .collect();
        let missing: Vec<&str> = want
            .iter()
            .filter(|w| !turn.used.contains(&ids[**w]))
            .copied()
            .collect();
        let stray: Vec<&String> = if want.is_empty() {
            ids.iter()
                .filter(|(_, id)| turn.used.contains(id))
                .map(|(k, _)| k)
                .collect()
        } else {
            Vec::new()
        };
        if let Some(word) = ask["asked"].as_str()
            && turn.asked.as_ref().map(|a| match a {
                companion::Ask::Word(w) | companion::Ask::Name(w, _) => w.as_str(),
            }) != Some(word)
        {
            misses.push(format!(
                "[{}] {say:?} did not ask about {word:?}: {:?}",
                ask["group"].as_str().unwrap(),
                turn.asked
            ));
            continue;
        }
        if let Some(gap) = ask["gap"].as_str() {
            println!(
                "GAP {say:?}: {gap} ({})",
                if missing.is_empty() {
                    "reached anyway"
                } else {
                    "missed"
                }
            );
            continue;
        }
        if !missing.is_empty() || !stray.is_empty() {
            misses.push(format!(
                "[{}] {say:?} missed {missing:?}{}",
                ask["group"].as_str().unwrap(),
                if stray.is_empty() {
                    String::new()
                } else {
                    format!(" reached {stray:?}")
                }
            ));
        }
    }
    println!(
        "== real talk: {}/{} reached",
        asks.len() - misses.len(),
        asks.len()
    );
    for m in &misses {
        println!("MISS {m}");
    }
    assert!(misses.is_empty(), "{} missed", misses.len());
}

/// Sam's gate for a person's own words: "gg" makes Stara ask what it means instead of guessing or
/// saving anything; the answer is saved as their word; a new session finds it and never asks
/// again; a skipped question is dropped; "actually gg means ..." replaces the meaning; a common
/// name that only sounds like someone she knows gets "did you mean ...?".
#[test]
fn stara_asks_what_a_word_means_learns_it_and_finds_it_next_time() {
    let v = Vestige::start("own-words");
    save(&v, "The user plays chess online every night.", &["chess"]);
    // Another agent's work note uses gg: that is not how the person talks to Stara, so she still
    // asks what it means to them.
    save(
        &v,
        "Build log: gg, the nightly CI run passed on the runner.",
        &["ci-log"],
    );
    save(
        &v,
        "Kaivon is the user's favorite music artist.",
        &["kaivon"],
    );
    bury(&v, 8);
    let (ai, seen) = fake_ollama();
    let today = "Tuesday, October 27, 2026";
    let said = |text: &str, reply: &str| {
        vec![
            companion::Line {
                role: "user".into(),
                text: text.into(),
            },
            companion::Line {
                role: "assistant".into(),
                text: reply.into(),
            },
        ]
    };
    let count = || v.owner.health().unwrap()["totalMemories"].as_u64().unwrap();

    // 1. "gg": she asks instead of guessing, and saves nothing she would have had to guess.
    let before = count();
    let asked = companion::turn_with(&v.owner, &ai, &[], "gg", today, false, true).unwrap();
    assert_eq!(asked.asked, Some(companion::Ask::Word("gg".into())));
    assert!(asked.saved.is_none(), "{:?}", asked.saved);
    assert!(last_reply_prompt(&seen).contains("ASK FIRST"));
    assert_eq!(
        count(),
        before + 1,
        "only the question's own marker is written"
    );

    // 2. The answer, in the same chat: saved as their word.
    let answered = companion::turn_with(
        &v.owner,
        &ai,
        &said("gg", &asked.reply),
        "good game",
        today,
        false,
        true,
    )
    .unwrap();
    let word = answered.saved.expect("the word is saved");
    assert!(
        word.tags.contains(&"word:gg".to_string()),
        "{:?}",
        word.tags
    );
    assert!(word.tags.contains(&"means:good game".to_string()));
    assert_eq!(answered.learned.as_deref(), Some("gg means good game"));
    assert!(v.owner.memory(&word.id).is_ok());
    assert!(last_reply_prompt(&seen).contains("JUST LEARNED"));

    // 3. A new session, opened by Stara's own line as the app does, with newer chats on top: she
    //    finds the word through the whole store, and never asks about gg again.
    for k in 0..8 {
        save(
            &v,
            &format!("The user cooked dinner, evening {k}."),
            &["companion"],
        );
    }
    let opened = vec![companion::Line {
        role: "assistant".into(),
        text: "Hey, good to see you again.".into(),
    }];
    let later = companion::turn_with(
        &v.owner,
        &ai,
        &opened,
        "what does gg mean",
        today,
        false,
        true,
    )
    .unwrap();
    assert!(later.used.contains(&word.id), "{:?}", later.used);
    assert!(later.asked.is_none(), "{:?}", later.asked);

    // An open question is answered only by the next message in the chat where she asked it. A new
    // chat's message is never taken as its answer, and news in the same chat only closes it.
    let bsg = companion::turn_with(&v.owner, &ai, &[], "bsg", today, false, true).unwrap();
    assert_eq!(bsg.asked, Some(companion::Ask::Word("bsg".into())));
    let elsewhere =
        companion::turn_with(&v.owner, &ai, &opened, "my dog is sick", today, false, true).unwrap();
    assert!(elsewhere.learned.is_none(), "{:?}", elsewhere.learned);
    let news = companion::turn_with(
        &v.owner,
        &ai,
        &said("bsg", &bsg.reply),
        "my dog is sick",
        today,
        false,
        true,
    )
    .unwrap();
    assert!(news.learned.is_none(), "{:?}", news.learned);
    assert_eq!(
        v.owner.count("word:bsg"),
        0,
        "news is never saved as a meaning"
    );

    // A bare yes to a word question names no meaning: nothing is saved, and the question closes.
    let lol = companion::turn_with(&v.owner, &ai, &[], "tbh", today, false, true).unwrap();
    assert_eq!(lol.asked, Some(companion::Ask::Word("tbh".into())));
    let bare = companion::turn_with(
        &v.owner,
        &ai,
        &said("tbh", &lol.reply),
        "yeah",
        today,
        false,
        true,
    )
    .unwrap();
    assert!(bare.learned.is_none(), "{:?}", bare.learned);
    assert!(bare.saved.is_none(), "{:?}", bare.saved);

    // 4. Once per word: a question the person skips is dropped for good.
    let smh = companion::turn_with(
        &v.owner,
        &ai,
        &[],
        "smh my mom is being so annoying",
        today,
        false,
        true,
    )
    .unwrap();
    assert_eq!(smh.asked, Some(companion::Ask::Word("smh".into())));
    let moved_on = companion::turn_with(
        &v.owner,
        &ai,
        &said("smh my mom is being so annoying", &smh.reply),
        "anyway what should i cook for my whole family tonight",
        today,
        false,
        true,
    )
    .unwrap();
    assert!(moved_on.learned.is_none(), "{:?}", moved_on.learned);
    let again = companion::turn_with(&v.owner, &ai, &[], "smh", today, false, true).unwrap();
    assert!(again.asked.is_none(), "{:?}", again.asked);

    // 5. A correction replaces the meaning; the newest one is what she reads.
    let fixed = companion::turn_with(
        &v.owner,
        &ai,
        &[],
        "actually gg means get going",
        today,
        false,
        true,
    )
    .unwrap();
    assert_eq!(fixed.learned.as_deref(), Some("gg means get going"));
    let fixed_id = fixed.saved.expect("the new meaning is saved").id;
    let read = companion::turn_with(&v.owner, &ai, &[], "gg", today, false, true).unwrap();
    assert!(read.used.contains(&fixed_id), "{:?}", read.used);
    assert!(
        !read.used.contains(&word.id),
        "the old meaning no longer reaches the reply: {:?}",
        read.used
    );

    // 6. A common first name that only sounds like a name she knows: she asks, then learns it.
    let kevin =
        companion::turn_with(&v.owner, &ai, &[], "what about kevin", today, false, true).unwrap();
    assert_eq!(
        kevin.asked,
        Some(companion::Ask::Name("kevin".into(), "kaivon".into()))
    );
    let yes = companion::turn_with(
        &v.owner,
        &ai,
        &said("what about kevin", &kevin.reply),
        "yeah",
        today,
        false,
        true,
    )
    .unwrap();
    assert_eq!(yes.learned.as_deref(), Some("kevin means kaivon"));
}

#[test]
fn everyday_words_other_scripts_and_sentences_are_never_asked_about_or_learned() {
    let v = Vestige::start("never-asked");
    save(
        &v,
        "The user's sister Mira lives in Lisbon.",
        &["person:Mira"],
    );
    let (ai, _seen) = fake_ollama();
    let today = "Tuesday, October 27, 2026";
    for message in [
        "I'll be there at 5 pm",
        "Dr. Patel said my ADHD meds are fine",
        "hmm we've got TV night with Mrs Lee",
        "да, мы будем дома",
        "WHY ISNT STATA WORKING BRO",
        "what does smh mean",
        "family means everything to me",
        "Grandma's diagnosis means chemo starts Monday",
        "2x + 3 = 7",
        "he said \"wait for me",
    ] {
        let t = companion::turn_with(&v.owner, &ai, &[], message, today, false, true).unwrap();
        assert!(t.asked.is_none(), "{message}: {:?}", t.asked);
        assert!(t.learned.is_none(), "{message}: {:?}", t.learned);
    }
    assert_eq!(v.owner.count("companion-asked"), 0);
    assert_eq!(
        v.owner.count("companion"),
        0,
        "no word was saved as the person's own"
    );

    // Off the record, Stara learns nothing and asks nothing: not one memory is written.
    let count = || v.owner.health().unwrap()["totalMemories"].as_u64().unwrap();
    let before = count();
    for message in ["gg means good game", "bsg"] {
        let t = companion::turn_with(&v.owner, &ai, &[], message, today, false, false).unwrap();
        assert!(t.learned.is_none(), "{message}: {:?}", t.learned);
        assert!(t.asked.is_none(), "{message}: {:?}", t.asked);
        assert!(t.saved.is_none(), "{message}: {:?}", t.saved);
    }
    assert_eq!(count(), before);
}
