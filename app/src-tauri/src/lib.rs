//! Two read-only hosts, neither with permit authority or a Strata writer.
//! `configure_owner` is the app: it reads the user's running Vestige, and
//! previews Backfill with `dry_run` only. `configure` is the recorded Maya
//! fixture kept for the browser-mode test harness; the native app never uses it.
#[cfg(feature = "native")]
pub mod runtime;
use salience_core::companion::{self, Ai, Line, Provider, Turn};
use salience_core::local_ai;
use salience_core::owner::{Owner, OwnerError};
use salience_core::plan;
use salience_core::{FixtureReader, IdRequest, MemoryDetail, Overview, ReadError, ReceiptView};
use serde_json::{Value, json};

#[tauri::command]
fn dashboard_overview(state: tauri::State<'_, FixtureReader>) -> Overview {
    state.overview()
}

#[tauri::command]
fn memory_get(
    request: IdRequest,
    state: tauri::State<'_, FixtureReader>,
) -> Result<MemoryDetail, ReadError> {
    state.memory(request)
}

#[tauri::command]
fn memory_trace(
    request: IdRequest,
    state: tauri::State<'_, FixtureReader>,
) -> Result<(), ReadError> {
    state.trace(request)
}

#[tauri::command]
fn receipt_get(
    request: IdRequest,
    state: tauri::State<'_, FixtureReader>,
) -> Result<ReceiptView, ReadError> {
    // Return an owned DTO without exposing the store or a mutation interface.
    let value = state.receipt(request)?;
    Ok(ReceiptView {
        schema_version: 1,
        source: "recorded_maya_fixture",
        receipt: value.clone(),
    })
}

pub fn configure<R: tauri::Runtime>(
    builder: tauri::Builder<R>,
    reader: FixtureReader,
) -> tauri::Builder<R> {
    builder
        .manage(reader)
        .invoke_handler(tauri::generate_handler![
            dashboard_overview,
            memory_get,
            memory_trace,
            receipt_get
        ])
}

/// Where the user's own AI key lives (the macOS Keychain in the app).
pub trait KeyStore: Send + Sync {
    fn save(&self, key: &str) -> Result<(), String>;
    fn load(&self) -> Option<String>;
    fn clear(&self) -> Result<(), String>;
    /// One key per provider and address (see `key_account`). Claude keeps the original slot,
    /// so a store that only knows that slot keeps working.
    fn save_for(&self, account: &str, key: &str) -> Result<(), String> {
        if account == CLAUDE_ACCOUNT {
            self.save(key)
        } else {
            Err("Keys for other services can't be saved here".into())
        }
    }
    fn load_for(&self, account: &str) -> Option<String> {
        if account == CLAUDE_ACCOUNT {
            self.load()
        } else {
            None
        }
    }
    fn clear_for(&self, account: &str) -> Result<(), String> {
        if account == CLAUDE_ACCOUNT {
            self.clear()
        } else {
            Ok(())
        }
    }
}

/// The Keychain service for a build: its bundle identifier plus ".ai". The installed app
/// (com.salience.pro) keeps the service it always had; a test or sandbox build gets its own, so it
/// never reads or overwrites the installed app's keys.
pub fn keychain_service(identifier: &str) -> String {
    format!("{identifier}.ai")
}

/// The Keychain slot of the Claude key.
pub const CLAUDE_ACCOUNT: &str = "anthropic";

/// The Keychain slot for a provider: Claude has one, every OpenAI-compatible service gets its own
/// per address (scheme, host and port), and the free model on this Mac never takes a key. A key is
/// only ever sent to the service it was saved for.
pub fn key_account(kind: Provider, url: &str) -> Option<String> {
    match kind {
        Provider::Anthropic => Some(CLAUDE_ACCOUNT.into()),
        Provider::Ollama => None,
        Provider::OpenAi => tauri::Url::parse(url)
            .ok()
            .filter(|u| u.host_str().is_some())
            .map(|u| format!("openai:{}", u.origin().ascii_serialization())),
    }
}

/// The connected owner plus what discovery found, for the setup screen.
pub struct Host {
    pub owner: Owner,
    pub ai: std::sync::RwLock<Ai>,
    pub keys: Box<dyn KeyStore>,
    pub store: std::path::PathBuf,
    pub install: &'static str,
}

#[derive(Debug, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HandleRequest {
    pub id: String,
}

async fn blocking<T: Send + 'static>(
    job: impl FnOnce() -> Result<T, OwnerError> + Send + 'static,
) -> Result<T, OwnerError> {
    tauri::async_runtime::spawn_blocking(job)
        .await
        .map_err(|e| OwnerError {
            code: "internal",
            message: e.to_string(),
        })?
}

/// The person's first name from their Mac account (`id -F`), for the overview's greeting.
/// Windows has no such lookup, so there the welcome simply asks.
fn first_name() -> Option<String> {
    static NAME: std::sync::OnceLock<Option<String>> = std::sync::OnceLock::new();
    NAME.get_or_init(|| {
        if !cfg!(target_os = "macos") {
            return None;
        }
        let out = std::process::Command::new("id").arg("-F").output().ok()?;
        let full = String::from_utf8(out.stdout).ok()?;
        full.split_whitespace()
            .next()
            .filter(|n| n.chars().count() <= 40)
            .map(str::to_string)
    })
    .clone()
}

