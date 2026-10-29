//! Correct this memory and Undo against a real Vestige: the bundled `vestige` serving a store the
//! app's first run prepared. A correction keeps the memory's people and places, and an undo puts
//! back the exact earlier stability with its own receipt.
use salience_core::{first_run, owner::Owner};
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

fn raised(v: &Vestige) -> (String, String) {
    let dinner = v
        .owner
        .ingest(
            "Dinner with Maya at Bangkok Garden.",
            "event",
            &["person:Maya".into(), "place:Bangkok Garden".into()],
        )
        .unwrap()["nodeId"]
        .as_str()
        .unwrap()
        .to_string();
    v.owner
        .ingest(
            "Maya is allergic to peanuts.",
            "fact",
            &["person:Maya".into(), "allergy:peanut".into()],
        )
        .unwrap();
    let receipts = v.owner.receipts().unwrap();
    let receipt = receipts["receipts"][0]["receipt_id"]
        .as_str()
        .unwrap()
        .to_string();
    (dinner, receipt)
}

#[test]
fn undo_restores_the_exact_earlier_stability_with_its_own_receipt() {
    let v = Vestige::start("undo");
    let (dinner, receipt) = raised(&v);
    let undo = v.owner.undo(&receipt).unwrap();
    assert_eq!(undo["undo_of"], receipt.as_str());
    assert_eq!(undo["memory_id"], dinner.as_str());
    assert!(
        undo["new_score"].as_f64().unwrap() < undo["old_score"].as_f64().unwrap(),
        "lowered back"
    );
    let rows = v.owner.receipts().unwrap()["receipts"]
        .as_array()
        .unwrap()
        .clone();
    assert!(
        rows.iter().any(|r| r["undo_of"] == receipt.as_str()),
        "the undo is on the record"
    );
    let again = v.owner.undo(&receipt).unwrap();
    assert_eq!(
        again["receipt_id"], undo["receipt_id"],
        "a second undo changes nothing"
    );
    let stranger = Owner::new(v.owner.port, None);
    assert!(
        stranger.undo(&receipt).is_err(),
        "no undo without the store's key"
    );
}

#[test]
fn a_wrong_label_comes_off_and_no_longer_finds_the_memory() {
    let v = Vestige::start("untag");
    let tags: Vec<String> = [
        "person:Priya",
        "food:oysters",
        "allergy:shellfish",
        "companion",
    ]
    .iter()
    .map(|t| t.to_string())
    .collect();
    let saved = v
        .owner
        .ingest(
            "The user is taking Priya to an oyster bar on Friday.",
            "event",
            &tags,
        )
        .unwrap();
    let old = saved["nodeId"].as_str().unwrap().to_string();
    let fixed = v.owner.untag(&old, "allergy:shellfish").unwrap();
    let new_id = fixed["nodeId"].as_str().unwrap().to_string();
    assert_ne!(new_id, old, "the corrected memory is a successor");
    let memory = v.owner.memory(&new_id).unwrap();
    assert_eq!(
        memory["content"],
        "The user is taking Priya to an oyster bar on Friday."
    );
    let kept: Vec<&str> = memory["tags"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|t| t.as_str())
        .collect();
    assert!(!kept.contains(&"allergy:shellfish"), "{kept:?}");
    assert!(
        kept.contains(&"person:Priya") && kept.contains(&"food:oysters"),
        "{kept:?}"
    );
    let ids = |tag: &str| -> Vec<String> {
        v.owner.newest(tag, 10).unwrap()["memories"]
            .as_array()
            .cloned()
            .unwrap_or_default()
            .iter()
            .filter_map(|m| m["id"].as_str().map(str::to_string))
            .collect()
    };
    assert!(
        ids("allergy:shellfish").is_empty(),
        "the wrong label finds nothing"
    );
    assert_eq!(
        ids("person:Priya"),
        std::slice::from_ref(&new_id),
        "only the corrected memory"
    );
    assert!(
        v.owner.untag(&new_id, "allergy:shellfish").is_err(),
        "a label it no longer carries"
    );
}

#[test]
fn a_correction_keeps_people_and_places_and_gets_a_new_id() {
    let v = Vestige::start("correct");
    let (dinner, _) = raised(&v);
    let fixed = v
        .owner
        .correct(&dinner, "Dinner with Maya at Bangkok Garden last Friday.")
        .unwrap();
    let new_id = fixed["nodeId"].as_str().unwrap();
    assert_ne!(new_id, dinner, "the corrected memory is a successor");
    assert_eq!(fixed["supersedes"], dinner.as_str());
    let memory = v.owner.memory(new_id).unwrap();
    assert_eq!(
        memory["content"],
        "Dinner with Maya at Bangkok Garden last Friday."
    );
    let tags: Vec<&str> = memory["tags"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|t| t.as_str())
        .collect();
    assert!(
        tags.contains(&"person:Maya") && tags.contains(&"place:Bangkok Garden"),
        "{tags:?}"
    );
}
