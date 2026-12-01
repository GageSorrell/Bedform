//! Tauri 2 host for the Bedform desktop launcher. It owns window, command and event plumbing and
//! forwards typed operation requests to the C++23 core through CXX; the core owns validation,
//! persistence and operation execution.

pub mod bridge;
pub mod protocol;
#[cfg(windows)]
mod window_icon;

use std::path::PathBuf;
use std::sync::{Arc, OnceLock};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, Runtime, State};

use crate::bridge::{Database, NativeCore};
use crate::protocol::{OPERATION_EVENT, PROTOCOL_VERSION, environment};

/// Startup settings for the host.
#[derive(Clone, Debug, Default)]
pub struct LauncherConfig {
    /// Explicit state directory; `None` lets the core choose the per-user default.
    pub state_directory: Option<PathBuf>,
    /// When set, the frontend runs its end-to-end self-test and the host writes the report here.
    pub self_test_report: Option<PathBuf>,
    /// Delay between diagnostic probe steps, in milliseconds.
    pub probe_step_delay_ms: u32,
}

impl LauncherConfig {
    /// Reads the configuration from the process environment.
    pub fn from_environment() -> Self {
        Self {
            state_directory: None,
            self_test_report: std::env::var_os(environment::SELF_TEST_REPORT)
                .filter(|value| !value.is_empty())
                .map(PathBuf::from),
            probe_step_delay_ms: 40,
        }
    }
}

/// The open core, shared by command handlers.
pub struct CoreState(pub Arc<NativeCore>);

/// Session facts the frontend asks for at startup.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LauncherSession {
    pub protocol: u64,
    pub host_version: String,
    pub self_test: bool,
}

struct SelfTestState(Option<PathBuf>);

/// The exit code that the launcher exits with once its windows are destroyed, when set.
///
/// Exiting with [`AppHandle::exit`] while a window is open ends the process without closing its WebView2
/// controller, so the WebView2 browser process later fails to unregister its window class
/// (`Chrome_WidgetWin_0`, error 1412) and logs an error. The launcher therefore destroys its windows first,
/// which closes their controllers, and exits with this code when Tauri reports that the last one is gone.
struct PendingExit(OnceLock<i32>);

/// Forwards one protocol request to the core and returns its response message.
#[tauri::command]
async fn operation_request(core: State<'_, CoreState>, request: Value) -> Result<Value, String> {
    let core = Arc::clone(&core.0);
    let text = request.to_string();
    let response = tauri::async_runtime::spawn_blocking(move || core.request(&text))
        .await
        .map_err(|error| format!("internal: the core request did not complete: {error}"))?;
    serde_json::from_str(&response)
        .map_err(|error| format!("internal: the core returned invalid JSON: {error}"))
}

#[tauri::command]
fn launcher_session(self_test: State<'_, SelfTestState>) -> LauncherSession {
    LauncherSession {
        protocol: PROTOCOL_VERSION,
        host_version: env!("CARGO_PKG_VERSION").to_owned(),
        self_test: self_test.0.is_some(),
    }
}

/// Writes the frontend's self-test report and exits; only available when the self-test is enabled.
#[tauri::command]
fn self_test_report<R: Runtime>(
    app: AppHandle<R>,
    self_test: State<'_, SelfTestState>,
    pending_exit: State<'_, PendingExit>,
    report: Value,
) -> Result<(), String> {
    let path = self_test
        .0
        .as_ref()
        .ok_or("the self-test is not enabled for this session")?;
    let passed = report.get("passed").and_then(Value::as_bool).unwrap_or(false);
    let text = serde_json::to_string_pretty(&report).map_err(|error| error.to_string())?;
    std::fs::write(path, text).map_err(|error| format!("cannot write the self-test report: {error}"))?;
    exit_after_closing_windows(&app, &pending_exit, if passed { 0 } else { 1 });
    Ok(())
}

/// Destroys every window and exits with `code` once they are gone; see [`PendingExit`]. Exits at once
/// when no window remains to destroy.
fn exit_after_closing_windows<R: Runtime>(app: &AppHandle<R>, pending_exit: &PendingExit, code: i32) {
    if pending_exit.0.set(code).is_err() {
        return;
    }
    let windows = app.webview_windows();
    let destroying = windows.values().filter(|window| window.destroy().is_ok()).count();
    if destroying == 0 {
        app.exit(code);
    }
}

/// Registers the launcher's commands and opens its core during setup.
pub fn configure<R: Runtime>(builder: tauri::Builder<R>, config: LauncherConfig) -> tauri::Builder<R> {
    builder
        .invoke_handler(tauri::generate_handler![
            operation_request,
            launcher_session,
            self_test_report
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            let core = NativeCore::open(
                Database::Application,
                config.state_directory.as_deref(),
                config.probe_step_delay_ms,
                move |event| publish_event(&handle, event),
            )?;
            app.manage(CoreState(Arc::new(core)));
            app.manage(SelfTestState(config.self_test_report.clone()));
            app.manage(PendingExit(OnceLock::new()));
            Ok(())
        })
}

fn publish_event<R: Runtime>(app: &AppHandle<R>, event: &str) {
    match serde_json::from_str::<Value>(event) {
        Ok(payload) => {
            if let Err(error) = app.emit(OPERATION_EVENT, payload) {
                eprintln!("bedform-launcher: cannot publish an operation event: {error}");
            }
        }
        Err(error) => eprintln!("bedform-launcher: the core published invalid JSON: {error}"),
    }
}

/// Stops the core's workers before the process exits.
pub fn shutdown<R: Runtime>(app: &AppHandle<R>) {
    if let Some(core) = app.try_state::<CoreState>() {
        core.0.shutdown();
    }
}

/// Runs the desktop application.
pub fn run() {
    configure(tauri::Builder::default(), LauncherConfig::from_environment())
        .build(tauri::generate_context!())
        .unwrap_or_else(|error| {
            eprintln!("bedform-launcher: cannot start: {error}");
            std::process::exit(1);
        })
        .run(|app, event| match event {
            #[cfg(windows)]
            tauri::RunEvent::Ready => {
                app.webview_windows().values().for_each(window_icon::apply);
                window_icon::watch_theme(app);
            }
            #[cfg(windows)]
            tauri::RunEvent::WindowEvent {
                label,
                event: tauri::WindowEvent::ScaleFactorChanged { .. } | tauri::WindowEvent::ThemeChanged(_),
                ..
            } => {
                if let Some(window) = app.get_webview_window(&label) {
                    window_icon::apply(&window);
                }
            }
            tauri::RunEvent::ExitRequested { code: None, api, .. } => {
                // The last window was destroyed for a pending exit: exit with its code instead of 0.
                if let Some(code) = app
                    .try_state::<PendingExit>()
                    .and_then(|pending| pending.0.get().copied())
                {
                    api.prevent_exit();
                    app.exit(code);
                }
            }
            tauri::RunEvent::Exit => shutdown(app),
            _ => {}
        });
}
