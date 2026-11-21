//! Free and Salience Pro. Free is the whole experience at a small size: 50 replies, 25 memories
//! saved by Companion and 5 came-back moments. Pro lifts those limits, unlocked by a Polar license
//! key checked against Polar's public endpoint, so no merchant secret ships in the app.
//!
//! Every limit applies before work starts: a reply is refused before the AI is called, and a save
//! is skipped or held before the owner is asked, so a Backfill pass is never cut off half way.
//! Nothing is ever deleted or hidden, and memories other AIs save never count.
use crate::companion::{ATTRIBUTE, COMPANION_TAG, IDENTITY};
use crate::import::{Draft, IMPORTED_TAG};
use crate::owner::{Owner, OwnerError};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashSet;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

pub const FREE_MESSAGES: u32 = 50;
pub const FREE_MEMORIES: u64 = 25;
pub const FREE_MOMENTS: u64 = 5;
/// How long Pro keeps working without reaching Polar.
pub const OFFLINE_LEASE_MS: i64 = 7 * 24 * 3600 * 1000;
/// How often a granted key is checked again while online.
pub const RECHECK_MS: i64 = 12 * 3600 * 1000;
/// A clock this far behind the last check reads as rolled back, and Pro waits for a fresh check.
const SKEW_MS: i64 = 24 * 3600 * 1000;
pub const POLAR_API: &str = "https://api.polar.sh";
pub const POLAR_SANDBOX_API: &str = "https://sandbox-api.polar.sh";
const USAGE_FILE: &str = "usage.json";
const LICENSE_FILE: &str = "license.json";
const USAGE_VERSION: u32 = 1;
/// Held saves are kept, never dropped; past this many, Talk saves nothing more until Pro.
pub const MAX_HELD: usize = 200;
/// Enough ids to count every Companion save a Free store can hold, and then some.
const MAX_IDS: usize = 5000;

fn error(code: &'static str, message: impl Into<String>) -> OwnerError {
    OwnerError {
        code,
        message: message.into(),
    }
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// A Talk save waiting for Pro: it could bring an older memory back after Free's 5 moments, or Free's
/// 25 memories are used. Nothing said is lost; it comes home whole when Pro unlocks.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeldSave {
    pub memory: String,
    pub kind: String,
    pub tags: Vec<String>,
    pub at_ms: i64,
    /// The situations the message was about, saved with it when it comes home.
    #[serde(default)]
    pub situations: Vec<String>,
    /// Which Free limit it waits on: "moments" or "memories".
    #[serde(default)]
    pub limit: String,
    /// Index tags (`facts-of:`, `day:`, `ends:`) the save carries home with it.
    #[serde(default)]
    pub index: Vec<String>,
}

/// What this Mac has used on Free, kept beside the app's other settings.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Usage {
    pub version: u32,
    /// Replies the AI wrote while on Free.
    pub messages: u32,
    /// Talk saves waiting for Pro.
    pub held: Vec<HeldSave>,
    /// Reviewed imports waiting for Pro.
    pub held_imports: Vec<Draft>,
}

/// Writes `bytes` beside `path` and moves them into place, so the file is whole or untouched.
fn write_whole(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let dir = path.parent().unwrap_or(Path::new("."));
    std::fs::create_dir_all(dir)?;
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("file");
    let partial = dir.join(format!("{name}.{}.partial", std::process::id()));
    let written = std::fs::File::create(&partial).and_then(|mut file| {
        file.write_all(bytes)?;
        file.sync_all()
    });
    match written.and_then(|_| std::fs::rename(&partial, path)) {
        Ok(()) => Ok(()),
        Err(e) => {
            let _ = std::fs::remove_file(&partial);
            Err(e)
        }
    }
}

impl Usage {
    /// Reads the usage file, or starts fresh. A file that can't be read is set aside, never
    /// deleted, and counting starts again from what the store proves: at least one reply for
    /// every Talk save in it (`floor`). The floor applies only then, so Pro use never counts.
    pub fn load(dir: &Path, floor: u32) -> Usage {
        let path = dir.join(USAGE_FILE);
        let mut usage = match std::fs::read(&path) {
            Ok(bytes) => match serde_json::from_slice::<Usage>(&bytes) {
                Ok(usage) => usage,
                Err(_) => {
                    let aside = dir.join(format!("{USAGE_FILE}.corrupt-{}", now_ms()));
                    let _ = std::fs::rename(&path, aside);
                    Usage {
                        messages: floor,
                        ..Usage::default()
                    }
                }
            },
            Err(_) => Usage {
                messages: floor,
                ..Usage::default()
            },
        };
        // Version 0 had no version field; every later field defaults, so it reads as version 1.
        usage.version = USAGE_VERSION;
        usage
    }

    pub fn save(&self, dir: &Path) -> std::io::Result<()> {
        let bytes = serde_json::to_vec_pretty(self).map_err(std::io::Error::other)?;
        write_whole(&dir.join(USAGE_FILE), &bytes)
    }
}

/// What the store itself proves Companion has written, so these counts can't be reset by hand.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Counts {
    /// Memories Companion saved, Talk and Import together.
    pub memories: u64,
    /// The Talk saves among them.
    pub talk_saves: u64,
    /// Came-back moments: distinct Companion saves, and links Stara wrote for what she picked, that
    /// raised an older memory.
    pub moments: u64,
}

