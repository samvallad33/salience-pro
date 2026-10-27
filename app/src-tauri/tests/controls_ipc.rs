//! The memory controls in Your Universe (Correct this memory, Undo a Backfill change) write to
//! the person's store, so they take only exact ids, refuse anything else, and are open only to
//! the app's own page in the main window.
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
fn exact_ids_reach_the_owner_and_everything_else_is_refused() {
    let app = app();
    let main = window(&app, "main");
    // Nothing answers at the owner's port: an exact id gets as far as asking Vestige.
    let offline = call(
        &main,
        "rsb_undo",
        json!({"request": {"id": "eff-000000000000014f"}}),
        local_origin(),
    )
    .unwrap_err();
    assert_eq!(offline["code"], "offline", "{offline}");
    let offline = call(
        &main,
        "memory_correct",
        json!({"request": {"id": "mem-0000000000000101", "content": "Clara calls me Sam."}}),
        local_origin(),
    )
    .unwrap_err();
    assert_eq!(offline["code"], "offline", "{offline}");
    for id in ["", "../health", "mem-0000000000000101", "eff-ZZ"] {
        let refused = call(
            &main,
            "rsb_undo",
            json!({"request": {"id": id}}),
            local_origin(),
        )
        .unwrap_err();
        assert_eq!(refused["code"], "invalid_id", "{id}: {refused}");
    }
    for (id, content) in [
        ("eff-0000000000000002", "x"),
        ("mem-0000000000000101", "   "),
    ] {
        let refused = call(
            &main,
            "memory_correct",
            json!({"request": {"id": id, "content": content}}),
            local_origin(),
        )
        .unwrap_err();
        assert_ne!(refused["code"], "offline", "{id}: {refused}");
    }
    let smuggled = call(
        &main,
        "memory_correct",
        json!({"request": {"id": "mem-0000000000000101", "content": "x", "tags": ["person:Eve"]}}),
        local_origin(),
    )
    .unwrap_err();
    assert_ne!(
        smuggled["code"], "offline",
        "an unknown field never reaches Vestige: {smuggled}"
    );
}

#[test]
fn the_controls_are_denied_outside_the_main_window_and_to_the_dashboard_page() {
    let app = app();
    for label in ["permit-review", "untrusted", "main-evil"] {
        let other = window(&app, label);
        for cmd in ["memory_correct", "rsb_undo"] {
            let error = call(&other, cmd, json!({}), local_origin()).unwrap_err();
            assert!(
                error.as_str().is_some_and(|v| v.contains("not allowed")),
                "{label}/{cmd}: {error}"
            );
        }
    }
    let main = window(&app, "main");
    for origin in ["http://127.0.0.1:3927", "https://evil.example"] {
        for cmd in ["memory_correct", "rsb_undo"] {
            let error = call(&main, cmd, json!({}), origin).unwrap_err();
            assert!(
                error.as_str().is_some_and(|v| v.contains("not allowed")),
                "{origin}/{cmd}: {error}"
            );
        }
    }
}
