//! Native composition. Finds the user's own Vestige, starts its dashboard when
//! nothing is serving the store yet, and keeps the window on two origins: the
//! app's page and the owner's exact loopback dashboard.
use salience_core::{
    came_back, companion,
    discovery::{Locations, discover, holds_store},
    first_run, local_ai,
    owner::Owner,
    shell::allowed_origin,
};
use std::time::Duration;
use tauri::{
    Manager, WebviewUrl, WebviewWindowBuilder,
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
};
use tauri_plugin_notification::NotificationExt;

fn app_home() -> &'static str {
    if cfg!(dev) {
        "http://127.0.0.1:4174/index.html"
    } else if cfg!(windows) {
        "http://tauri.localhost/index.html"
    } else {
        "tauri://localhost/index.html"
    }
}

/// A way back from the real dashboard, drawn only on the owner's own page.
fn return_pill(port: u16) -> String {
    format!(
        r#"(() => {{
  if (location.hostname !== '127.0.0.1' || location.port !== '{port}') return;
  const add = () => {{
    if (document.getElementById('vestige-rsb-return')) return;
    const a = document.createElement('a');
    a.id = 'vestige-rsb-return';
    a.href = '{home}';
    a.textContent = '✦ Back to Vestige';
    a.setAttribute('style', 'position:fixed;right:20px;bottom:20px;z-index:2147483647;padding:10px 16px;border-radius:999px;font:600 12px/1 ui-monospace,monospace;letter-spacing:.08em;text-transform:uppercase;color:#f6efff;text-decoration:none;background:rgba(18,12,34,.72);border:1px solid rgba(190,150,255,.45);box-shadow:0 0 24px rgba(160,110,255,.35);backdrop-filter:blur(12px)');
    document.body.appendChild(a);
  }};
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', add) : add();
}})();"#,
        home = app_home()
    )
}

/// `vestige dashboard` asks a running owner for a lease or owns the store
/// itself; either way the app never opens Strata. Waits up to 20 seconds.
/// Which AI answers in Talk when the environment does not say: the person's saved choice,
/// else their saved Claude key, else a free model already running on this Mac.
fn choose_ai(host: &crate::Host, dir: &std::path::Path, key: Option<String>) {
    let saved = std::fs::read_to_string(dir.join("ai.json"))
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| {
            let kind = serde_json::from_value(v["kind"].clone()).ok()?;
            // Only the key saved for that exact service comes with it.
            crate::ai_with_keys(
                kind,
                v["url"].as_str(),
                v["model"].as_str(),
                host.keys.as_ref(),
            )
            .ok()
        })
        .filter(|ai| ai.ready());
    let next = saved.or_else(|| {
        if key.is_some() {
            return None;
        }
        let local = local_ai::status(companion::OLLAMA_URL);
        local_ai::preferred(&local.models).map(|m| companion::Ai::ollama(companion::OLLAMA_URL, m))
    });
    if let (Some(next), Ok(mut ai)) = (next, host.ai.write()) {
        *ai = next;
    }
}

/// Serves the exact store the app found (and, on a first run, prepared with its token).
fn ensure_dashboard(owner: &Owner, cli: Option<std::path::PathBuf>, store: std::path::PathBuf) {
    if owner.health().is_ok() {
        return;
    }
    let Some(cli) = cli else { return };
    let mut command = std::process::Command::new(cli);
    command
        .arg("dashboard")
        .arg("--data-dir")
        .arg(store)
        .args(["--no-open", "--port", &owner.port.to_string()])
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    #[cfg(windows)]
    {
        // A console program started from a windowed app would open its own console window.
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let started = command.spawn();
    if started.is_err() {
        return;
    }
    for _ in 0..40 {
        std::thread::sleep(Duration::from_millis(500));
        if owner.health().is_ok() {
            return;
        }
    }
}

/// Every few seconds, any new Backfill raise in the user's store, saved by
/// whichever AI, becomes one "✦ Came back" notification. The first read only
/// learns what already exists, so nothing old is announced, and while the window
/// is in front the moment plays in the app itself, so no notification doubles it.
fn watch_receipts(app: tauri::AppHandle, owner: Owner, prefs: std::path::PathBuf) {
    std::thread::spawn(move || {
        let mut seen = None;
        loop {
            if let Ok(listing) = owner.receipts() {
                let rows = listing["receipts"].as_array().cloned().unwrap_or_default();
                // Only while the window is away, and only if the person kept notifications on.
                let away = crate::notify_enabled(&prefs)
                    && !app
                        .get_webview_window("main")
                        .and_then(|w| w.is_focused().ok())
                        .unwrap_or(false);
                if let (Some(before), true) = (&seen, away) {
                    for row in came_back::fresh(before, &rows) {
                        let (title, body) = came_back::note();
                        let shown = app.notification().builder().title(title).body(body).show();
                        eprintln!(
                            "came back: {} shown={:?}",
                            row["receipt_id"].as_str().unwrap_or_default(),
                            shown.map_err(|e| e.to_string())
                        );
                    }
                }
                seen = Some(came_back::receipt_ids(&rows));
            }
            std::thread::sleep(Duration::from_secs(5));
        }
    });
}

/// While the app runs, Polar is asked about the Pro key twice a day: a cancelled or refunded key
/// returns this Mac to Free with every memory kept; no answer keeps the offline lease running.
fn recheck_pro(plan: crate::PlanState) {
    loop {
        let due = plan
            .meter
            .license()
            .is_some_and(|l| l.due(salience_core::plan::now_ms()));
        if due {
            let key = crate::KeyStore::load_for(&Keychain, crate::PRO_ACCOUNT);
            if let Err(e) = plan.refresh(key) {
                eprintln!("vestige: Pro check: {}", e.message);
            }
        }
        std::thread::sleep(Duration::from_secs(3600));
    }
}

/// The user's own AI keys, in the login Keychain on a Mac and Windows Credential Manager on a PC,
/// under this app's identifier: one item per service (`crate::key_account`), the Claude key in
/// its original "anthropic" item.
struct Keychain;
/// Set once from the bundle identifier when the app starts (`crate::keychain_service`).
static KEY_SERVICE: std::sync::OnceLock<String> = std::sync::OnceLock::new();
fn key_service() -> &'static str {
    KEY_SERVICE
        .get()
        .map(String::as_str)
        .unwrap_or("com.salience.pro.ai")
}

