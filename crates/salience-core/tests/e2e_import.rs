//! Bring your memories home against a real Vestige: imported history is saved once, oldest first,
//! with its tags, and a later fact in Talk brings an imported memory back with a receipt.
use salience_core::{first_run, import, owner::Owner};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

fn bundled() -> PathBuf {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../app/src-tauri/binaries/vestige-aarch64-apple-darwin");
    assert!(
        path.is_file(),
        "{} is missing: run scripts/sidecars.sh first",
        path.display()
    );
    path
}

struct Vestige {
    child: Child,
    owner: Owner,
}

impl Vestige {
    fn start(name: &str) -> Vestige {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or_default();
        let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../.test-tmp")
            .join(format!("e2e-{name}-{}-{stamp}", std::process::id()));
        assert!(first_run::prepare_store(&dir, false).unwrap());
        let token = std::fs::read_to_string(dir.join("auth_token")).unwrap();
        let port = std::net::TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let child = Command::new(bundled())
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

fn draft(key: &str, memory: &str, tags: &[&str], date: Option<&str>) -> import::Draft {
    import::Draft {
        key: key.into(),
        memory: memory.into(),
        kind: "event".into(),
        tags: tags.iter().map(|t| t.to_string()).collect(),
        date: date.map(str::to_string),
        source: "ChatGPT".into(),
    }
}

#[test]
fn imported_history_is_saved_once_and_a_later_fact_brings_it_back() {
    let v = Vestige::start("import");
    let drafts = [
        draft(
            "chatgpt:c1",
            "The user took Tessa to the planetarium, and she loved the blue star map.",
            &["person:Tessa"],
            Some("2021-06-12"),
        ),
        draft(
            "chatgpt:c2",
            "Maya felt off after the Thai dinner at Bangkok Garden.",
            &["person:Maya", "place:Bangkok Garden"],
            Some("2023-03-02"),
        ),
        draft("pasted:a", "The user prefers short answers.", &[], None),
    ];
    let saved = import::save(&v.owner, &drafts, "2026-10-25").unwrap();
    assert_eq!(saved.saved, 3, "{saved:?}");
    assert!(saved.failed.is_empty(), "{:?}", saved.failed);
    assert_eq!(saved.oldest.as_deref(), Some("2021-06-12"));
    // Bringing the same history home again replays instead of duplicating.
    let again = import::save(&v.owner, &drafts, "2026-10-25").unwrap();
    assert_eq!(again.saved, 0, "{again:?}");
    assert_eq!(again.kept, 3, "{again:?}");
    let maya = v.owner.memory(&saved.ids[1]).unwrap();
    let tags = maya["tags"].to_string();
    assert!(
        tags.contains("imported") && tags.contains("companion") && tags.contains("person:Maya"),
        "{maya}"
    );
    // Today, Talk learns something new about Maya: the imported dinner comes back with a receipt.
    let trigger = v
        .owner
        .ingest(
            "Maya is allergic to peanuts.",
            "fact",
            &["person:Maya".into(), "allergy:peanut".into()],
        )
        .unwrap()["nodeId"]
        .as_str()
        .unwrap()
        .to_string();
    let receipts = v.owner.receipts().unwrap();
    let raised =
        receipts["receipts"].as_array().unwrap().iter().find(|r| {
            r["trigger_id"] == trigger.as_str() && r["memory_id"] == saved.ids[1].as_str()
        });
    assert!(
        raised.is_some(),
        "the imported memory came back: {receipts}"
    );
    assert!(
        receipts["receipts"]
            .as_array()
            .unwrap()
            .iter()
            .all(|r| r["memory_id"] != saved.ids[0].as_str()),
        "Tessa's memory is not about Maya and stays put"
    );
}