impl Counts {
    pub fn read(owner: &Owner) -> Result<Counts, OwnerError> {
        let (memories, mut ids) = owner.tag_ids(COMPANION_TAG, MAX_IDS)?;
        let (imported, _) = owner.tag_ids(IMPORTED_TAG, 1)?;
        ids.extend(owner.tag_ids(crate::companion::LINK_TAG, MAX_IDS)?.1);
        let rows = owner.receipts()?["receipts"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        Ok(Counts {
            memories,
            talk_saves: memories.saturating_sub(imported),
            moments: moments(&rows, &ids.into_iter().collect()),
        })
    }
}

/// Distinct triggers among `ids` that raised an older memory. Undo receipts are not moments, and
/// neither is a raise that was undone: Talk undoes Backfill's same-name raises at once.
pub fn moments(rows: &[Value], ids: &HashSet<String>) -> u64 {
    let undone: HashSet<&str> = rows.iter().filter_map(|r| r["undo_of"].as_str()).collect();
    rows.iter()
        .filter(|row| row["undo_of"].is_null())
        .filter(|row| {
            !row["receipt_id"]
                .as_str()
                .is_some_and(|r| undone.contains(r))
        })
        .filter(|row| {
            matches!((row["old_score"].as_f64(), row["new_score"].as_f64()),
                     (Some(old), Some(new)) if new > old)
        })
        .filter_map(|row| row["trigger_id"].as_str())
        .filter(|trigger| ids.contains(*trigger))
        .collect::<HashSet<_>>()
        .len() as u64
}

/// The last answer Polar gave about this Mac's key.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct License {
    /// Polar's word for a key that unlocks: "granted".
    pub status: String,
    pub validated_at_ms: i64,
    pub benefit_id: Option<String>,
    pub display_key: Option<String>,
    pub email: Option<String>,
    /// The SHA-256 of the key Polar granted, so the license unlocks only beside that key in the
    /// Keychain. Licenses from before 0.3.7 have none until their next check binds it.
    #[serde(default)]
    pub key_digest: Option<String>,
}

/// A Pro key as its SHA-256, in hex: what a license keeps instead of the key.
pub fn key_digest(key: &str) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(key.trim().as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

impl License {
    pub fn load(dir: &Path) -> Option<License> {
        let bytes = std::fs::read(dir.join(LICENSE_FILE)).ok()?;
        serde_json::from_slice(&bytes).ok()
    }

    pub fn save(&self, dir: &Path) -> std::io::Result<()> {
        let bytes = serde_json::to_vec_pretty(self).map_err(std::io::Error::other)?;
        write_whole(&dir.join(LICENSE_FILE), &bytes)
    }

    pub fn clear(dir: &Path) -> std::io::Result<()> {
        match std::fs::remove_file(dir.join(LICENSE_FILE)) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        }
    }

    /// Pro while Polar granted the key at its last check, that check was within the offline
    /// lease, and the clock hasn't been set back past it.
    pub fn active(&self, now: i64) -> bool {
        self.status == "granted"
            && now + SKEW_MS >= self.validated_at_ms
            && now - self.validated_at_ms <= OFFLINE_LEASE_MS
    }

    /// Time to ask Polar again: twice a day, whenever the clock looks wrong, and right away for a
    /// license not yet bound to its key.
    pub fn due(&self, now: i64) -> bool {
        now - self.validated_at_ms >= RECHECK_MS
            || now < self.validated_at_ms
            || self.key_digest.is_none()
    }

    /// When Pro stops if Polar can't be reached before then.
    pub fn lease_ends(&self) -> i64 {
        self.validated_at_ms + OFFLINE_LEASE_MS
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Tier {
    Free,
    Pro,
}

pub fn tier(license: Option<&License>, now: i64) -> Tier {
    match license {
        Some(l) if l.active(now) => Tier::Pro,
        _ => Tier::Free,
    }
}

/// Where Salience Pro keys are checked. The ids are public; Polar's customer-portal check needs no
/// secret, which is what lets a desktop app ask it directly.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Polar {
    pub api: String,
    pub organization_id: String,
    pub benefit_id: Option<String>,
}

/// Whether an address belongs to Polar's sandbox, a separate server from production.
pub fn is_sandbox(url: &str) -> bool {
    url.split("://")
        .nth(1)
        .and_then(|rest| rest.split(['/', '?', '#']).next())
        .is_some_and(|host| {
            host.split('.')
                .any(|label| label == "sandbox" || label == "sandbox-api")
        })
}

/// The license check and the checkout must be the same Polar: sandbox with sandbox, production
/// with production. A mismatch would check sandbox keys against production, so Pro stays off.
pub fn same_environment(api: &str, checkout: &str) -> bool {
    is_sandbox(api) == is_sandbox(checkout)
}

/// Polar's answer about a key.
#[derive(Debug, PartialEq)]
pub enum Check {
    Granted(License),
    Refused(&'static str),
}

/// A key is letters, digits, dashes and underscores, 8 to 128 of them. Nothing else is sent.
pub fn key_shape(key: &str) -> Result<&str, OwnerError> {
    let key = key.trim();
    let ok = (8..=128).contains(&key.len())
        && key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    if ok {
        Ok(key)
    } else {
        Err(error(
            "pro_bad_key",
            "That doesn't look like a Salience Pro key. Copy it from your Polar receipt email.",
        ))
    }
}

/// Polar's 200 answer, read strictly: only a granted key for this exact product unlocks.
pub fn interpret(value: &Value, benefit: Option<&str>, now: i64) -> Check {
    if value["status"] != "granted" {
        return Check::Refused("This key isn't active anymore.");
    }
    if let Some(benefit) = benefit
        && value["benefit_id"].as_str() != Some(benefit)
    {
        return Check::Refused("This key is for a different product, not Salience Pro.");
    }
    Check::Granted(License {
        status: "granted".into(),
        validated_at_ms: now,
        benefit_id: value["benefit_id"].as_str().map(str::to_string),
        display_key: value["display_key"].as_str().map(str::to_string),
        email: value["customer"]["email"].as_str().map(str::to_string),
        key_digest: None,
    })
}

impl Polar {
    pub fn configured(&self) -> bool {
        !self.organization_id.trim().is_empty() && !self.api.trim().is_empty()
    }

    /// Asks Polar about one key. A clear "no" (404 for a cancelled, refunded, disabled or unknown
    /// key) comes back as `Refused`; not reaching Polar is an error, so a cached Pro keeps its lease.
    pub fn check(&self, key: &str, now: i64) -> Result<Check, OwnerError> {
        let key = key_shape(key)?;
        if !self.configured() {
            return Err(error(
                "pro_unavailable",
                "Salience Pro isn't open in this build yet.",
            ));
        }
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(20)))
            .http_status_as_error(false)
            .build()
            .into();
        let mut body = json!({"key": key, "organization_id": self.organization_id});
        if let Some(benefit) = &self.benefit_id {
            body["benefit_id"] = json!(benefit);
        }
        let url = format!(
            "{}/v1/customer-portal/license-keys/validate",
            self.api.trim_end_matches('/')
        );
        let mut response = agent
            .post(url)
            .send_json(&body)
            .map_err(|e| error("pro_offline", format!("Couldn't reach Polar: {e}")))?;
        let status = response.status().as_u16();
        match status {
            200 => {
                let value: Value = response.body_mut().read_json().map_err(|e| {
                    error("pro_offline", format!("Polar's answer was unreadable: {e}"))
                })?;
                // A granted license is bound to the key it was granted for.
                Ok(match interpret(&value, self.benefit_id.as_deref(), now) {
                    Check::Granted(mut license) => {
                        license.key_digest = Some(key_digest(key));
                        Check::Granted(license)
                    }
                    refused => refused,
                })
            }
            404 => Ok(Check::Refused(
                "This key isn't active: it may have been cancelled, refunded or mistyped.",
            )),
            400 | 422 => Ok(Check::Refused(
                "That doesn't look like a Salience Pro key. Copy it from your Polar receipt email.",
            )),
            _ => Err(error(
                "pro_offline",
                format!(
                    "Polar couldn't check the key right now ({status}). Try again in a minute."
                ),
            )),
        }
    }
}