#[cfg(windows)]
impl crate::KeyStore for Keychain {
    fn save(&self, key: &str) -> Result<(), String> {
        self.save_for(crate::CLAUDE_ACCOUNT, key)
    }
    fn load(&self) -> Option<String> {
        self.load_for(crate::CLAUDE_ACCOUNT)
    }
    fn clear(&self) -> Result<(), String> {
        self.clear_for(crate::CLAUDE_ACCOUNT)
    }
    fn save_for(&self, account: &str, key: &str) -> Result<(), String> {
        keyring::Entry::new(key_service(), account)
            .and_then(|entry| entry.set_password(key))
            .map_err(|e| format!("Windows refused the key: {e}"))
    }
    fn load_for(&self, account: &str) -> Option<String> {
        keyring::Entry::new(key_service(), account)
            .and_then(|entry| entry.get_password())
            .ok()
            .filter(|key| !key.is_empty())
    }
    fn clear_for(&self, account: &str) -> Result<(), String> {
        match keyring::Entry::new(key_service(), account)
            .and_then(|entry| entry.delete_credential())
        {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(format!("Windows refused: {e}")),
        }
    }
}

#[cfg(target_os = "macos")]
impl crate::KeyStore for Keychain {
    fn save(&self, key: &str) -> Result<(), String> {
        self.save_for(crate::CLAUDE_ACCOUNT, key)
    }
    fn load(&self) -> Option<String> {
        self.load_for(crate::CLAUDE_ACCOUNT)
    }
    fn clear(&self) -> Result<(), String> {
        self.clear_for(crate::CLAUDE_ACCOUNT)
    }
    fn save_for(&self, account: &str, key: &str) -> Result<(), String> {
        security_framework::passwords::set_generic_password(key_service(), account, key.as_bytes())
            .map_err(|e| format!("Keychain refused the key: {e}"))
    }
    fn load_for(&self, account: &str) -> Option<String> {
        let options = security_framework::passwords::PasswordOptions::new_generic_password(
            key_service(),
            account,
        );
        security_framework::passwords::generic_password(options)
            .ok()
            .and_then(|bytes| String::from_utf8(bytes).ok())
            .filter(|key| !key.is_empty())
    }
    fn clear_for(&self, account: &str) -> Result<(), String> {
        match security_framework::passwords::delete_generic_password(key_service(), account) {
            Ok(()) => Ok(()),
            Err(e) if e.code() == -25300 => Ok(()), // errSecItemNotFound: nothing stored
            // errSecInvalidOwnerEdit: an earlier build of the app made the item and only it may
            // delete it. Blanking it works, and a blank slot reads as no key.
            Err(e) if e.code() == -25244 => {
                security_framework::passwords::set_generic_password(key_service(), account, b"")
                    .map_err(|e| format!("Keychain refused: {e}"))
            }
            Err(e) => Err(format!("Keychain refused: {e}")),
        }
    }
}