#[tauri::command]
async fn owner_status(state: tauri::State<'_, Host>) -> Result<Value, OwnerError> {
    let (owner, store, install) = (state.owner.clone(), state.store.clone(), state.install);
    let ai = state.ai.read().map(|a| a.ready()).unwrap_or(false);
    // Which model answers, never the key itself.
    let provider = state
        .ai
        .read()
        .map(|a| json!({"kind": a.provider(), "model": a.model(false), "url": a.url(), "hasKey": a.has_key()}))
        .unwrap_or(Value::Null);
    blocking(move || {
        let health = owner.health();
        let (health, error) = match health {
            Ok(h) => (Some(h), None),
            Err(e) => (None, Some(e)),
        };
        Ok(json!({
            "connected": health.is_some(),
            "health": health,
            "error": error,
            "port": owner.port,
            "dashboard": owner.dashboard_url(),
            "store": store,
            "install": install,
            "ai": ai,
            "provider": provider,
            "name": first_name(),
        }))
    })
    .await
}

#[tauri::command]
async fn memories_recent(state: tauri::State<'_, Host>) -> Result<Value, OwnerError> {
    let owner = state.owner.clone();
    blocking(move || owner.recent(24)).await
}

/// The newest 200 memories, for the Engram Field.
#[tauri::command]
async fn memories_field(state: tauri::State<'_, Host>) -> Result<Value, OwnerError> {
    let owner = state.owner.clone();
    blocking(move || owner.recent(200)).await
}

#[tauri::command]
async fn owner_memory(
    request: HandleRequest,
    state: tauri::State<'_, Host>,
) -> Result<Value, OwnerError> {
    let owner = state.owner.clone();
    blocking(move || owner.memory(&request.id)).await
}

#[tauri::command]
async fn rsb_receipts(state: tauri::State<'_, Host>) -> Result<Value, OwnerError> {
    let owner = state.owner.clone();
    blocking(move || owner.receipts()).await
}

#[tauri::command]
async fn rsb_preview(
    request: HandleRequest,
    state: tauri::State<'_, Host>,
) -> Result<Value, OwnerError> {
    let owner = state.owner.clone();
    blocking(move || owner.preview(&request.id)).await
}

/// Reverses one Backfill change the person chose, by its exact receipt.
#[tauri::command]
async fn rsb_undo(
    request: HandleRequest,
    state: tauri::State<'_, Host>,
) -> Result<Value, OwnerError> {
    let owner = state.owner.clone();
    blocking(move || owner.undo(&request.id)).await
}

#[derive(Debug, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CorrectRequest {
    pub id: String,
    pub content: String,
}

/// Saves the person's correction of one memory; the old version stays in the log.
#[tauri::command]
async fn memory_correct(
    request: CorrectRequest,
    state: tauri::State<'_, Host>,
) -> Result<Value, OwnerError> {
    let owner = state.owner.clone();
    blocking(move || owner.correct(&request.id, &request.content)).await
}

#[derive(Debug, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UntagRequest {
    pub id: String,
    pub tag: String,
}

/// Takes one wrong label off a memory: the same words are saved again without it, and the
/// mislabeled version is hidden from every read (its bytes stay in the log).
#[tauri::command]
async fn memory_untag(
    request: UntagRequest,
    state: tauri::State<'_, Host>,
) -> Result<Value, OwnerError> {
    let owner = state.owner.clone();
    blocking(move || owner.untag(&request.id, &request.tag)).await
}

/// What the person talks about most, across their whole store: tag counts, read-only.
#[tauri::command]
async fn universe_topics(state: tauri::State<'_, Host>) -> Result<Value, OwnerError> {
    let owner = state.owner.clone();
    blocking(move || owner.tag_counts()).await
}

#[derive(Debug, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TagRequest {
    pub tag: String,
}

/// The newest memories that carry one exact tag, for that person's or topic's page. Read-only.
#[tauri::command]
async fn memories_tagged(
    request: TagRequest,
    state: tauri::State<'_, Host>,
) -> Result<Value, OwnerError> {
    let tag = request.tag.trim().to_string();
    if tag.is_empty() || tag.len() > 200 || tag.chars().any(char::is_control) {
        return Err(refused("That is not a tag"));
    }
    let owner = state.owner.clone();
    blocking(move || {
        let mut listing = owner.newest(&tag, 50)?;
        // An imported memory keeps its original moment as validFrom, which the listing leaves out:
        // read it for those, so their place in time is the moment itself, not the import.
        if let Some(list) = listing["memories"].as_array_mut() {
            for m in list.iter_mut().filter(|m| {
                m["tags"]
                    .as_array()
                    .is_some_and(|t| t.iter().any(|t| t == salience_core::import::IMPORTED_TAG))
            }) {
                let Some(id) = m["id"].as_str().map(str::to_string) else {
                    continue;
                };
                if let Ok(full) = owner.memory(&id) {
                    m["validFrom"] = full["validFrom"].clone();
                }
            }
        }
        Ok(listing)
    })
    .await
}

#[derive(Debug, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ImportProposeRequest {
    pub passages: Vec<salience_core::import::Passage>,
    pub today: String,
}

/// Bring your memories home, step one: the chosen AI proposes memories from
/// passages parsed on this Mac. Nothing is saved until the person keeps them.
#[tauri::command]
async fn import_propose<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    request: ImportProposeRequest,
    state: tauri::State<'_, Host>,
) -> Result<Vec<salience_core::import::Draft>, OwnerError> {
    use tauri::Manager;
    if app
        .try_state::<SettingsDir>()
        .is_some_and(|dir| !adult_confirmed(&dir.0))
    {
        return Err(OwnerError {
            code: "age_unconfirmed",
            message: "Confirm you are 18 or older before importing memories.".into(),
        });
    }
    let owner = state.owner.clone();
    let ai = state
        .ai
        .read()
        .map_err(|_| refused("AI settings are unavailable"))?
        .clone();
    blocking(move || {
        let known = salience_core::import::known_tags(&owner);
        salience_core::import::propose(&ai, &request.passages, &known, &request.today)
    })
    .await
}

