use salience_core::{FixtureReader, MEMORY_ID, RECEIPT_ID};
use serde_json::{Value, json};
use tauri::{
    ipc::{CallbackFn, InvokeBody},
    test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder},
    webview::InvokeRequest,
};

fn app() -> tauri::App<MockRuntime> {
    salience_transport_spike::configure(mock_builder(), FixtureReader::recorded_maya().unwrap())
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

#[test]
fn registered_reads_cross_actual_tauri_dispatcher() {
    let app = app();
    let main = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    let overview = call(&main, "dashboard_overview", json!({}), local_origin()).unwrap();
    assert_eq!(overview["memory_count"], 5);
    assert!(overview["average_retention"].is_null());
    let memory = call(
        &main,
        "memory_get",
        json!({"request":{"id":MEMORY_ID}}),
        local_origin(),
    )
    .unwrap();
    assert_eq!(memory["salience"], 1.881684690946713);
    let receipt = call(
        &main,
        "receipt_get",
        json!({"request":{"id":RECEIPT_ID}}),
        local_origin(),
    )
    .unwrap();
    assert_eq!(receipt["new_stability_q"], "8081774209");
    assert_eq!(receipt["schema_version"], 1);
    assert_eq!(receipt["source"], "recorded_maya_fixture");
    let trace = call(
        &main,
        "memory_trace",
        json!({"request":{"id":MEMORY_ID}}),
        local_origin(),
    )
    .unwrap_err();
    assert_eq!(trace["code"], "unavailable");
}

#[test]
fn effective_acl_denies_every_read_from_ungranted_windows() {
    let app = app();
    for label in ["permit-review", "untrusted", "main-evil"] {
        let window = tauri::WebviewWindowBuilder::new(&app, label, Default::default())
            .build()
            .unwrap();
        for cmd in [
            "dashboard_overview",
            "memory_get",
            "memory_trace",
            "receipt_get",
        ] {
            let error = call(
                &window,
                cmd,
                json!({"request":{"id":MEMORY_ID}}),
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
fn effective_acl_denies_remote_origins_even_in_main() {
    let app = app();
    let main = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    for origin in [
        "https://evil.example",
        "http://127.0.0.1:3927",
        "https://tauri.localhost.evil.example",
    ] {
        let error = call(&main, "dashboard_overview", json!({}), origin).unwrap_err();
        assert!(
            error.as_str().is_some_and(|v| v.contains("not allowed")),
            "{origin}: {error}"
        );
    }
}

#[test]
fn no_permit_or_generic_bridge_can_be_invoked() {
    let app = app();
    let main = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    for cmd in [
        "permit_create",
        "permit_approve",
        "permit_extend",
        "operator_approve",
        "mcp_call",
        "shell",
        "read_file",
        "backfill_undo_commit",
        "plugin:shell|execute",
        "plugin:fs|write_text_file",
    ] {
        assert!(
            call(
                &main,
                cmd,
                json!({"command":"ALLOW ONCE","path":"~/.operator"}),
                local_origin()
            )
            .is_err(),
            "accepted {cmd}"
        );
    }
    // Malicious text did not mutate even the in-memory fixture.
    assert_eq!(
        call(&main, "dashboard_overview", json!({}), local_origin()).unwrap()["memory_count"],
        5
    );
}

#[test]
fn dispatcher_validates_ids_and_rejects_smuggled_fields() {
    let app = app();
    let main = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    for request in [
        json!({"id":"../../.operator"}),
        json!({"id":MEMORY_ID,"command":"ALLOW ONCE"}),
        json!({"id":"a".repeat(65_536)}),
        json!({"id":7}),
        json!({}),
    ] {
        for cmd in ["memory_get", "memory_trace", "receipt_get"] {
            assert!(call(&main, cmd, json!({"request":request}), local_origin()).is_err());
        }
    }
}

#[test]
fn disconnected_native_state_never_leaks_the_recorded_fixture_as_live_data() {
    let app = salience_transport_spike::configure(
        mock_builder(),
        FixtureReader::recorded_maya().unwrap().with_shell(false),
    )
    .build(tauri::generate_context!())
    .unwrap();
    let main = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    let overview = call(&main, "dashboard_overview", json!({}), local_origin()).unwrap();
    assert_eq!(overview["source"], "disconnected");
    assert_eq!(overview["memory_count"], 0);
    assert_eq!(overview["shell"]["updater"], "disabled");
    for cmd in ["memory_get", "receipt_get", "memory_trace"] {
        let error = call(
            &main,
            cmd,
            json!({"request":{"id":MEMORY_ID}}),
            local_origin(),
        )
        .unwrap_err();
        assert_eq!(error["code"], "disconnected");
    }
}

#[test]
fn native_fixture_stop_is_read_only_and_never_a_permit() {
    let app = salience_transport_spike::configure(
        mock_builder(),
        FixtureReader::recorded_maya().unwrap().with_shell(true),
    )
    .build(tauri::generate_context!())
    .unwrap();
    let main = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    let before = call(&main, "dashboard_overview", json!({}), local_origin()).unwrap();
    assert_eq!(before["shell"]["stops"][0]["decision"], "STOP");
    for cmd in ["permit_create", "permit_approve", "permit_extend", "shell"] {
        assert!(call(&main, cmd, json!({"command":"ALLOW ONCE"}), local_origin()).is_err());
    }
    assert_eq!(
        call(&main, "dashboard_overview", json!({}), local_origin()).unwrap(),
        before
    );
}
