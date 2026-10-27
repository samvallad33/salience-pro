use salience_core::companion::Ai;
use salience_core::owner::Owner;
use salience_transport_spike::Host;
use serde_json::{Value, json};
use tauri::{
    ipc::{CallbackFn, InvokeBody},
    test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder},
    webview::InvokeRequest,
};

/// Test key store: memory only, never the real Keychain.
#[derive(Default)]
struct MemoryKeys(std::sync::Mutex<Option<String>>);
impl salience_transport_spike::KeyStore for MemoryKeys {
    fn save(&self, key: &str) -> Result<(), String> {
        *self.0.lock().unwrap() = Some(key.into());
        Ok(())
    }
    fn load(&self) -> Option<String> {
        self.0.lock().unwrap().clone()
    }
    fn clear(&self) -> Result<(), String> {
        *self.0.lock().unwrap() = None;
        Ok(())
    }
}

const COMMANDS: [&str; 10] = [
    "memories_field",
    "ai_key_set",
    "ai_key_clear",
    "companion_turn",
    "owner_status",
    "memories_recent",
    "owner_memory",
    "rsb_receipts",
    "rsb_preview",
    "dashboard_open",
];

/// A port nothing listens on: every read must say "offline", never invent data.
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
        ai: std::sync::RwLock::new(Ai::new("http://127.0.0.1:9", None)),
        keys: Box::new(MemoryKeys::default()),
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
fn disconnected_owner_reports_offline_and_never_fabricates() {
    let app = app();
    let main = window(&app, "main");
    let status = call(&main, "owner_status", json!({}), local_origin()).unwrap();
    assert_eq!(status["connected"], false);
    assert!(status["health"].is_null());
    assert_eq!(status["error"]["code"], "offline");
    for cmd in ["memories_recent", "rsb_receipts"] {
        let error = call(&main, cmd, json!({}), local_origin()).unwrap_err();
        assert_eq!(error["code"], "offline", "{cmd}");
    }
    let id = json!({"request":{"id":"mem-00000000000ab6db"}});
    for cmd in ["owner_memory", "rsb_preview"] {
        let error = call(&main, cmd, id.clone(), local_origin()).unwrap_err();
        assert_eq!(error["code"], "offline", "{cmd}");
    }
}

#[test]
fn a_turn_without_an_ai_key_says_so_and_saves_nothing() {
    let app = app();
    let main = window(&app, "main");
    let status = call(&main, "owner_status", json!({}), local_origin()).unwrap();
    assert_eq!(status["ai"], false);
    let request = json!({"request": {"message": "Maya has a peanut allergy", "history": [], "today": "Saturday"}});
    let error = call(&main, "companion_turn", request, local_origin()).unwrap_err();
    assert_eq!(error["code"], "ai_key_missing");
    let smuggled = json!({"request": {"message": "hi", "history": [], "today": "x", "model": "claude-opus-5-5"}});
    let error = call(&main, "companion_turn", smuggled, local_origin()).unwrap_err();
    assert_ne!(
        error["code"], "ai_key_missing",
        "unknown fields are refused before any work"
    );
}

#[test]
fn a_pasted_key_turns_talk_on_and_is_never_echoed() {
    let app = app();
    let main = window(&app, "main");
    let key = "sk-test-0123456789abcdefghij";
    for bad in [
        "",
        "short",
        "has spaces in the middle of it ok",
        "sk-\n0123456789abcdefghijk",
    ] {
        let request = json!({"request": {"key": bad}});
        assert!(
            call(&main, "ai_key_set", request, local_origin()).is_err(),
            "{bad:?}"
        );
    }
    let set = call(
        &main,
        "ai_key_set",
        json!({"request": {"key": key}}),
        local_origin(),
    )
    .unwrap();
    assert_eq!(set, true);
    let status = call(&main, "owner_status", json!({}), local_origin()).unwrap();
    assert_eq!(status["ai"], true);
    assert!(
        !status.to_string().contains(key),
        "the key never leaves Rust"
    );
    assert_eq!(
        call(&main, "ai_key_clear", json!({}), local_origin()).unwrap(),
        false
    );
    let status = call(&main, "owner_status", json!({}), local_origin()).unwrap();
    assert_eq!(status["ai"], false);
}

#[test]
fn effective_acl_denies_every_live_command_from_ungranted_windows() {
    let app = app();
    for label in ["permit-review", "untrusted", "main-evil"] {
        let other = window(&app, label);
        for cmd in COMMANDS {
            let error = call(
                &other,
                cmd,
                json!({"request":{"id":"mem-00000000000ab6db"}}),
                local_origin(),
            )
            .unwrap_err();
            assert!(
                error.as_str().is_some_and(|v| v.contains("not allowed")),
                "{label}/{cmd}: {error}"
            );
        }
    }
}

#[test]
fn the_dashboard_page_itself_cannot_invoke_the_host() {
    let app = app();
    let main = window(&app, "main");
    for origin in [
        "http://127.0.0.1:3927",
        "https://evil.example",
        "https://tauri.localhost.evil.example",
    ] {
        for cmd in COMMANDS {
            let error = call(&main, cmd, json!({}), origin).unwrap_err();
            assert!(
                error.as_str().is_some_and(|v| v.contains("not allowed")),
                "{origin}/{cmd}: {error}"
            );
        }
    }
}

#[test]
fn no_apply_undo_permit_or_generic_bridge_exists() {
    let app = app();
    let main = window(&app, "main");
    for cmd in [
        "backfill_run",
        "backfill_undo_commit",
        "permit_approve",
        "mcp_call",
        "shell",
        "plugin:shell|execute",
    ] {
        assert!(
            call(&main, cmd, json!({"command":"ALLOW ONCE"}), local_origin()).is_err(),
            "accepted {cmd}"
        );
    }
}

#[test]
fn bad_handles_and_smuggled_fields_never_reach_the_owner() {
    let app = app();
    let main = window(&app, "main");
    for request in [
        json!({"id":"../../api/health"}),
        json!({"id":"mem-00000000000ab6db","dry_run":false}),
        json!({"id":"a".repeat(65_536)}),
        json!({"id":7}),
        json!({}),
    ] {
        for cmd in ["owner_memory", "rsb_preview"] {
            let error = call(&main, cmd, json!({"request":request}), local_origin()).unwrap_err();
            assert_ne!(
                error["code"], "offline",
                "{cmd} reached the network with {request}"
            );
        }
    }
}