#[derive(Debug, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ImportSaveRequest {
    pub drafts: Vec<salience_core::import::Draft>,
    pub today: String,
}

/// What an import saved now, and how many reviewed memories wait for Pro.
#[derive(Debug, serde::Serialize)]
pub struct ImportResult {
    #[serde(flatten)]
    pub saved: salience_core::import::Saved,
    pub held: usize,
}

/// Step two: save the memories the person kept, oldest first, with their original moments. On
/// Free, the remaining memory slots fill first and the rest wait for Pro, kept, never dropped.
#[tauri::command]
async fn import_save<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    request: ImportSaveRequest,
    state: tauri::State<'_, Host>,
) -> Result<ImportResult, OwnerError> {
    use tauri::Manager;
    let owner = state.owner.clone();
    let plan = app.try_state::<PlanState>().map(|s| s.inner().clone());
    let settings = app.try_state::<SettingsDir>().map(|dir| dir.0.clone());
    if settings.as_deref().is_some_and(|dir| !adult_confirmed(dir)) {
        return Err(OwnerError {
            code: "age_unconfirmed",
            message: "Confirm you are 18 or older before importing memories.".into(),
        });
    }
    let health_allowed = settings
        .as_deref()
        .is_none_or(|dir| health_consent(dir) == Some(true));
    blocking(move || {
        let checked = salience_core::import::checked(&request.drafts, &request.today)?;
        let (drafts, excluded) = salience_core::import::consented(checked, health_allowed);
        let split = match &plan {
            Some(plan) => plan.meter.split_import(&owner, drafts)?,
            None => plan::ImportSplit {
                now: drafts,
                held: Vec::new(),
            },
        };
        let mut saved = if split.now.is_empty() {
            salience_core::import::Saved::default()
        } else {
            salience_core::import::save(&owner, &split.now, &request.today)?
        };
        saved.failed.extend(excluded);
        Ok(ImportResult {
            saved,
            held: split.held.len(),
        })
    })
    .await
}

#[derive(Debug, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TurnRequest {
    pub message: String,
    pub history: Vec<Line>,
    pub today: String,
    #[serde(default)]
    pub deep: bool,
    /// Off the record: false saves nothing from this message.
    #[serde(default = "yes")]
    pub remember: bool,
    /// The companion's name (Stara unless the person renamed her).
    #[serde(default)]
    pub companion: Option<String>,
    /// What the person asked to be called.
    #[serde(default)]
    pub user: Option<String>,
    /// How the companion should sound (warm, calm, playful, direct), from Settings.
    #[serde(default)]
    pub tone: Option<String>,
    /// Reply length (short, balanced, detailed), from Settings.
    #[serde(default)]
    pub length: Option<String>,
    /// Topics never to raise first, from Settings.
    #[serde(default)]
    pub avoid: Vec<String>,
}

fn yes() -> bool {
    true
}

/// The turn: remember, let Backfill raise what matters, reply from it. On Free the gate runs first,
/// so a refused turn never reaches the AI and a held save never reaches the owner. After Stara has
/// answered, she files what was saved for later in the background, and no filing ever runs ahead
/// of a turn, so the thinking costs nothing.
#[tauri::command]
async fn companion_turn<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    request: TurnRequest,
    state: tauri::State<'_, Host>,
) -> Result<Turn, OwnerError> {
    use tauri::Manager;
    let owner = state.owner.clone();
    let ai = state
        .ai
        .read()
        .map_err(|_| refused("AI settings are unavailable"))?
        .clone();
    let plan = app.try_state::<PlanState>().map(|s| s.inner().clone());
    // The person's own choices on this Mac. A test host keeps no settings and is treated as adult
    // with health details allowed.
    let settings = app.try_state::<SettingsDir>().map(|d| d.0.clone());
    let adult = settings.as_deref().is_none_or(adult_confirmed);
    let health = settings
        .as_deref()
        .map(|dir| health_consent(dir) == Some(true));
    let filer = app
        .try_state::<std::sync::Arc<companion::Filer>>()
        .map(|f| f.inner().clone());
    let live = filer.as_ref().map(|f| f.turn());
    blocking(move || {
        // Held until the turn is done, after its save is queued for filing.
        let _live = live;
        let TurnRequest {
            message,
            history,
            today,
            deep,
            remember,
            companion,
            user,
            tone,
            length,
            avoid,
        } = request;
        let persona = companion::Persona {
            companion,
            user,
            tone,
            length,
            avoid,
            health,
        };
        // Vestige Companion is for adults. A message that shows risk is still answered with
        // support first, whoever sent it.
        if !adult {
            return companion::support_turn(&ai, &history, &message, &today, deep, &persona)
                .ok_or_else(|| OwnerError {
                    code: "age_unconfirmed",
                    message: "Vestige Companion is for adults 18 and older. Confirm your age to start talking.".into(),
                });
        }
        let turn = match plan {
            None => companion::turn_as(
                &owner, &ai, &history, &message, &today, deep, remember, &persona,
            ),
            Some(plan) => {
                // A refused Free turn is still screened: a message that shows risk gets support
                // first and is not counted, so no one in crisis meets a paywall.
                let (tier, save) = match plan.meter.begin_turn(&owner, remember) {
                    Ok(gate) => gate,
                    Err(refusal) => {
                        return companion::support_turn(
                            &ai, &history, &message, &today, deep, &persona,
                        )
                        .ok_or(refusal);
                    }
                };
                let turn = companion::turn_gated(
                    &owner, &ai, &history, &message, &today, deep, save, &persona,
                );
                plan.meter.end_turn(tier, &turn);
                turn
            }
        };
        if let (Some(filer), Ok(Some(saved))) = (&filer, turn.as_ref().map(|t| t.saved.clone())) {
            filer.file(saved, ai.clone());
        }
        turn
    })
    .await
}