pub fn run() {
    let mut context = tauri::generate_context!();
    let _ = KEY_SERVICE.set(crate::keychain_service(&context.config().identifier));
    if let Some(root) = std::env::var_os("SALIENCE_APP_ROOT") {
        let path = std::path::PathBuf::from(root);
        assert!(path.is_absolute(), "SALIENCE_APP_ROOT must be absolute");
        context.config_mut().app.app_directories_override =
            Some(tauri::utils::config::AppDirectoriesOverride::Root(path));
    }
    let found = discover(&Locations::from_env(), |p| p.is_file(), |p| p.is_dir());
    // A Mac with no Vestige yet: the app's own bundled copy runs it, and the person gets a new
    // Strata store with its own write token, so Backfill works from the first message. An
    // existing store, or one an owner is already serving, is never touched.
    let bundled = first_run::sidecar("vestige");
    let cli = found.cli.clone().or_else(|| bundled.clone());
    if !Owner::from_env(&found.store).answering() {
        let holds = holds_store(
            &found.store,
            &|p: &std::path::Path| p.is_file(),
            &|p: &std::path::Path| p.is_dir(),
        );
        if let Err(e) = first_run::prepare_store(&found.store, holds) {
            eprintln!("vestige: could not prepare a new store: {e}");
        }
    }
    let install = if found.cli.is_none() && bundled.is_some() {
        "bundled"
    } else {
        found.status
    };
    let owner = Owner::from_env(&found.store);
    let port = owner.port;
    let starter = owner.clone();
    let watched = owner.clone();
    let served = found.store.clone();
    std::thread::spawn(move || ensure_dashboard(&starter, cli, served));
    // In development the environment wins; otherwise the key the user saved. A release build never
    // reads the AI's address or key from the environment, so a launch with VESTIGE_AI_URL set can't
    // send the saved Claude key anywhere else. The person's saved choice of AI, or a free model
    // already on this Mac, is applied in setup below.
    let saved_key = crate::KeyStore::load(&Keychain);
    let env_ai = if cfg!(debug_assertions) {
        salience_core::companion::Ai::from_env()
    } else {
        salience_core::companion::Ai::standard()
    };
    let env_ready = env_ai.ready();
    let ai = if env_ready {
        env_ai
    } else {
        // Only the key saved for this exact service, never the Claude key for another one.
        let key = crate::key_account(env_ai.provider(), env_ai.url())
            .and_then(|account| crate::KeyStore::load_for(&Keychain, &account));
        env_ai.with_key(key)
    };
    // Stara files each save after the reply, one at a time and never ahead of a turn.
    let filer = salience_core::companion::Filer::start(owner.clone());
    // Stara starts reading every tag in the whole store as soon as Vestige answers, so the first
    // message already sees it all. On a first run the owner may still be starting: she waits for it.
    let warm = owner.clone();
    std::thread::spawn(move || {
        for _ in 0..60 {
            if warm.answering() {
                salience_core::companion::warm_tag_index(&warm);
                return;
            }
            std::thread::sleep(std::time::Duration::from_secs(1));
        }
    });
    let host = crate::Host {
        owner,
        ai: std::sync::RwLock::new(ai),
        keys: Box::new(Keychain),
        store: found.store,
        install,
    };
    crate::configure_owner(tauri::Builder::default(), host)
        .plugin(tauri_plugin_notification::init())
        .setup(move |app| {
            let state_root = app.path().app_local_data_dir()?;
            watch_receipts(app.handle().clone(), watched, state_root.clone());
            app.manage(crate::SettingsDir(state_root.clone()));
            app.manage(filer);
            let (polar, checkout) = crate::pro_from_build();
            let mut plan = crate::PlanState::new(state_root.clone(), polar, checkout);
            // Pro is the license beside its own key in the Keychain, never the license file alone.
            plan.meter = plan
                .meter
                .with_key(|| crate::KeyStore::load_for(&Keychain, crate::PRO_ACCOUNT));
            app.manage(plan.clone());
            std::thread::spawn(move || recheck_pro(plan));
            if !env_ready {
                // Asking Ollama what it has can take a moment; the window doesn't wait for it.
                let handle = app.handle().clone();
                let root = state_root.clone();
                std::thread::spawn(move || {
                    choose_ai(&handle.state::<crate::Host>(), &root, saved_key)
                });
            }
            let window =
                WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                    .title("Vestige")
                    .inner_size(1440.0, 1000.0)
                    .min_inner_size(900.0, 650.0)
                    .data_directory(state_root.join("webview"))
                    .initialization_script(return_pill(port))
                    .on_navigation(move |url| {
                        allowed_origin(
                            url.scheme(),
                            url.host_str(),
                            url.port(),
                            cfg!(dev),
                            Some(port),
                        ) && url.username().is_empty()
                            && url.password().is_none()
                    })
                    .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
                    .build()?;
            window.set_focus()?;
            let review = MenuItem::with_id(app, "review", "What came back", true, None::<&str>)?;
            let dashboard = MenuItem::with_id(app, "dashboard", "Dashboard", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit Vestige", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&review, &dashboard, &quit])?;
            TrayIconBuilder::with_id("vestige-tray")
                .icon(tauri::image::Image::from_bytes(include_bytes!(
                    "../icons/icon.png"
                ))?)
                .tooltip("Vestige")
                .menu(&menu)
                .on_menu_event(move |app, event| {
                    if event.id.as_ref() == "quit" {
                        app.exit(0);
                        return;
                    }
                    let Some(window) = app.get_webview_window("main") else {
                        return;
                    };
                    let target = if event.id.as_ref() == "dashboard" {
                        format!("http://127.0.0.1:{port}/dashboard")
                    } else {
                        app_home().to_string()
                    };
                    if let Ok(url) = target.parse() {
                        let _ = window.navigate(url);
                    }
                    let _ = window.show();
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                })
                .build(app)?;
            Ok(())
        })
        .run(context)
        .expect("Vestige native runtime failed");
}
