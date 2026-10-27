//! Choosing the AI that answers in Talk: any provider, a free model on this Mac
//! first, and the same least-privilege rules as every other live command.
use salience_core::companion::Ai;
use salience_core::owner::Owner;
use salience_transport_spike::Host;
use serde_json::{Value, json};
use tauri::{
    ipc::{CallbackFn, InvokeBody},
    test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder},
    webview::InvokeRequest,
};

/// One key per service, like the Keychain items the app keeps.
#[derive(Default)]
struct MemoryKeys(std::sync::Mutex<std::collections::HashMap<String, String>>);
impl salience_transport_spike::KeyStore for MemoryKeys {
    fn save(&self, key: &str) -> Result<(), String> {
        self.save_for(salience_transport_spike::CLAUDE_ACCOUNT, key)
    }
    fn load(&self) -> Option<String> {
        self.load_for(salience_transport_spike::CLAUDE_ACCOUNT)
    }
    fn clear(&self) -> Result<(), String> {
        self.clear_for(salience_transport_spike::CLAUDE_ACCOUNT)
    }
    fn save_for(&self, account: &str, key: &str) -> Result<(), String> {
        self.0.lock().unwrap().insert(account.into(), key.into());
        Ok(())
    }
    fn load_for(&self, account: &str) -> Option<String> {
        self.0.lock().unwrap().get(account).cloned()
    }
    fn clear_for(&self, account: &str) -> Result<(), String> {
        self.0.lock().unwrap().remove(account);
        Ok(())
    }
}

const COMMANDS: [&str; 6] = [
    "ai_provider_set",
    "local_ai_status",
    "local_ai_pull",
    "local_ai_progress",
    "agents_status",
    "agents_connect",
];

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
fn a_free_local_model_turns_talk_on_without_any_key() {
    let app = app();
    let main = window(&app, "main");
    let url = format!("http://127.0.0.1:{}", closed_port());
    let set = call(
        &main,
        "ai_provider_set",
        json!({"request": {"kind": "ollama", "url": url, "model": "qwen3.5:9b"}}),
        local_origin(),
    )
    .unwrap();
    assert_eq!(set, true);
    let status = call(&main, "owner_status", json!({}), local_origin()).unwrap();
    assert_eq!(status["ai"], true);
    assert_eq!(status["provider"]["kind"], "ollama");
    assert_eq!(status["provider"]["model"], "qwen3.5:9b");
    assert_eq!(status["provider"]["hasKey"], false);
    // Nothing answers at that address: the turn says the free AI isn't running, it never invents a reply.
    let request = json!({"request": {"message": "Maya has a peanut allergy", "history": [], "today": "Sunday"}});
    let error = call(&main, "companion_turn", request, local_origin()).unwrap_err();
    assert_eq!(error["code"], "ai_offline");
}

#[test]
fn a_provider_with_bad_fields_is_refused() {
    let app = app();
    let main = window(&app, "main");
    for request in [
        json!({"kind": "ollama", "model": "qwen 3.5; rm -rf"}),
        json!({"kind": "ollama", "url": "file:///etc/passwd"}),
        json!({"kind": "open_ai", "url": "https://openrouter.ai/api"}),
        json!({"kind": "ollama", "model": "qwen3.5:9b", "endpoint": "smuggled"}),
        json!({"kind": "gemini"}),
    ] {
        assert!(
            call(
                &main,
                "ai_provider_set",
                json!({"request": request.clone()}),
                local_origin()
            )
            .is_err(),
            "{request}"
        );
    }
    let status = call(&main, "owner_status", json!({}), local_origin()).unwrap();
    assert_eq!(status["provider"]["kind"], "anthropic", "nothing changed");
}

#[test]
fn an_openai_compatible_key_stays_in_rust() {
    let app = app();
    let main = window(&app, "main");
    let key = "sk-or-test-0123456789abcdefghij";
    call(
        &main,
        "ai_key_set",
        json!({"request": {"key": key, "kind": "open_ai", "url": "https://openrouter.ai/api"}}),
        local_origin(),
    )
    .unwrap();
    let set = call(
        &main,
        "ai_provider_set",
        json!({"request": {"kind": "open_ai", "url": "https://openrouter.ai/api", "model": "some/free-model"}}),
        local_origin(),
    )
    .unwrap();
    assert_eq!(set, true);
    let status = call(&main, "owner_status", json!({}), local_origin()).unwrap();
    assert_eq!(status["provider"]["kind"], "open_ai");
    assert_eq!(status["provider"]["hasKey"], true);
    assert!(
        !status.to_string().contains(key),
        "the key never leaves Rust"
    );
}

fn provider(main: &tauri::WebviewWindow<MockRuntime>, request: Value) -> Value {
    call(
        main,
        "ai_provider_set",
        json!({ "request": request }),
        local_origin(),
    )
    .unwrap();
    call(main, "owner_status", json!({}), local_origin()).unwrap()["provider"].clone()
}