/// What happens to the memory step of one Talk turn.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Save {
    /// Remember as usual; Backfill fires on the save.
    Save,
    /// The person chose off the record.
    OffRecord,
    /// Free's 25 memories and its 5 moments are used: every save waits for Pro, whole.
    Full,
    /// So many saves already wait for Pro (MAX_HELD) that no more can be kept: reply, save nothing.
    Overflow,
    /// Free's 5 moments are used: a save that could bring something back waits for Pro.
    HoldMoments,
    /// Free's 25 memories are used but not its 5 moments: only a save that would bring an older
    /// memory back goes through, so the memory limit never stands between someone and a moment.
    Comebacks,
}

/// Someone whose universe has started but who hasn't had a moment yet keeps talking until their
/// first one, up to this many messages; after that, Free's 50 apply.
pub const FIRST_MOMENT_MESSAGES: u32 = 100;

/// This person's Free message limit: 50, or up to 100 while they wait for their first moment.
pub fn message_limit(counts: &Counts) -> u32 {
    if counts.moments == 0 && counts.memories > 0 {
        FIRST_MOMENT_MESSAGES
    } else {
        FREE_MESSAGES
    }
}

/// The limit Talk shows. Everyone sees Free's 50; the first-moment allowance shows only once
/// someone has used those 50 without a moment, so the counter never jumps to 100 on a first memory.
pub fn shown_message_limit(counts: &Counts, used: u32) -> u32 {
    let limit = message_limit(counts);
    if used < FREE_MESSAGES {
        FREE_MESSAGES.min(limit)
    } else {
        limit
    }
}

pub fn messages_used(limit: u32) -> String {
    format!(
        "You've used your {limit} free messages. Unlock Salience Pro to keep talking. Everything you've saved stays yours."
    )
}

/// The gate before a Talk turn: refuses before the AI is called, or says how the save goes.
/// `pending` are turns already let through and still running.
pub fn gate_turn(
    tier: Tier,
    usage: &Usage,
    pending: u32,
    counts: &Counts,
    remember: bool,
) -> Result<Save, OwnerError> {
    if tier == Tier::Pro {
        return Ok(if remember {
            Save::Save
        } else {
            Save::OffRecord
        });
    }
    let limit = message_limit(counts);
    if usage.messages.saturating_add(pending) >= limit {
        return Err(error("free_limit_messages", messages_used(limit)));
    }
    Ok(if !remember {
        Save::OffRecord
    } else if usage.held.len() >= MAX_HELD {
        Save::Overflow
    } else if counts.memories >= FREE_MEMORIES {
        if counts.moments < FREE_MOMENTS {
            Save::Comebacks
        } else {
            Save::Full
        }
    } else if counts.moments >= FREE_MOMENTS {
        Save::HoldMoments
    } else {
        Save::Save
    })
}

/// A save Backfill could act on (vestige 5.0.1 tools/backfill.rs): it names a personal attribute
/// and someone or something the store already holds (`known`).
pub fn could_bring_back(tags: &[String], known: impl Fn(&str) -> bool) -> bool {
    tags.iter()
        .any(|t| ATTRIBUTE.iter().any(|p| t.starts_with(p)))
        && tags
            .iter()
            .any(|t| IDENTITY.iter().any(|p| t.starts_with(p)) && known(t))
}

/// Which reviewed imports are saved now and which wait for Pro, oldest first either way.
#[derive(Debug, Default, PartialEq)]
pub struct ImportSplit {
    pub now: Vec<Draft>,
    pub held: Vec<Draft>,
}

pub fn gate_import(tier: Tier, counts: &Counts, drafts: Vec<Draft>) -> ImportSplit {
    let mut intents = HashSet::new();
    let drafts: Vec<Draft> = crate::import::chronological(&drafts)
        .into_iter()
        .filter(|draft| intents.insert(crate::import::intent_id(draft)))
        .collect();
    if tier == Tier::Pro {
        return ImportSplit {
            now: drafts,
            held: Vec::new(),
        };
    }
    let slots = FREE_MEMORIES.saturating_sub(counts.memories) as usize;
    let moments_used = counts.moments >= FREE_MOMENTS;
    let mut split = ImportSplit::default();
    for draft in crate::import::chronological(&drafts) {
        // Imports are checked without a store lookup: any attribute plus identity waits.
        if split.now.len() < slots && !(moments_used && could_bring_back(&draft.tags, |_| true)) {
            split.now.push(draft);
        } else {
            split.held.push(draft);
        }
    }
    split
}