/// Free or Salience Pro on this Mac: the meter (usage file and gate), the Polar check and the
/// checkout link. Only the real app registers it, like `SettingsDir`, so a test host never counts.
#[derive(Clone)]
pub struct PlanState {
    pub meter: plan::Meter,
    pub polar: plan::Polar,
    pub checkout: Option<String>,
}

/// The Keychain slot of the Salience Pro key.
pub const PRO_ACCOUNT: &str = "salience-pro";

/// Salience Pro's public Polar ids and checkout link, fixed when the app is built. They are never
/// read at run time, so the check can't be pointed at another server.
pub fn pro_from_build() -> (plan::Polar, Option<String>) {
    let polar = plan::Polar {
        api: option_env!("SALIENCE_POLAR_API")
            .unwrap_or(plan::POLAR_API)
            .into(),
        organization_id: option_env!("SALIENCE_POLAR_ORG_ID").unwrap_or("").into(),
        benefit_id: option_env!("SALIENCE_POLAR_BENEFIT_ID")
            .filter(|b| !b.is_empty())
            .map(str::to_string),
    };
    // Sandbox ids only ever go with the sandbox endpoint, and live ids with production.
    let checkout = option_env!("SALIENCE_PRO_CHECKOUT")
        .filter(|u| u.starts_with("https://"))
        .filter(|u| plan::same_environment(&polar.api, u))
        .map(str::to_string);
    (polar, checkout)
}

impl PlanState {
    pub fn new(dir: std::path::PathBuf, polar: plan::Polar, checkout: Option<String>) -> Self {
        Self {
            meter: plan::Meter::new(dir),
            polar,
            checkout,
        }
    }

    fn available(&self) -> bool {
        self.polar.configured() && self.checkout.is_some()
    }

    fn status(&self, owner: &Owner) -> Result<plan::Status, OwnerError> {
        self.meter.status(owner, self.available())
    }

    /// Asks Polar about the saved key again (see `plan::Meter::refresh`).
    pub fn refresh(&self, key: Option<String>) -> Result<plan::Tier, OwnerError> {
        self.meter.refresh(&self.polar, key.as_deref())
    }
}

/// Free or Pro, what's used and what's waiting for Pro.
#[tauri::command]
async fn plan_status<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    state: tauri::State<'_, Host>,
) -> Result<plan::Status, OwnerError> {
    use tauri::Manager;
    let owner = state.owner.clone();
    let plan = app
        .try_state::<PlanState>()
        .map(|s| s.inner().clone())
        .ok_or_else(|| refused("Free and Pro aren't counted in this window"))?;
    blocking(move || plan.status(&owner)).await
}

#[derive(Debug, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ProRequest {
    pub key: String,
    pub today: String,
}

#[derive(Debug, serde::Serialize)]
pub struct ProUnlocked {
    pub status: plan::Status,
    pub released: plan::Released,
}

/// Unlocks Salience Pro with the key from the person's Polar receipt. Polar is asked first; only a
/// granted key is kept (in the Keychain). Then everything that waited for Pro comes home.
#[tauri::command]
async fn pro_activate<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    request: ProRequest,
    state: tauri::State<'_, Host>,
) -> Result<ProUnlocked, OwnerError> {
    use tauri::Manager;
    let owner = state.owner.clone();
    let plan = app
        .try_state::<PlanState>()
        .map(|s| s.inner().clone())
        .ok_or_else(|| refused("Salience Pro can't be unlocked in this window"))?;
    let key = plan::key_shape(&request.key)?.to_string();
    let checked = {
        let plan = plan.clone();
        let key = key.clone();
        blocking(move || plan.polar.check(&key, plan::now_ms())).await?
    };
    let license = match checked {
        plan::Check::Granted(license) => license,
        plan::Check::Refused(why) => {
            return Err(OwnerError {
                code: "pro_refused",
                message: why.into(),
            });
        }
    };
    state.keys.save_for(PRO_ACCOUNT, &key).map_err(refused)?;
    let filer = app
        .try_state::<std::sync::Arc<companion::Filer>>()
        .map(|f| f.inner().clone());
    let ai = state
        .ai
        .read()
        .map_err(|_| refused("AI settings are unavailable"))?
        .clone();
    let health_allowed = app
        .try_state::<SettingsDir>()
        .is_none_or(|dir| health_consent(&dir.0) == Some(true));
    blocking(move || {
        let released =
            plan.meter
                .unlock_with_health(&owner, &license, &request.today, health_allowed)?;
        // What came home is filed like any save, after the unlock answers.
        if let Some(filer) = &filer {
            for saved in &released.filed {
                filer.file(saved.clone(), ai.clone());
            }
        }
        Ok(ProUnlocked {
            status: plan.status(&owner)?,
            released,
        })
    })
    .await
}

