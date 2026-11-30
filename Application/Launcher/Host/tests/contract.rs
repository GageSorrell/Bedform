//! Host contract tests: host identifiers against Contract/Protocol.json, version agreement, and the
//! shared request fixtures sent through the CXX bridge to the core.

use std::fs;
use std::path::PathBuf;

use bedform_launcher::bridge::{Database, NativeCore};
use bedform_launcher::protocol::{OPERATION_EVENT, PROTOCOL_VERSION, command};
use serde_json::Value;

fn workspace() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..")
}

fn read_json(relative: &str) -> Value {
    let text = fs::read_to_string(workspace().join(relative)).expect("readable contract file");
    serde_json::from_str(&text).expect("contract file is JSON")
}

#[test]
fn host_identifiers_match_the_manifest() {
    let manifest = read_json("Contract/Protocol.json");
    assert_eq!(manifest["protocol"], PROTOCOL_VERSION);
    assert_eq!(manifest["event"], OPERATION_EVENT);
    assert_eq!(
        manifest["commands"]["operationRequest"],
        command::OPERATION_REQUEST
    );
    assert_eq!(manifest["commands"]["launcherSession"], command::LAUNCHER_SESSION);
    assert_eq!(manifest["commands"]["selfTestReport"], command::SELF_TEST_REPORT);
}

#[test]
fn host_version_matches_the_workspace() {
    let package = read_json("package.json");
    assert_eq!(package["version"], env!("CARGO_PKG_VERSION"));
    assert_eq!(read_json("Host/tauri.conf.json")["version"], "../package.json");
}

#[test]
fn request_fixtures_cross_the_bridge_with_the_expected_outcome() {
    let state = tempfile::tempdir().expect("temporary directory");
    let core = NativeCore::open(Database::Application, Some(state.path()), 1, |_| {}).expect("core opens");
    let fixtures = read_json("Contract/Fixture/Messages.json");
    let manifest = read_json("Contract/Protocol.json");
    for fixture in fixtures["requests"].as_array().expect("request fixtures") {
        let name = fixture["name"].as_str().unwrap_or_default();
        let response: Value =
            serde_json::from_str(&core.request(&fixture["message"].to_string())).expect("response is JSON");
        if fixture["valid"] == true {
            let operation = fixture["message"]["operation"].as_str().expect("operation");
            let available = manifest["operations"][operation]["available"] == true;
            if available {
                assert!(
                    response["ok"] == true || response["error"]["code"] == "not_found",
                    "fixture {name}: {response}"
                );
            } else {
                assert_eq!(response["error"]["code"], "unsupported", "fixture {name}");
            }
        } else {
            assert_eq!(response["ok"], false, "fixture {name}");
            assert_eq!(response["error"]["code"], fixture["code"], "fixture {name}");
        }
    }
}

#[test]
fn the_agent_database_is_separate() {
    let state = tempfile::tempdir().expect("temporary directory");
    let agent = NativeCore::open(Database::Agent, Some(state.path()), 1, |_| {}).expect("agent core opens");
    let describe: Value =
        serde_json::from_str(&agent.request(r#"{"protocol":1,"operation":"core.describe","input":{}}"#))
            .unwrap();
    assert_eq!(describe["result"]["database"], "agent");
    drop(agent);
    assert!(state.path().join("agent.sqlite3").exists());

    let relative = NativeCore::open(
        Database::Application,
        Some(std::path::Path::new("relative")),
        1,
        |_| {},
    );
    let error = relative.err().expect("a relative state directory is refused");
    assert!(error.starts_with("invalid_request:"), "{error}");
}
