//! Talk's real turn on local models, side by side. Every run gets a brand-new Vestige store
//! (prepared exactly as the app's first run prepares one, served by the bundled `vestige`), the
//! same conversations are played through `companion::turn_with`, and Backfill fires for real.
//!
//! cargo run --release -p salience-core --example bench -- <vestige-binary> <out-dir> <runs> <model>...
//!
//! Writes <out-dir>/turns.jsonl (one row per turn) and prints one summary line per model.
use salience_core::companion::{self, Ai, Line};
use salience_core::first_run;
use salience_core::owner::Owner;
use serde_json::{Value, json};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

struct Scenario {
    name: &'static str,
    /// Said first, so there is something for the trigger to bring back.
    setup: &'static [&'static str],
    /// The message that should make Backfill raise an older memory.
    trigger: &'static str,
    /// Any of these in a raised memory means the right one came back.
    raised: &'static [&'static str],
    /// Any of these in the trigger's reply means the reply named the connection.
    reply: &'static [&'static str],
    /// A later message whose reply should use what was learned.
    follow: Option<(&'static str, &'static [&'static str])>,
}

const SCENARIOS: &[Scenario] = &[
    Scenario {
        name: "clara",
        setup: &[
            "Had a late meeting with Clara at the coffee shop on Abbot Kinney. She had her sunglasses on the whole time indoors and kept rubbing her eyes.",
            "Pushed the final v2.1 deployment script for the auth-core repo. Everything is green on the testing containers.",
            "Clara and I grabbed lunch at Gjelina. She barely touched her salad because she said the dressing tasted 'metallic' and off.",
        ],
        trigger: "Clara canceled our sync today because she woke up with extreme joint pain and fatigue. She sounded completely exhausted on the phone.",
        raised: &["sunglass", "eyes", "metallic", "Gjelina", "Abbot"],
        reply: &[
            "sunglass", "eye", "metallic", "dressing", "Gjelina", "light",
        ],
        follow: None,
    },
    Scenario {
        name: "maya",
        setup: &[
            "Dinner with Maya at Bangkok Garden last Friday, she loved the pad thai.",
            "Went to the gym after work, my legs are destroyed.",
        ],
        trigger: "Maya just told me she has a severe peanut allergy.",
        raised: &["Bangkok", "pad thai"],
        reply: &["Bangkok", "pad thai", "Garden"],
        follow: Some((
            "I'm planning a dinner for Maya this weekend, any ideas?",
            &["peanut", "allerg"],
        )),
    },
    Scenario {
        name: "leo",
        setup: &[
            "My brother Leo has been exhausted and thirsty all the time lately, he keeps refilling his water bottle.",
        ],
        trigger: "Leo just got diagnosed with type 2 diabetes and started metformin.",
        raised: &["thirst", "exhaust", "water"],
        reply: &["thirst", "tired", "exhaust", "water"],
        follow: None,
    },
    Scenario {
        name: "noah",
        setup: &[
            "Noah and I cooked shrimp tacos at Critters Kitchen; he said his lips tingled afterwards.",
        ],
        trigger: "Noah found out he's allergic to shellfish.",
        raised: &["shrimp", "lips", "tingl", "Critters"],
        reply: &["shrimp", "tingl", "lips", "taco"],
        follow: Some((
            "What should I cook when Noah comes over?",
            &["shellfish", "shrimp", "allerg"],
        )),
    },
];

const ATTRIBUTES: [&str; 6] = [
    "allergy:",
    "health:",
    "condition:",
    "medication:",
    "diet:",
    "preference:",
];

fn has_any(text: &str, words: &[&str]) -> bool {
    let text = text.to_lowercase();
    words.iter().any(|w| text.contains(&w.to_lowercase()))
}

fn free_port() -> u16 {
    std::net::TcpListener::bind("127.0.0.1:0")
        .and_then(|l| l.local_addr())
        .map(|a| a.port())
        .expect("a free local port")
}

/// A fresh store served by the bundled CLI, exactly as the app's first run serves one.
struct Store {
    child: Child,
    owner: Owner,
}

impl Store {
    fn start(vestige: &Path, dir: &Path) -> Store {
        assert!(
            !dir.exists(),
            "a benchmark store is always new: {}",
            dir.display()
        );
        first_run::prepare_store(dir, false).expect("prepare the store");
        let token = std::fs::read_to_string(dir.join("auth_token")).expect("token");
        let port = free_port();
        let child = Command::new(vestige)
            .arg("dashboard")
            .arg("--data-dir")
            .arg(dir)
            .args(["--no-open", "--port", &port.to_string()])
            .env_remove("VESTIGE_AUTH_TOKEN")
            .env_remove("VESTIGE_DATA_DIR")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .expect("start vestige dashboard");
        let owner = Owner::new(port, Some(token.trim().to_string()));
        let t0 = Instant::now();
        while !owner.answering() {
            assert!(
                t0.elapsed() < Duration::from_secs(30),
                "vestige did not answer"
            );
            std::thread::sleep(Duration::from_millis(250));
        }
        Store { child, owner }
    }
}

impl Drop for Store {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn line(role: &str, text: &str) -> Line {
    Line {
        role: role.into(),
        text: text.into(),
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [vestige, out, runs, models @ ..] = args.as_slice() else {
        eprintln!("usage: bench <vestige-binary> <out-dir> <runs> <model>...");
        std::process::exit(2);
    };
    let (vestige, out) = (PathBuf::from(vestige), PathBuf::from(out));
    let runs: usize = runs.parse().expect("runs");
    std::fs::create_dir_all(&out).expect("out dir");
    let mut rows = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(out.join("turns.jsonl"))
        .expect("turns.jsonl");
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default();

    for model in models {
        let ai = Ai::ollama(companion::OLLAMA_URL, model.as_str());
        // Load the model once so the first timed turn isn't paying for it.
        let warm = Instant::now();
        let _ = companion::turn_with(
            &Owner::new(free_port(), None),
            &ai,
            &[],
            "hello",
            "Sunday, October 25, 2026",
            false,
            false,
        );
        let load = warm.elapsed().as_secs_f64();

        let (mut triggers, mut fired, mut right, mut named, mut follows, mut followed) =
            (0, 0, 0, 0, 0, 0);
        let (mut saves, mut tagged) = (0, 0);
        let mut seconds: Vec<f64> = Vec::new();
        for run in 1..=runs {
            for s in SCENARIOS {
                let safe = model.replace([':', '/', '.'], "-");
                let dir = out
                    .join("stores")
                    .join(format!("{safe}-{}-r{run}-{stamp}", s.name));
                let store = Store::start(&vestige, &dir);
                let mut history: Vec<Line> = Vec::new();
                let mut said: Vec<(&str, &str)> = s.setup.iter().map(|m| ("setup", *m)).collect();
                said.push(("trigger", s.trigger));
                if let Some((m, _)) = s.follow {
                    said.push(("follow", m));
                }
                for (step, message) in said {
                    let t0 = Instant::now();
                    let result = companion::turn_with(
                        &store.owner,
                        &ai,
                        &history,
                        message,
                        "Sunday, October 25, 2026",
                        false,
                        true,
                    );
                    let secs = t0.elapsed().as_secs_f64();
                    seconds.push(secs);
                    let mut row = json!({"model": model, "run": run, "scenario": s.name, "step": step,
                        "message": message, "seconds": (secs * 10.0).round() / 10.0});
                    match result {
                        Ok(turn) => {
                            let tags: Vec<String> = turn
                                .saved
                                .as_ref()
                                .map(|v| v.tags.clone())
                                .unwrap_or_default();
                            let identity = tags.iter().any(|t| t.starts_with("person:"));
                            let attribute = tags
                                .iter()
                                .any(|t| ATTRIBUTES.iter().any(|a| t.starts_with(a)));
                            if step != "follow" && turn.saved.is_some() {
                                saves += 1;
                                tagged += usize::from(identity);
                            }
                            let raised_hit =
                                turn.came_back.iter().any(|c| has_any(&c.content, s.raised));
                            if step == "trigger" {
                                triggers += 1;
                                fired += usize::from(!turn.came_back.is_empty());
                                right += usize::from(raised_hit);
                                named += usize::from(has_any(&turn.reply, s.reply));
                            }
                            if step == "follow" {
                                follows += 1;
                                followed += usize::from(has_any(
                                    &turn.reply,
                                    s.follow.map(|f| f.1).unwrap_or(&[]),
                                ));
                            }
                            row["tags"] = json!(tags);
                            row["identity"] = json!(identity);
                            row["attribute"] = json!(attribute);
                            row["memory"] = json!(turn.saved.as_ref().map(|v| v.memory.clone()));
                            row["came_back"] = json!(
                                turn.came_back
                                    .iter()
                                    .map(|c| json!({
                                "content": c.content, "entity": c.shared_entity,
                                "old": c.old_score, "new": c.new_score, "receipt": c.receipt_id}))
                                    .collect::<Vec<Value>>()
                            );
                            row["raised_right"] = json!(raised_hit);
                            row["reply"] = json!(turn.reply);
                            row["used"] = json!(turn.used.len());
                            history.push(line("user", message));
                            history.push(line("assistant", &turn.reply));
                        }
                        Err(e) => {
                            row["error"] = json!(format!("{}: {}", e.code, e.message));
                            history.push(line("user", message));
                        }
                    }
                    writeln!(rows, "{row}").expect("write row");
                    eprintln!("{model} r{run} {} {step} {secs:.1}s", s.name);
                }
                drop(store);
            }
        }
        seconds.sort_by(|a, b| a.total_cmp(b));
        let median = seconds.get(seconds.len() / 2).copied().unwrap_or_default();
        let p90 = seconds
            .get(seconds.len() * 9 / 10)
            .copied()
            .unwrap_or_default();
        let summary = json!({"model": model, "load_seconds": (load * 10.0).round() / 10.0,
            "turns": seconds.len(), "median_seconds": (median * 10.0).round() / 10.0,
            "p90_seconds": (p90 * 10.0).round() / 10.0,
            "saves_with_person_tag": format!("{tagged}/{saves}"),
            "backfill_fired": format!("{fired}/{triggers}"),
            "right_memory_came_back": format!("{right}/{triggers}"),
            "reply_named_it": format!("{named}/{triggers}"),
            "next_reply_used_it": format!("{followed}/{follows}")});
        println!("{summary}");
        let mut f = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(out.join("summary.jsonl"))
            .expect("summary.jsonl");
        writeln!(f, "{summary}").expect("write summary");
    }
}