/// Checks the saved key with Polar now.
#[tauri::command]
async fn pro_refresh<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    state: tauri::State<'_, Host>,
) -> Result<plan::Status, OwnerError> {
    use tauri::Manager;
    let owner = state.owner.clone();
    let plan = app
        .try_state::<PlanState>()
        .map(|s| s.inner().clone())
        .ok_or_else(|| refused("Salience Pro can't be checked in this window"))?;
    let key = state.keys.load_for(PRO_ACCOUNT);
    blocking(move || {
        plan.refresh(key)?;
        plan.status(&owner)
    })
    .await
}

/// Removes the Pro key from this Mac. Everything saved stays; the app returns to Free.
#[tauri::command]
async fn pro_sign_out<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    state: tauri::State<'_, Host>,
) -> Result<plan::Status, OwnerError> {
    use tauri::Manager;
    let owner = state.owner.clone();
    let plan = app
        .try_state::<PlanState>()
        .map(|s| s.inner().clone())
        .ok_or_else(|| refused("Salience Pro can't be changed in this window"))?;
    state.keys.clear_for(PRO_ACCOUNT).map_err(refused)?;
    plan::License::clear(&plan.meter.dir)
        .map_err(|e| refused(format!("Couldn't update Pro on this Mac: {e}")))?;
    blocking(move || plan.status(&owner)).await
}

#[derive(Debug, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct OpenRequest {
    pub which: String,
}

/// Opens one of the app's fixed pages: the Polar customer portal (where the Pro key and the
/// subscription live) or the support email. Both are fixed at build time, never sent by the page.
#[tauri::command]
async fn pro_open(request: OpenRequest) -> Result<bool, OwnerError> {
    let url = match request.which.as_str() {
        "portal" => option_env!("SALIENCE_PRO_PORTAL")
            .filter(|u| u.starts_with("https://"))
            .map(str::to_string),
        "support" => option_env!("SALIENCE_SUPPORT_EMAIL")
            .filter(|e| e.contains('@') && !e.contains(['?', '&', ' ', '\n']))
            .map(|e| format!("mailto:{e}")),
        _ => None,
    }
    .ok_or_else(|| refused("That page isn't set up in this build yet"))?;
    open_external(&url).map_err(|e| refused(format!("Couldn't open it: {e}")))?;
    Ok(true)
}

/// Opens one of the crisis services the app lists under a support-first reply and in Talk. The
/// addresses are fixed here, never sent by the page.
#[tauri::command]
async fn help_open(request: OpenRequest) -> Result<bool, OwnerError> {
    let url = match request.which.as_str() {
        // The 988 Suicide & Crisis Lifeline's own chat (US), and ThroughLine's directory of free
        // helplines in more than 175 countries.
        "988" => "https://988lifeline.org/chat/",
        "world" => "https://findahelpline.com/",
        _ => return Err(refused("That page isn't one the app opens")),
    };
    open_external(url).map_err(|e| refused(format!("Couldn't open your browser: {e}")))?;
    Ok(true)
}

/// Opens a web page or mail link in the person's default browser or mail app.
fn open_external(url: &str) -> std::io::Result<()> {
    #[cfg(target_os = "macos")]
    let mut command = std::process::Command::new("/usr/bin/open");
    // The Windows shell's own URL handler: no console window, and `&` in a link needs no quoting.
    #[cfg(windows)]
    let mut command = {
        let mut command = std::process::Command::new("rundll32.exe");
        command.arg("url.dll,FileProtocolHandler");
        command
    };
    #[cfg(not(any(target_os = "macos", windows)))]
    let mut command = std::process::Command::new("xdg-open");
    command
        .arg(url)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map(|_| ())
}

/// Opens the Salience Pro checkout in the person's browser. The link is fixed at build time.
#[tauri::command]
async fn pro_checkout<R: tauri::Runtime>(app: tauri::AppHandle<R>) -> Result<bool, OwnerError> {
    use tauri::Manager;
    let url = app
        .try_state::<PlanState>()
        .and_then(|s| s.checkout.clone())
        .ok_or_else(|| refused("Salience Pro checkout isn't open in this build yet"))?;
    open_external(&url).map_err(|e| refused(format!("Couldn't open your browser: {e}")))?;
    Ok(true)
}

/// The seal on the person's memory: the newest memory's write receipt, with the whole hash-chained
/// log recomputed by their own Vestige. Read-only; nothing is changed.
#[tauri::command]
async fn memory_seal(state: tauri::State<'_, Host>) -> Result<Value, OwnerError> {
    let owner = state.owner.clone();
    blocking(move || {
        let newest = owner.recent(1)?;
        let id = newest["memories"][0]["id"]
            .as_str()
            .ok_or_else(|| refused("There are no memories to check yet"))?
            .to_string();
        let got = owner.seal(&id)?;
        let check = &got["attestation"]["verification"];
        Ok(json!({
            "memoryId": id,
            "receiptId": got["receipt"]["receipt_id"],
            "chainValid": check["chainValid"],
            "framesVerified": check["framesVerified"],
            "segmentsVerified": check["segmentsVerified"],
            "sealedSegmentsVerified": check["sealedSegmentsVerified"],
            "gateAllowed": check["gateAllowed"],
            "locallyVerified": check["locallyVerified"],
            "payloadDigest": check["payloadDigest"],
        }))
    })
    .await
}