#[test]
fn a_claude_key_never_goes_to_another_service() {
    let app = app();
    let main = window(&app, "main");
    call(
        &main,
        "ai_key_set",
        json!({"request": {"key": "sk-ant-test-0123456789abcdefghij"}}),
        local_origin(),
    )
    .unwrap();
    for url in [
        "https://api.groq.com/openai",
        "http://192.168.1.20:1234",
        "http://127.0.0.1:11434",
    ] {
        let now = provider(
            &main,
            json!({"kind": "open_ai", "url": url, "model": "some-model"}),
        );
        assert_eq!(now["hasKey"], false, "{url} got the Claude key");
    }
    let back = provider(&main, json!({"kind": "anthropic"}));
    assert_eq!(back["hasKey"], true, "Claude still has its own key");
}

#[test]
fn a_service_key_stays_with_its_own_address() {
    let app = app();
    let main = window(&app, "main");
    call(
        &main,
        "ai_key_set",
        json!({"request": {"key": "sk-or-test-0123456789abcdefghij", "kind": "open_ai", "url": "https://openrouter.ai/api/v1"}}),
        local_origin(),
    )
    .unwrap();
    let other = provider(
        &main,
        json!({"kind": "open_ai", "url": "https://api.groq.com/openai", "model": "m"}),
    );
    assert_eq!(other["hasKey"], false, "another address gets no key");
    let claude = provider(&main, json!({"kind": "anthropic"}));
    assert_eq!(
        claude["hasKey"], false,
        "Claude never gets the OpenRouter key"
    );
    let same = provider(
        &main,
        json!({"kind": "open_ai", "url": "https://openrouter.ai/api", "model": "m"}),
    );
    assert_eq!(
        same["hasKey"], true,
        "the same address, with or without /v1"
    );
    assert_eq!(same["url"], "https://openrouter.ai/api");
}

#[test]
fn the_free_model_never_takes_a_key_and_stays_on_this_mac() {
    let app = app();
    let main = window(&app, "main");
    let refused = call(
        &main,
        "ai_key_set",
        json!({"request": {"key": "sk-test-0123456789abcdefghij", "kind": "ollama"}}),
        local_origin(),
    );
    assert!(refused.is_err());
    for url in ["http://203.0.113.5:11434", "http://192.168.1.20:11434"] {
        let set = call(
            &main,
            "ai_provider_set",
            json!({"request": {"kind": "ollama", "url": url, "model": "qwen3.5:9b"}}),
            local_origin(),
        );
        assert!(set.is_err(), "{url} is not this Mac");
    }
}

#[test]
fn addresses_that_would_expose_a_key_are_refused() {
    let app = app();
    let main = window(&app, "main");
    for url in [
        "http://api.groq.com/openai",
        "https://api.openai.com@evil.example",
        "https://user:pass@openrouter.ai/api",
        "https://openrouter.ai/api?x=1",
        "https://openrouter.ai/api#frag",
        "ftp://openrouter.ai",
    ] {
        let set = call(
            &main,
            "ai_provider_set",
            json!({"request": {"kind": "open_ai", "url": url, "model": "m"}}),
            local_origin(),
        );
        assert!(set.is_err(), "{url}");
    }
    let claude_elsewhere = call(
        &main,
        "ai_provider_set",
        json!({"request": {"kind": "anthropic", "url": "https://claude-relay.example"}}),
        local_origin(),
    );
    assert!(
        claude_elsewhere.is_err(),
        "the Claude key only goes to Anthropic"
    );
    for url in [
        "http://localhost:1234",
        "http://192.168.1.20:1234",
        "https://api.groq.com/openai",
    ] {
        let set = call(
            &main,
            "ai_provider_set",
            json!({"request": {"kind": "open_ai", "url": url, "model": "m"}}),
            local_origin(),
        );
        assert!(set.is_ok(), "{url} is fine");
    }
}

#[test]
fn a_download_refuses_names_that_are_not_model_names() {
    let app = app();
    let main = window(&app, "main");
    for model in ["", "../../etc", "qwen3.5:9b && curl evil", &"x".repeat(200)] {
        assert!(
            call(
                &main,
                "local_ai_pull",
                json!({"request": {"model": model}}),
                local_origin()
            )
            .is_err(),
            "{model}"
        );
    }
}

#[test]
fn connect_refuses_anything_but_a_known_ai_and_smuggled_fields() {
    let app = app();
    let main = window(&app, "main");
    for request in [
        json!({"id": "../../Library/LaunchAgents/evil"}),
        json!({"id": "cursor", "config": "/etc/hosts"}),
        json!({"id": ""}),
    ] {
        assert!(
            call(
                &main,
                "agents_connect",
                json!({"request": request.clone()}),
                local_origin()
            )
            .is_err(),
            "{request}"
        );
    }
}

#[test]
fn the_new_commands_are_denied_outside_the_main_window_and_to_the_dashboard_page() {
    let app = app();
    for label in ["permit-review", "untrusted", "main-evil"] {
        let other = window(&app, label);
        for cmd in COMMANDS {
            let error = call(&other, cmd, json!({}), local_origin()).unwrap_err();
            assert!(
                error.as_str().is_some_and(|v| v.contains("not allowed")),
                "{label}/{cmd}: {error}"
            );
        }
    }
    let main = window(&app, "main");
    for origin in ["http://127.0.0.1:3927", "https://evil.example"] {
        for cmd in COMMANDS {
            let error = call(&main, cmd, json!({}), origin).unwrap_err();
            assert!(
                error.as_str().is_some_and(|v| v.contains("not allowed")),
                "{origin}/{cmd}: {error}"
            );
        }
    }
}
