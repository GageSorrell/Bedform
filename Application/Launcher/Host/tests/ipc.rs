//! Tauri IPC → command → CXX → C++ core → event path, exercised through Tauri's mock runtime.

use std::sync::mpsc;
use std::time::Duration;

use bedform_launcher::protocol::{OPERATION_EVENT, PROTOCOL_VERSION, command};
use bedform_launcher::{LauncherConfig, LauncherSession, configure};
use serde_json::{Value, json};
use tauri::Listener;
use tauri::ipc::{CallbackFn, InvokeBody};
use tauri::test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder, mock_context, noop_assets};
use tauri::webview::InvokeRequest;

struct Harness {
    _state: tempfile::TempDir,
    app: tauri::App<MockRuntime>,
    webview: tauri::WebviewWindow<MockRuntime>,
}

fn harness() -> Harness {
    let state = tempfile::tempdir().expect("temporary directory");
    let config = LauncherConfig {
        state_directory: Some(state.path().to_path_buf()),
        self_test_report: None,
        probe_step_delay_ms: 5,
    };
    let mut app = configure(mock_builder(), config)
        .build(mock_context(noop_assets()))
        .expect("the mock app builds");
    // Tauri runs the setup hook (which opens the core) when the event loop starts; one mock iteration
    // starts it without blocking.
    #[allow(deprecated)]
    app.run_iteration(|_, _| {});
    let webview = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .expect("the mock window builds");
    Harness {
        _state: state,
        app,
        webview,
    }
}

fn invoke(harness: &Harness, cmd: &str, body: Value) -> Result<Value, Value> {
    let url = if cfg!(windows) {
        "http://tauri.localhost"
    } else {
        "tauri://localhost"
    };
    get_ipc_response(
        &harness.webview,
        InvokeRequest {
            cmd: cmd.into(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: url.parse().expect("valid URL"),
            body: InvokeBody::Json(body),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.to_owned(),
        },
    )
    .map(|body| body.deserialize::<Value>().expect("JSON response"))
}

fn request(harness: &Harness, operation: &str, input: Value) -> Value {
    invoke(
        harness,
        command::OPERATION_REQUEST,
        json!({ "request": { "protocol": PROTOCOL_VERSION, "operation": operation, "input": input } }),
    )
    .expect("operation_request resolves with the core's response")
}

#[test]
fn queries_round_trip_through_the_core() {
    let harness = harness();
    let describe = request(&harness, "core.describe", json!({}));
    assert_eq!(describe["ok"], true);
    assert_eq!(describe["operation"], "core.describe");
    assert_eq!(describe["result"]["protocol"], PROTOCOL_VERSION);
    assert_eq!(describe["result"]["coreVersion"], env!("CARGO_PKG_VERSION"));
    assert_eq!(describe["result"]["database"], "application");
    assert_eq!(describe["result"]["stateSchemaVersion"], 2);
    let state_directory = describe["result"]["stateDirectory"]
        .as_str()
        .expect("the state directory is text");
    assert_eq!(
        std::path::Path::new(state_directory),
        harness._state.path(),
        "the core reports the configured state directory"
    );

    let servers = request(&harness, "servers.list", json!({}));
    assert_eq!(servers["result"], json!({ "servers": [] }));
}

#[test]
fn structured_errors_reach_the_frontend_unchanged() {
    let harness = harness();
    let unsupported = request(
        &harness,
        "pairing.begin",
        json!({ "host": "example.invalid", "port": 443 }),
    );
    assert_eq!(unsupported["ok"], false);
    assert_eq!(unsupported["error"]["code"], "unsupported");

    let invalid = invoke(
        &harness,
        command::OPERATION_REQUEST,
        json!({ "request": "not an object" }),
    )
    .expect("the core answers malformed requests");
    assert_eq!(invalid["error"]["code"], "invalid_request");
}

#[test]
fn tasks_publish_progress_and_completion_events() {
    let harness = harness();
    let (sender, receiver) = mpsc::channel::<Value>();
    harness.app.listen_any(OPERATION_EVENT, move |event| {
        let payload: Value = serde_json::from_str(event.payload()).expect("event payload is JSON");
        let _ = sender.send(payload);
    });

    let accepted = request(&harness, "diagnostics.probe", json!({ "steps": 3 }));
    assert_eq!(accepted["ok"], true);
    let operation_id = accepted["operationId"].as_str().expect("operation ID").to_owned();

    let mut types = Vec::new();
    while types.last().map(String::as_str) != Some("completed") {
        let event = receiver
            .recv_timeout(Duration::from_secs(20))
            .expect("the core publishes every event");
        assert_eq!(event["operationId"], operation_id.as_str());
        assert_eq!(event["sequence"], types.len());
        types.push(event["type"].as_str().expect("event type").to_owned());
        if types.last().map(String::as_str) == Some("completed") {
            assert_eq!(event["result"], json!({ "steps": 3, "stateSchemaVersion": 2 }));
        }
    }

    assert_eq!(
        types,
        ["started", "progress", "progress", "progress", "completed"]
    );

    let record = request(&harness, "operations.get", json!({ "operationId": operation_id }));
    assert_eq!(record["result"]["state"], "completed");
}

#[test]
fn session_reports_protocol_and_guards_the_self_test() {
    let harness = harness();
    let session: LauncherSession =
        serde_json::from_value(invoke(&harness, command::LAUNCHER_SESSION, json!({})).expect("session"))
            .expect("session shape");
    assert_eq!(
        session,
        LauncherSession {
            protocol: PROTOCOL_VERSION,
            host_version: env!("CARGO_PKG_VERSION").to_owned(),
            self_test: false,
        }
    );

    let refused = invoke(
        &harness,
        command::SELF_TEST_REPORT,
        json!({ "report": { "passed": true } }),
    );
    assert!(
        refused.is_err(),
        "self_test_report must be refused outside self-test sessions"
    );
}