fn refused(message: impl Into<String>) -> OwnerError {
    OwnerError {
        code: "refused",
        message: message.into(),
    }
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct KeyRequest {
    pub key: String,
    /// The service this key is for; without it, the one answering now.
    #[serde(default)]
    pub kind: Option<Provider>,
    #[serde(default)]
    pub url: Option<String>,
}

/// Plain printable ASCII with no spaces, as API keys are; nothing else is stored.
pub fn plausible_key(key: &str) -> bool {
    (20..=256).contains(&key.len()) && key.bytes().all(|b| b.is_ascii_graphic())
}

/// The Keychain slot of the service answering now.
fn current_account(state: &Host) -> Result<Option<String>, OwnerError> {
    let ai = state
        .ai
        .read()
        .map_err(|_| refused("AI settings are unavailable"))?;
    Ok(key_account(ai.provider(), ai.url()))
}

/// Stores the user's own AI key in the Keychain for one service, and starts using it when that
/// service is the one answering. The key is never returned to the page.
#[tauri::command(async)]
fn ai_key_set(request: KeyRequest, state: tauri::State<'_, Host>) -> Result<bool, OwnerError> {
    let key = request.key.trim();
    if !plausible_key(key) {
        return Err(refused("That doesn't look like an API key"));
    }
    let account = match request.kind {
        Some(kind) => {
            // Validated exactly as choosing that service would be.
            let probe = ai_from(kind, request.url.as_deref(), Some("key-check"), None)?;
            key_account(kind, probe.url())
        }
        None => current_account(&state)?,
    }
    .ok_or_else(|| refused("The free AI on this Mac needs no key"))?;
    state
        .keys
        .save_for(&account, key)
        .map_err(|e| refused(&e))?;
    let mut ai = state
        .ai
        .write()
        .map_err(|_| refused("AI settings are unavailable"))?;
    if key_account(ai.provider(), ai.url()).as_deref() == Some(account.as_str()) {
        *ai = ai.with_key(Some(key.to_string()));
    }
    Ok(true)
}

/// Forgets the key of the service answering now.
#[tauri::command(async)]
fn ai_key_clear(state: tauri::State<'_, Host>) -> Result<bool, OwnerError> {
    if let Some(account) = current_account(&state)? {
        state.keys.clear_for(&account).map_err(|e| refused(&e))?;
    }
    let mut ai = state
        .ai
        .write()
        .map_err(|_| refused("AI settings are unavailable"))?;
    *ai = ai.with_key(None);
    Ok(false)
}

#[derive(Debug, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ProviderRequest {
    pub kind: Provider,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
}

/// A model name as Ollama and OpenAI-compatible services write them, and nothing else.
pub fn plausible_model(model: &str) -> bool {
    (1..=120).contains(&model.len())
        && model.as_bytes()[0].is_ascii_alphanumeric()
        && !model.contains("..")
        && model
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._:/-".contains(&b))
}

/// This Mac (`lan: false`), or also a computer on the home network (`lan: true`).
fn nearby(host: &str, lan: bool) -> bool {
    let bare = host.trim_start_matches('[').trim_end_matches(']');
    if bare.eq_ignore_ascii_case("localhost") {
        return true;
    }
    if lan && bare.to_ascii_lowercase().ends_with(".local") {
        return true;
    }
    match bare.parse::<std::net::IpAddr>() {
        Ok(std::net::IpAddr::V4(ip)) => {
            ip.is_loopback() || (lan && (ip.is_private() || ip.is_link_local()))
        }
        Ok(std::net::IpAddr::V6(ip)) => {
            ip.is_loopback() || (lan && (ip.is_unique_local() || ip.is_unicast_link_local()))
        }
        Err(_) => false,
    }
}

/// A base address for a model service: https anywhere, plain http only on this Mac or the home
/// network (so nothing crosses the internet unencrypted), and no user name, password, query or
/// fragment that could hide the real host.
pub fn plausible_url(url: &str) -> bool {
    if url.len() > 200
        || url
            .bytes()
            .any(|b| b.is_ascii_whitespace() || b.is_ascii_control())
    {
        return false;
    }
    let Ok(parsed) = tauri::Url::parse(url) else {
        return false;
    };
    let Some(host) = parsed.host_str() else {
        return false;
    };
    let clean = parsed.username().is_empty()
        && parsed.password().is_none()
        && parsed.query().is_none()
        && parsed.fragment().is_none();
    clean
        && match parsed.scheme() {
            "https" => true,
            "http" => nearby(host, true),
            _ => false,
        }
}

const CLAUDE_URL: &str = "https://api.anthropic.com";

/// The model service from saved settings; the key, when one is needed, comes from the Keychain.
pub fn ai_from(
    kind: Provider,
    url: Option<&str>,
    model: Option<&str>,
    key: Option<String>,
) -> Result<Ai, OwnerError> {
    let url = url.map(str::trim).filter(|u| !u.is_empty());
    if url.is_some_and(|u| !plausible_url(u)) {
        return Err(refused(
            "That address isn't one the app can use: https, or http only on this Mac or your home network",
        ));
    }
    let model = model.map(str::trim).filter(|m| !m.is_empty());
    if model.is_some_and(|m| !plausible_model(m)) {
        return Err(refused(
            "That model name has characters model names never use",
        ));
    }
    match kind {
        // The Claude key only ever goes to Anthropic.
        Provider::Anthropic => match url {
            None => Ok(Ai::new(CLAUDE_URL, key)),
            Some(u) if u.trim_end_matches('/') == CLAUDE_URL => Ok(Ai::new(CLAUDE_URL, key)),
            Some(_) => Err(refused("Claude is reached only at api.anthropic.com")),
        },
        // "On this Mac" means this Mac: a model on another computer goes through Another service.
        Provider::Ollama => {
            if let Some(u) = url
                && !tauri::Url::parse(u)
                    .ok()
                    .and_then(|p| p.host_str().map(|h| nearby(h, false)))
                    .unwrap_or(false)
            {
                return Err(refused(
                    "The free AI runs on this Mac. For a model on another computer, use Another service.",
                ));
            }
            Ok(Ai::ollama(
                url.unwrap_or(companion::OLLAMA_URL),
                model.unwrap_or(companion::OLLAMA_MODEL),
            ))
        }
        Provider::OpenAi => match (url, model) {
            (Some(url), Some(model)) => Ok(Ai::openai(url, key, model)),
            _ => Err(refused(
                "An OpenAI-compatible service needs its address and a model",
            )),
        },
    }
}

