//! The menu's commands follow the same least-privilege rules as every other live command: the
//! seal check and an off-the-record turn are open only to the app's own page in the main window.
use salience_core::companion::Ai;
use salience_core::owner::Owner;
use salience_transport_spike::Host;
use serde_json::{Value, json};
use tauri::{
    ipc::{CallbackFn, InvokeBody},
    test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder},
    webview::InvokeRequest,
};

struct NoKeys;
impl salience_transport_spike::KeyStore for NoKeys {
    fn save(&self, _: &str) -> Result<(), String> {
        Ok(())
    }
    fn load(&self) -> Option<String> {
        None
    }
    fn clear(&self) -> Result<(), String> {
        Ok(())
    }
}

fn closed_port() -> u16 {
    std::net::TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port()
}

fn app() -> tauri::App<MockRuntime> {
    let host = Host {
        owner: Owner::new(closed_port(), Some("test-token".into())),
        ai: std::sync::RwLock::new(Ai::ollama(
            format!("http://127.0.0.1:{}", closed_port()),
            "stand-in",
        )),
        keys: Box::new(NoKeys),
        store: "/nonexistent/vestige".into(),
        install: "owner_unverified",
    };
    salience_transport_spike::configure_owner(mock_builder(), host)
        .build(tauri::generate_context!())
        .expect("reviewed capability config")
}

fn local_origin() -> &'static str {
    if cfg!(any(windows, target_os = "android")) {
        "http://tauri.localhost"
    } else {
        "tauri://localhost"
    }
}

fn call(
    window: &tauri::WebviewWindow<MockRuntime>,
    cmd: &str,
    body: Value,
    origin: &str,
) -> Result<Value, Value> {
    get_ipc_response(
        window,
        InvokeRequest {
            cmd: cmd.into(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: origin.parse().unwrap(),
            body: InvokeBody::Json(body),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.into(),
        },
    )
    .map(|response| response.deserialize().unwrap())
}

fn window(app: &tauri::App<MockRuntime>, label: &str) -> tauri::WebviewWindow<MockRuntime> {
    tauri::WebviewWindowBuilder::new(app, label, Default::default())
        .build()
        .unwrap()
}

#[test]
fn the_seal_check_reaches_the_owner_and_says_when_vestige_is_away() {
    let app = app();
    let main = window(&app, "main");
    let error = call(&main, "memory_seal", json!({}), local_origin()).unwrap_err();
    assert_eq!(error["code"], "offline", "{error}");
}

#[test]
fn an_off_the_record_turn_is_accepted_and_unknown_fields_are_not() {
    let app = app();
    let main = window(&app, "main");
    let quiet = json!({"request": {"message": "Maya has a peanut allergy", "history": [], "today": "Sunday", "remember": false}});
    // Nothing answers at the AI's address: the turn reaches it (no field was refused) and says so.
    let error = call(&main, "companion_turn", quiet, local_origin()).unwrap_err();
    assert_eq!(error["code"], "ai_offline", "{error}");
    let smuggled = json!({"request": {"message": "hi", "history": [], "today": "Sunday", "remember": false, "save_to": "/etc"}});
    let refused = call(&main, "companion_turn", smuggled, local_origin()).unwrap_err();
    assert_ne!(
        refused["code"], "ai_offline",
        "an unknown field never reaches the AI: {refused}"
    );
}

#[test]
fn the_menu_commands_are_denied_outside_the_main_window_and_to_the_dashboard_page() {
    let app = app();
    for label in ["permit-review", "untrusted", "main-evil"] {
        let other = window(&app, label);
        for cmd in ["memory_seal", "companion_turn"] {
            let error = call(&other, cmd, json!({}), local_origin()).unwrap_err();
            assert!(
                error.as_str().is_some_and(|v| v.contains("not allowed")),
                "{label}/{cmd}: {error}"
            );
        }
    }
    let main = window(&app, "main");
    for origin in ["http://127.0.0.1:3927", "https://evil.example"] {
        for cmd in ["memory_seal", "companion_turn"] {
            let error = call(&main, cmd, json!({}), origin).unwrap_err();
            assert!(
                error.as_str().is_some_and(|v| v.contains("not allowed")),
                "{origin}/{cmd}: {error}"
            );
        }
    }
}