/// What the app shows about Free and Pro.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub tier: Tier,
    pub messages_used: u32,
    pub messages_limit: u32,
    pub memories: u64,
    pub memories_limit: u64,
    pub moments: u64,
    pub moments_limit: u64,
    pub held: usize,
    pub held_imports: usize,
    pub pro_available: bool,
    pub display_key: Option<String>,
    pub email: Option<String>,
    /// While on Pro: when it stops if Polar can't be reached first.
    pub lease_ends_ms: Option<i64>,
}

pub fn status(
    tier: Tier,
    usage: &Usage,
    counts: &Counts,
    license: Option<&License>,
    pro_available: bool,
) -> Status {
    let pro = license.filter(|_| tier == Tier::Pro);
    Status {
        tier,
        messages_used: usage.messages,
        messages_limit: shown_message_limit(counts, usage.messages),
        memories: counts.memories,
        memories_limit: FREE_MEMORIES,
        moments: counts.moments,
        moments_limit: FREE_MOMENTS,
        held: usage.held.len(),
        held_imports: usage.held_imports.len(),
        pro_available,
        display_key: pro.and_then(|l| l.display_key.clone()),
        email: pro.and_then(|l| l.email.clone()),
        lease_ends_ms: pro.map(License::lease_ends),
    }
}

/// Reads the Pro key from where the app keeps it (the Keychain).
#[derive(Clone)]
pub struct KeyReader(pub Arc<dyn Fn() -> Option<String> + Send + Sync>);

impl std::fmt::Debug for KeyReader {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("KeyReader")
    }
}

/// This Mac's Free and Pro bookkeeping: the app's commands and the tests run the same code.
#[derive(Clone, Debug)]
pub struct Meter {
    /// The app's own settings folder, beside `ai.json`.
    pub dir: PathBuf,
    /// Free turns let through and still running, so two at once can't both take the last reply.
    pending: Arc<Mutex<u32>>,
    /// Where the Pro key is read from, when the license must sit beside its key.
    key: Option<KeyReader>,
}

impl Meter {
    pub fn new(dir: PathBuf) -> Self {
        Self {
            dir,
            pending: Arc::default(),
            key: None,
        }
    }

    /// Pro also needs the key it was granted for, read by `read`: a license file written or copied
    /// by hand unlocks nothing on its own.
    pub fn with_key(mut self, read: impl Fn() -> Option<String> + Send + Sync + 'static) -> Self {
        self.key = Some(KeyReader(Arc::new(read)));
        self
    }

    /// The license, while the key it was granted for is still where the app keeps it. One from
    /// before keys were bound needs any key there, and is checked with Polar right away.
    pub fn license(&self) -> Option<License> {
        let license = License::load(&self.dir)?;
        let Some(KeyReader(read)) = &self.key else {
            return Some(license);
        };
        let key = read()?;
        match &license.key_digest {
            Some(digest) if *digest != key_digest(&key) => None,
            _ => Some(license),
        }
    }

    pub fn tier(&self) -> Tier {
        tier(self.license().as_ref(), now_ms())
    }

    fn usage(&self, counts: &Counts) -> Usage {
        Usage::load(&self.dir, counts.talk_saves.min(u64::from(u32::MAX)) as u32)
    }

    /// The gate before a Talk turn. Pro needs no counting; Free reads its counts from the store.
    pub fn begin_turn(&self, owner: &Owner, remember: bool) -> Result<(Tier, Save), OwnerError> {
        let tier = self.tier();
        if tier == Tier::Pro {
            return Ok((
                tier,
                if remember {
                    Save::Save
                } else {
                    Save::OffRecord
                },
            ));
        }
        let counts = Counts::read(owner)?;
        let mut pending = self
            .pending
            .lock()
            .map_err(|_| error("usage_unavailable", "Usage is unavailable"))?;
        let usage = self.usage(&counts);
        // A new or reset usage file starts from what the store proves; keep that before counting,
        // so the first reply adds to it instead of starting again from zero.
        if !self.dir.join(USAGE_FILE).exists() {
            let _ = usage.save(&self.dir);
        }
        let save = gate_turn(tier, &usage, *pending, &counts, remember)?;
        *pending += 1;
        Ok((tier, save))
    }

    /// After a turn: a Free reply counts once it was written, and a held save is kept for Pro.
    pub fn end_turn(&self, tier: Tier, turn: &Result<crate::companion::Turn, OwnerError>) {
        let Ok(mut pending) = self.pending.lock() else {
            return;
        };
        if tier == Tier::Free {
            *pending = pending.saturating_sub(1);
        }
        let Ok(turn) = turn else { return };
        if tier == Tier::Pro && turn.held.is_none() {
            return;
        }
        let mut usage = Usage::load(&self.dir, 0);
        if tier == Tier::Free {
            usage.messages = usage.messages.saturating_add(1);
        }
        usage.held.extend(turn.held.clone());
        if let Err(e) = usage.save(&self.dir) {
            eprintln!("vestige: could not save usage: {e}");
        }
    }

    /// What the app shows. On Pro nothing is counted.
    pub fn status(&self, owner: &Owner, pro_available: bool) -> Result<Status, OwnerError> {
        let license = self.license();
        let tier = tier(license.as_ref(), now_ms());
        let counts = if tier == Tier::Free {
            Counts::read(owner)?
        } else {
            Counts::default()
        };
        Ok(status(
            tier,
            &self.usage(&counts),
            &counts,
            license.as_ref(),
            pro_available,
        ))
    }