/// The model service with the key saved for exactly that provider and address, if any.
pub fn ai_with_keys(
    kind: Provider,
    url: Option<&str>,
    model: Option<&str>,
    keys: &dyn KeyStore,
) -> Result<Ai, OwnerError> {
    let bare = ai_from(kind, url, model, None)?;
    let key = key_account(kind, bare.url()).and_then(|account| keys.load_for(&account));
    Ok(bare.with_key(key))
}

/// Where the app keeps the person's choice of AI. Only the real app registers it, so a test
/// host never writes into the person's own settings.
pub struct SettingsDir(pub std::path::PathBuf);

/// Switches the model that answers in Talk and remembers the choice for next launch.
#[tauri::command(async)]
fn ai_provider_set<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    request: ProviderRequest,
    state: tauri::State<'_, Host>,
) -> Result<bool, OwnerError> {
    use tauri::Manager;
    let next = ai_with_keys(
        request.kind,
        request.url.as_deref(),
        request.model.as_deref(),
        state.keys.as_ref(),
    )?;
    let ready = next.ready();
    if let Some(dir) = app.try_state::<SettingsDir>() {
        let saved = json!({"kind": request.kind, "url": request.url, "model": request.model});
        let _ = std::fs::create_dir_all(&dir.0)
            .and_then(|_| std::fs::write(dir.0.join("ai.json"), saved.to_string()));
    }
    *state
        .ai
        .write()
        .map_err(|_| refused("AI settings are unavailable"))? = next;
    Ok(ready)
}

/// The app's own choices on this Mac, kept in `prefs.json` beside `ai.json`.
fn prefs_of(dir: &std::path::Path) -> Value {
    std::fs::read_to_string(dir.join("prefs.json"))
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .filter(Value::is_object)
        .unwrap_or_else(|| json!({}))
}

/// Whether a moment that comes back while the window is away shows a notification; on unless the
/// person turned it off.
pub fn notify_enabled(dir: &std::path::Path) -> bool {
    prefs_of(dir)["notify"].as_bool().unwrap_or(true)
}

/// Whether health details may be saved: Some(true) after the person's yes, Some(false) after their
/// no, None while they haven't been asked.
pub fn health_consent(dir: &std::path::Path) -> Option<bool> {
    prefs_of(dir)["health"].as_bool()
}

/// Whether the person confirmed they are 18 or older.
pub fn adult_confirmed(dir: &std::path::Path) -> bool {
    prefs_of(dir)["adult"].as_bool() == Some(true)
}

#[derive(Debug, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PrefsRequest {
    #[serde(default)]
    pub notify: Option<bool>,
    #[serde(default)]
    pub health: Option<bool>,
    #[serde(default)]
    pub adult: Option<bool>,
}

/// The app's own settings on this Mac, and its version, for the Settings page.
#[tauri::command(async)]
fn prefs_get<R: tauri::Runtime>(app: tauri::AppHandle<R>) -> Result<Value, OwnerError> {
    use tauri::Manager;
    let dir = app.try_state::<SettingsDir>().map(|d| d.0.clone());
    let (notify, health, adult) = match &dir {
        Some(dir) => (
            notify_enabled(dir),
            health_consent(dir),
            adult_confirmed(dir),
        ),
        None => (true, None, false),
    };
    Ok(json!({"notify": notify, "health": health, "adult": adult,
              "version": app.package_info().version.to_string()}))
}

#[tauri::command(async)]
fn prefs_set<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    request: PrefsRequest,
) -> Result<Value, OwnerError> {
    use tauri::Manager;
    let dir = app
        .try_state::<SettingsDir>()
        .ok_or_else(|| refused("Settings aren't kept in this window"))?;
    // Only what changed is written; every other choice stays as it was.
    let mut next = prefs_of(&dir.0);
    for (key, value) in [
        ("notify", request.notify),
        ("health", request.health),
        ("adult", request.adult),
    ] {
        if let Some(value) = value {
            next[key] = json!(value);
        }
    }
    std::fs::create_dir_all(&dir.0)
        .and_then(|_| std::fs::write(dir.0.join("prefs.json"), next.to_string()))
        .map_err(|e| refused(format!("Couldn't save that setting: {e}")))?;
    prefs_get(app)
}

/// Asks the AI answering now for one word: whether its address, model and key work, said plainly.
#[tauri::command]
async fn ai_test(state: tauri::State<'_, Host>) -> Result<Value, OwnerError> {
    let ai = state
        .ai
        .read()
        .map_err(|_| refused("AI settings are unavailable"))?
        .clone();
    blocking(move || {
        let started = std::time::Instant::now();
        let reply = ai.ping()?;
        Ok(json!({
            "model": ai.model(false),
            "reply": reply,
            "ms": started.elapsed().as_millis() as u64,
        }))
    })
    .await
}

/// Whether the free model on this Mac is running, and which models it has.
#[tauri::command]
async fn local_ai_status() -> Result<local_ai::Local, OwnerError> {
    blocking(|| Ok(local_ai::status(companion::OLLAMA_URL))).await
}

static PULL: std::sync::Mutex<Option<local_ai::Pull>> = std::sync::Mutex::new(None);

#[derive(Debug, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PullRequest {
    pub model: String,
}

/// Starts downloading a free model the person chose; progress is read with `local_ai_progress`.
#[tauri::command]
fn local_ai_pull(request: PullRequest) -> Result<bool, OwnerError> {
    if !plausible_model(&request.model) {
        return Err(refused(
            "That model name has characters model names never use",
        ));
    }
    {
        let mut pull = PULL
            .lock()
            .map_err(|_| refused("Download state is unavailable"))?;
        if pull.as_ref().is_some_and(|p| !p.done && p.error.is_none()) {
            return Ok(false);
        }
        *pull = Some(local_ai::Pull {
            model: request.model.clone(),
            status: "starting".into(),
            ..Default::default()
        });
    }
    std::thread::spawn(move || {
        let result = local_ai::pull(companion::OLLAMA_URL, &request.model, |p| {
            if let Ok(mut pull) = PULL.lock() {
                *pull = Some(p.clone());
            }
        });
        if let (Err(e), Ok(mut pull)) = (result, PULL.lock())
            && let Some(p) = pull.as_mut()
        {
            p.error.get_or_insert(e.message);
        }
    });
    Ok(true)
}

#[tauri::command]
fn local_ai_progress() -> Option<local_ai::Pull> {
    PULL.lock().ok().and_then(|p| p.clone())
}

/// The Vestige MCP server agents should start: the app's bundled one while the app sits somewhere
/// lasting, else an installed one. A path that disappears later (a disk image, a translocated copy)
/// is never written into an agent's config.
fn mcp_server() -> Result<std::path::PathBuf, OwnerError> {
    let installed = || {
        salience_core::discovery::discover(
            &salience_core::discovery::Locations::from_env(),
            |p| p.is_file(),
            |p| p.is_dir(),
        )
        .binary
    };
    match salience_core::first_run::sidecar("vestige-mcp") {
        Some(bundled) if salience_core::connect::lasting(&bundled) => Ok(bundled),
        Some(_) => installed().ok_or_else(|| {
            refused("Move Companion into your Applications folder first, then connect your AIs")
        }),
        None => installed().ok_or_else(|| refused("Vestige's MCP server isn't on this Mac")),
    }
}

fn home() -> Result<std::path::PathBuf, OwnerError> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(std::path::PathBuf::from)
        .ok_or_else(|| refused("Your home folder isn't known"))
}

/// Which AIs on this Mac already write into this Vestige. Reading changes nothing.
#[tauri::command(async)]
fn agents_status(
    state: tauri::State<'_, Host>,
) -> Result<Vec<salience_core::connect::Agent>, OwnerError> {
    let server = mcp_server()?;
    Ok(salience_core::connect::agents_for(
        &home()?,
        &server,
        Some(&state.store),
    ))
}

#[derive(Debug, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AgentRequest {
    pub id: String,
}

/// Adds Vestige to one AI's MCP config when the person presses Connect, after a backup. Every
/// connected AI writes into the exact store this app shows.
#[tauri::command(async)]
fn agents_connect(
    request: AgentRequest,
    state: tauri::State<'_, Host>,
) -> Result<bool, OwnerError> {
    let server = mcp_server()?;
    let agent = salience_core::connect::agents_for(&home()?, &server, Some(&state.store))
        .into_iter()
        .find(|a| a.id == request.id)
        .ok_or_else(|| refused("Unknown AI"))?;
    salience_core::connect::connect(&agent).map_err(|e| refused(&e))?;
    Ok(true)
}

/// Navigates only the calling main window, only to the owner's own dashboard.
#[tauri::command]
fn dashboard_open<R: tauri::Runtime>(
    window: tauri::WebviewWindow<R>,
    state: tauri::State<'_, Host>,
) -> Result<(), OwnerError> {
    let refuse = |message: String| OwnerError {
        code: "refused",
        message,
    };
    let url = state
        .owner
        .dashboard_url()
        .parse()
        .map_err(|e| refuse(format!("{e}")))?;
    window.navigate(url).map_err(|e| refuse(e.to_string()))
}

pub fn configure_owner<R: tauri::Runtime>(
    builder: tauri::Builder<R>,
    host: Host,
) -> tauri::Builder<R> {
    builder
        .manage(host)
        .invoke_handler(tauri::generate_handler![
            owner_status,
            memories_recent,
            memories_field,
            owner_memory,
            rsb_receipts,
            rsb_preview,
            companion_turn,
            ai_key_set,
            ai_key_clear,
            ai_provider_set,
            ai_test,
            prefs_get,
            prefs_set,
            local_ai_status,
            local_ai_pull,
            local_ai_progress,
            agents_status,
            agents_connect,
            memory_seal,
            memory_correct,
            memory_untag,
            rsb_undo,
            import_propose,
            import_save,
            universe_topics,
            memories_tagged,
            dashboard_open,
            plan_status,
            pro_activate,
            pro_refresh,
            pro_sign_out,
            pro_checkout,
            pro_open,
            help_open
        ])
}