    /// Which reviewed imports are saved now; the rest are kept here for Pro.
    pub fn split_import(
        &self,
        owner: &Owner,
        drafts: Vec<Draft>,
    ) -> Result<ImportSplit, OwnerError> {
        let _pending = self
            .pending
            .lock()
            .map_err(|_| error("usage_unavailable", "The memory counter is busy"))?;
        let tier = self.tier();
        if tier == Tier::Pro {
            return Ok(gate_import(tier, &Counts::default(), drafts));
        }
        let split = gate_import(tier, &Counts::read(owner)?, drafts);
        if !split.held.is_empty() {
            let mut usage = Usage::load(&self.dir, 0);
            let mut intents: HashSet<String> = usage
                .held_imports
                .iter()
                .map(crate::import::intent_id)
                .collect();
            usage.held_imports.extend(
                split
                    .held
                    .iter()
                    .filter(|draft| intents.insert(crate::import::intent_id(draft)))
                    .cloned(),
            );
            usage.save(&self.dir).map_err(|e| {
                error(
                    "usage_unavailable",
                    format!("Couldn't keep the memories waiting for Pro: {e}"),
                )
            })?;
        }
        Ok(split)
    }

    /// Asks Polar about the saved key again. Granted refreshes the lease; a clear no returns this
    /// Mac to Free (every memory stays); not reaching Polar keeps the lease running.
    pub fn refresh(&self, polar: &Polar, key: Option<&str>) -> Result<Tier, OwnerError> {
        let Some(key) = key else {
            return Ok(self.tier());
        };
        let saved = match polar.check(key, now_ms())? {
            Check::Granted(license) => license.save(&self.dir),
            Check::Refused(_) => License::clear(&self.dir),
        };
        saved.map_err(|e| {
            error(
                "usage_unavailable",
                format!("Couldn't update Pro on this Mac: {e}"),
            )
        })?;
        Ok(self.tier())
    }

    /// Keeps a license Polar just granted, then brings home everything that waited for Pro.
    pub fn unlock(
        &self,
        owner: &Owner,
        license: &License,
        today: &str,
    ) -> Result<Released, OwnerError> {
        self.unlock_with_health(owner, license, today, true)
    }

    pub fn unlock_with_health(
        &self,
        owner: &Owner,
        license: &License,
        today: &str,
        health_allowed: bool,
    ) -> Result<Released, OwnerError> {
        let _pending = self
            .pending
            .lock()
            .map_err(|_| error("usage_unavailable", "The memory counter is busy"))?;
        license.save(&self.dir).map_err(|e| {
            error(
                "usage_unavailable",
                format!("Couldn't save Pro on this Mac: {e}"),
            )
        })?;
        let mut usage = Usage::load(&self.dir, 0);
        let released = release_with_health(owner, &mut usage, today, health_allowed);
        usage.save(&self.dir).map_err(|e| {
            error(
                "usage_unavailable",
                format!("Couldn't update what was waiting: {e}"),
            )
        })?;
        Ok(released)
    }
}

/// What came home when Pro unlocked.
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Released {
    pub saved: Vec<String>,
    /// The saves that came home, for Stara to file after the unlock.
    #[serde(skip)]
    pub filed: Vec<crate::companion::Saved>,
    pub imported: usize,
    pub still_held: usize,
}

/// Saves everything that waited for Pro, oldest first, through the owner's gate like any save, so
/// Backfill fires on each one now. Anything the owner doesn't take stays held for next time.
pub fn release(owner: &Owner, usage: &mut Usage, today: &str) -> Released {
    release_with_health(owner, usage, today, true)
}

pub fn release_with_health(
    owner: &Owner,
    usage: &mut Usage,
    today: &str,
    health_allowed: bool,
) -> Released {
    let mut out = Released::default();
    let mut kept = Vec::new();
    for held in std::mem::take(&mut usage.held) {
        if !health_allowed
            && held
                .tags
                .iter()
                .any(|tag| crate::companion::HEALTH.iter().any(|p| tag.starts_with(p)))
        {
            kept.push(held);
            continue;
        }
        // Saved the way Talk saves: its situations, its own RSB handle and the companion tag.
        let tags =
            crate::companion::save_tags(&held.memory, &held.tags, &held.situations, &held.index);
        match owner.ingest(&held.memory, &held.kind, &tags) {
            Ok(v) if v["nodeId"].as_str().is_some() => {
                let id = v["nodeId"].as_str().unwrap_or_default().to_string();
                out.filed.push(crate::companion::Saved {
                    id: id.clone(),
                    memory: held.memory.clone(),
                    tags: held.tags.clone(),
                });
                out.saved.push(id);
            }
            _ => kept.push(held),
        }
    }
    usage.held = kept;
    let drafts = std::mem::take(&mut usage.held_imports);
    if !drafts.is_empty() {
        let mut waiting = Vec::new();
        let allowed: Vec<Draft> = drafts
            .into_iter()
            .filter_map(|draft| {
                if !health_allowed && crate::import::has_health(&draft) {
                    waiting.push(draft);
                    None
                } else {
                    Some(draft)
                }
            })
            .collect();
        for chunk in allowed.chunks(200) {
            match crate::import::save(owner, chunk, today) {
                Ok(saved) => {
                    out.imported += saved.saved + saved.kept;
                    waiting.extend(crate::import::retry_drafts(chunk, &saved));
                }
                Err(_) => waiting.extend_from_slice(chunk),
            }
        }
        usage.held_imports = waiting;
    }
    out.still_held = usage.held.len() + usage.held_imports.len();
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const DAY: i64 = 24 * 3600 * 1000;

    #[test]
    fn pro_release_retains_failed_imports_and_withheld_health_details() {
        let health = draft("health", &["person:Maya", "allergy:peanut"], "2020-01-01");
        let first = draft("first", &["person:Rosa"], "2021-01-01");
        let failed = draft("failed", &["person:Tessa"], "2022-01-01");
        let mut usage = Usage {
            held_imports: vec![health.clone(), first, failed.clone()],
            ..Usage::default()
        };
        let (owner, server) = crate::import::tests::serving(vec![(
            200,
            json!({"results":[
                {"index":0,"status":"ok","decision":"create","nodeId":"mem-0000000000000001"},
                {"index":1,"status":"rejected","reason":"retry later"}
            ]}),
        )]);
        let released = release_with_health(&owner, &mut usage, "2026-11-05", false);
        server.join().unwrap();
        assert_eq!(released.imported, 1);
        assert_eq!(released.still_held, 2);
        assert_eq!(usage.held_imports, vec![health, failed]);
    }

    #[test]
    fn repeating_a_reviewed_draft_does_not_consume_extra_free_slots() {
        let one = draft("same", &["person:Rosa"], "2021-01-01");
        let split = gate_import(Tier::Free, &counts(24, 0), vec![one.clone(), one]);
        assert_eq!(split.now.len(), 1);
        assert!(split.held.is_empty());
    }

    fn counts(memories: u64, moments: u64) -> Counts {
        Counts {
            memories,
            talk_saves: memories,
            moments,
        }
    }

    fn used(messages: u32) -> Usage {
        Usage {
            messages,
            ..Usage::default()
        }
    }

    fn draft(key: &str, tags: &[&str], date: &str) -> Draft {
        Draft {
            key: key.into(),
            memory: format!("memory {key}"),
            kind: "fact".into(),
            tags: tags.iter().map(|t| t.to_string()).collect(),
            date: Some(date.into()),
            source: "ChatGPT".into(),
        }
    }

    fn granted(at: i64) -> License {
        License {
            status: "granted".into(),
            validated_at_ms: at,
            benefit_id: Some("b".into()),
            display_key: Some("****-ABCD".into()),
            email: None,
            key_digest: Some(key_digest("SALIENCE-TEST-KEY")),
        }
    }

    fn scratch(name: &str) -> std::path::PathBuf {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../.test-tmp")
            .join(format!("plan-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn the_fiftieth_reply_is_the_last_free_one() {
        let c = counts(0, 0);
        assert_eq!(
            gate_turn(Tier::Free, &used(49), 0, &c, true),
            Ok(Save::Save)
        );
        let refused = gate_turn(Tier::Free, &used(50), 0, &c, true).unwrap_err();
        assert_eq!(refused.code, "free_limit_messages");
        assert!(gate_turn(Tier::Free, &used(51), 0, &c, false).is_err());
        // A turn still running holds its place, so two at once can't both take the last one.
        assert!(gate_turn(Tier::Free, &used(49), 1, &c, true).is_err());
        assert_eq!(
            gate_turn(Tier::Pro, &used(500), 3, &c, true),
            Ok(Save::Save)
        );
    }

    #[test]
    fn free_shows_fifty_until_the_first_moment_allowance_is_actually_in_use() {
        // A first memory, no moment yet: the counter still reads 50, as the listing says.
        assert_eq!(shown_message_limit(&counts(1, 0), 1), 50);
        assert_eq!(shown_message_limit(&counts(12, 0), 49), 50);
        // Fifty used and nothing has come back yet: the allowance shows, up to 100.
        assert_eq!(shown_message_limit(&counts(12, 0), 50), 100);
        // After the first moment, and with nothing remembered, Free's 50 is what shows.
        assert_eq!(shown_message_limit(&counts(12, 1), 10), 50);
        assert_eq!(shown_message_limit(&counts(12, 1), 60), 50);
        assert_eq!(shown_message_limit(&counts(0, 0), 50), 50);
    }

    #[test]
    fn someone_waiting_for_their_first_moment_keeps_talking_up_to_a_hundred() {
        // A universe has started but nothing has come back yet: 50 isn't the end.
        assert_eq!(message_limit(&counts(12, 0)), 100);
        assert_eq!(
            gate_turn(Tier::Free, &used(50), 0, &counts(12, 0), true),
            Ok(Save::Save)
        );
        assert_eq!(
            gate_turn(Tier::Free, &used(99), 0, &counts(12, 0), true),
            Ok(Save::Save)
        );
        let refused = gate_turn(Tier::Free, &used(100), 0, &counts(12, 0), true).unwrap_err();
        assert_eq!(refused.code, "free_limit_messages");
        assert!(refused.message.contains("100"));
        // The first moment has come: Free's 50 apply again.
        assert_eq!(message_limit(&counts(12, 1)), 50);
        assert!(gate_turn(Tier::Free, &used(60), 0, &counts(12, 1), true).is_err());
        // Nothing remembered at all: 50 is the limit.
        assert!(gate_turn(Tier::Free, &used(50), 0, &counts(0, 0), true).is_err());
    }

    #[test]
    fn the_twenty_fifth_memory_is_the_last_free_save() {
        assert_eq!(
            gate_turn(Tier::Free, &used(0), 0, &counts(24, 0), true),
            Ok(Save::Save)
        );
        // Past 25, only a save that would bring something back goes through, until 5 moments.
        assert_eq!(
            gate_turn(Tier::Free, &used(0), 0, &counts(25, 0), true),
            Ok(Save::Comebacks)
        );
        assert_eq!(
            gate_turn(Tier::Free, &used(0), 0, &counts(30, 4), true),
            Ok(Save::Comebacks)
        );
        assert_eq!(
            gate_turn(Tier::Free, &used(0), 0, &counts(30, 5), true),
            Ok(Save::Full)
        );
        assert_eq!(
            gate_turn(Tier::Free, &used(0), 0, &counts(26, 9), true),
            Ok(Save::Full)
        );
        assert_eq!(
            gate_turn(Tier::Pro, &used(0), 0, &counts(9000, 90), true),
            Ok(Save::Save)
        );
        // Off the record always stays off the record.
        assert_eq!(
            gate_turn(Tier::Free, &used(0), 0, &counts(25, 0), false),
            Ok(Save::OffRecord)
        );
        assert_eq!(
            gate_turn(Tier::Pro, &used(0), 0, &counts(0, 0), false),
            Ok(Save::OffRecord)
        );
    }

    #[test]
    fn after_five_moments_a_save_that_could_bring_something_back_waits() {
        assert_eq!(
            gate_turn(Tier::Free, &used(0), 0, &counts(10, 4), true),
            Ok(Save::Save)
        );
        assert_eq!(
            gate_turn(Tier::Free, &used(0), 0, &counts(10, 5), true),
            Ok(Save::HoldMoments)
        );
        assert_eq!(
            gate_turn(Tier::Free, &used(0), 0, &counts(10, 6), true),
            Ok(Save::HoldMoments)
        );
        let tags = |t: &[&str]| t.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let known = |t: &str| t == "person:Maya";
        assert!(could_bring_back(
            &tags(&["person:Maya", "allergy:peanuts"]),
            known
        ));
        // Someone the store has never heard of can't bring anything back.
        assert!(!could_bring_back(
            &tags(&["person:Zed", "allergy:peanuts"]),
            known
        ));
        // A plain event names no personal attribute, so Backfill has nothing to act on.
        assert!(!could_bring_back(
            &tags(&["person:Maya", "place:Gjelina"]),
            known
        ));
        assert!(!could_bring_back(&tags(&[]), known));
    }

    #[test]
    fn imports_fill_the_free_slots_oldest_first_and_the_rest_wait() {
        let drafts = vec![
            draft("c", &["person:Leo"], "2024-03-01"),
            draft("a", &["person:Maya"], "2019-01-01"),
            draft("b", &["person:Noah"], "2021-06-01"),
        ];
        let split = gate_import(Tier::Free, &counts(23, 0), drafts.clone());
        assert_eq!(
            split.now.iter().map(|d| d.key.as_str()).collect::<Vec<_>>(),
            ["a", "b"]
        );
        assert_eq!(
            split
                .held
                .iter()
                .map(|d| d.key.as_str())
                .collect::<Vec<_>>(),
            ["c"]
        );
        assert_eq!(
            gate_import(Tier::Pro, &counts(23, 9), drafts.clone())
                .now
                .len(),
            3
        );
        // Moments used up: an import that could bring something back waits too.
        let mixed = vec![
            draft("x", &["person:Maya", "allergy:peanuts"], "2020-01-01"),
            draft("y", &["person:Maya"], "2020-02-01"),
        ];
        let split = gate_import(Tier::Free, &counts(0, 5), mixed);
        assert_eq!(
            split.now.iter().map(|d| d.key.as_str()).collect::<Vec<_>>(),
            ["y"]
        );
        assert_eq!(
            split
                .held
                .iter()
                .map(|d| d.key.as_str())
                .collect::<Vec<_>>(),
            ["x"]
        );
    }

    #[test]
    fn moments_count_each_companion_save_once_and_ignore_undos_and_other_ais() {
        let ids: HashSet<String> = ["mem-a", "mem-b"].iter().map(|s| s.to_string()).collect();
        let row = |trigger: &str, old: f64, new: f64, undo: Option<&str>| {
            json!({"trigger_id": trigger, "memory_id": "mem-old", "old_score": old,
                   "new_score": new, "undo_of": undo})
        };
        let rows = vec![
            row("mem-a", 2.0, 3.0, None),
            row("mem-a", 1.0, 2.0, None),
            row("mem-b", 2.0, 3.0, None),
            row("mem-b", 3.0, 2.0, Some("eff-1")),
            row("mem-claude", 2.0, 3.0, None),
            row("mem-c", 3.0, 2.0, None),
        ];
        assert_eq!(moments(&rows, &ids), 2);
        assert_eq!(moments(&[], &ids), 0);
    }

    #[test]
    fn usage_survives_missing_corrupt_and_older_files() {
        let dir = scratch("usage");
        // Missing: starts from what the store proves.
        assert_eq!(Usage::load(&dir, 7).messages, 7);
        let mut usage = Usage::load(&dir, 0);
        usage.messages = 12;
        usage.held.push(HeldSave {
            memory: "Maya is allergic to peanuts.".into(),
            kind: "fact".into(),
            tags: vec!["person:Maya".into(), "allergy:peanuts".into()],
            at_ms: 1,
            situations: vec!["dinner-out".into()],
            limit: "moments".into(),
            index: vec!["facts-of:Maya".into()],
        });
        usage.save(&dir).unwrap();
        // A saved file keeps its count even when the store would allow less or more.
        let back = Usage::load(&dir, 3);
        assert_eq!(back.messages, 12);
        assert_eq!(back.held.len(), 1);
        assert_eq!(back.version, 1);
        // An older file without a version reads as version 1.
        std::fs::write(dir.join(USAGE_FILE), br#"{"messages": 4}"#).unwrap();
        let old = Usage::load(&dir, 0);
        assert_eq!((old.messages, old.version, old.held.len()), (4, 1, 0));
        // A corrupt file is set aside, never deleted, and counting restarts from the store.
        std::fs::write(dir.join(USAGE_FILE), b"{not json").unwrap();
        assert_eq!(Usage::load(&dir, 9).messages, 9);
        let aside = std::fs::read_dir(&dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| {
                e.file_name()
                    .to_string_lossy()
                    .starts_with("usage.json.corrupt-")
            })
            .count();
        assert_eq!(aside, 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn pro_lasts_a_week_offline_and_never_survives_a_clock_set_back() {
        let at = 1_800_000_000_000;
        let l = granted(at);
        assert!(l.active(at));
        assert!(l.active(at + 7 * DAY));
        assert!(!l.active(at + 7 * DAY + 1));
        // A day of drift is tolerated; a clock set back further waits for a fresh check.
        assert!(l.active(at - DAY / 2));
        assert!(!l.active(at - 2 * DAY));
        assert!(l.due(at - 1));
        assert!(!l.due(at + RECHECK_MS - 1));
        assert!(l.due(at + RECHECK_MS));
        assert_eq!(tier(Some(&l), at + DAY), Tier::Pro);
        assert_eq!(tier(Some(&l), at + 8 * DAY), Tier::Free);
        assert_eq!(tier(None, at), Tier::Free);
        let revoked = License {
            status: "revoked".into(),
            ..granted(at)
        };
        assert_eq!(tier(Some(&revoked), at), Tier::Free);
    }

    #[test]
    fn pro_unlocks_only_beside_the_key_it_was_granted_for() {
        let dir = scratch("bound-license");
        let now = now_ms();
        granted(now).save(&dir).unwrap();
        let with = |key: Option<&'static str>| {
            Meter::new(dir.clone()).with_key(move || key.map(str::to_string))
        };
        assert_eq!(with(Some("SALIENCE-TEST-KEY")).tier(), Tier::Pro);
        assert_eq!(
            with(Some(" SALIENCE-TEST-KEY ")).tier(),
            Tier::Pro,
            "spaces around a pasted key"
        );
        assert_eq!(
            with(Some("SALIENCE-OTHER-KEY")).tier(),
            Tier::Free,
            "another key"
        );
        assert_eq!(
            with(None).tier(),
            Tier::Free,
            "a license file alone unlocks nothing"
        );
        // A license from before keys were bound: Pro beside any key until the next check, which is due now.
        let older = License {
            key_digest: None,
            ..granted(now)
        };
        older.save(&dir).unwrap();
        assert_eq!(with(Some("SALIENCE-ANY")).tier(), Tier::Pro);
        assert!(older.due(now), "checked with Polar right away");
        assert_eq!(with(None).tier(), Tier::Free);
        assert_eq!(key_digest("abc").len(), 64);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn license_file_round_trips_and_clears() {
        let dir = scratch("license");
        assert_eq!(License::load(&dir), None);
        granted(5).save(&dir).unwrap();
        assert_eq!(License::load(&dir), Some(granted(5)));
        License::clear(&dir).unwrap();
        License::clear(&dir).unwrap();
        assert_eq!(License::load(&dir), None);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn only_a_granted_key_for_this_product_unlocks() {
        let ok = json!({"status": "granted", "benefit_id": "pro", "display_key": "****-1234",
                        "customer": {"email": "a@example.com"}});
        let Check::Granted(l) = interpret(&ok, Some("pro"), 77) else {
            panic!("a granted key for this product must unlock")
        };
        assert_eq!(
            (l.validated_at_ms, l.email.as_deref()),
            (77, Some("a@example.com"))
        );
        assert!(matches!(
            interpret(&ok, Some("other"), 1),
            Check::Refused(_)
        ));
        assert!(matches!(
            interpret(
                &json!({"status": "revoked", "benefit_id": "pro"}),
                Some("pro"),
                1
            ),
            Check::Refused(_)
        ));
        assert!(matches!(interpret(&json!({}), None, 1), Check::Refused(_)));
    }

    #[test]
    fn sandbox_ids_never_meet_the_production_endpoint() {
        assert!(is_sandbox(POLAR_SANDBOX_API));
        assert!(!is_sandbox(POLAR_API));
        assert!(is_sandbox("https://sandbox.polar.sh/checkout/polar_c_x"));
        assert!(is_sandbox(
            "https://sandbox-api.polar.sh/v1/checkout-links/polar_cl_x/redirect"
        ));
        assert!(!is_sandbox("https://buy.polar.sh/polar_cl_x"));
        assert!(!is_sandbox("https://polar.sh/sandbox-shop/products"));
        assert!(same_environment(
            POLAR_SANDBOX_API,
            "https://sandbox-api.polar.sh/v1/checkout-links/polar_cl_x/redirect"
        ));
        assert!(same_environment(
            POLAR_API,
            "https://buy.polar.sh/polar_cl_x"
        ));
        assert!(!same_environment(
            POLAR_API,
            "https://sandbox-api.polar.sh/v1/checkout-links/polar_cl_x/redirect"
        ));
        assert!(!same_environment(
            POLAR_SANDBOX_API,
            "https://buy.polar.sh/polar_cl_x"
        ));
    }

    #[test]
    fn keys_are_checked_for_shape_before_anything_is_sent() {
        assert!(key_shape("ABCD-1234-EFGH-5678").is_ok());
        assert!(key_shape("  ABCD-1234-EFGH-5678\n").is_ok());
        let long = "A".repeat(129);
        for bad in [
            "",
            "short",
            "has space in it",
            "https://evil.example/x",
            "ABCD/../1234",
            long.as_str(),
        ] {
            assert!(key_shape(bad).is_err(), "accepted {bad:?}");
        }
        let unconfigured = Polar {
            api: POLAR_API.into(),
            organization_id: String::new(),
            benefit_id: None,
        };
        assert_eq!(
            unconfigured
                .check("ABCD-1234-EFGH-5678", 1)
                .unwrap_err()
                .code,
            "pro_unavailable"
        );
    }

    #[test]
    fn status_shows_pro_details_only_on_pro() {
        let l = granted(10);
        let free = status(Tier::Free, &used(3), &counts(4, 1), Some(&l), true);
        assert_eq!((free.display_key, free.lease_ends_ms), (None, None));
        let pro = status(Tier::Pro, &used(3), &counts(4, 1), Some(&l), true);
        assert_eq!(pro.lease_ends_ms, Some(10 + OFFLINE_LEASE_MS));
        assert_eq!(
            (pro.messages_limit, pro.memories_limit, pro.moments_limit),
            (50, 25, 5)
        );
    }
}
