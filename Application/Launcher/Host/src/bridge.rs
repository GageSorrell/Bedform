//! CXX bridge to the C++23 launcher core. Requests and events cross as protocol JSON text.

use std::path::Path;

#[cxx::bridge(namespace = "bedform::launcher::bridge")]
mod ffi {
    extern "Rust" {
        type EventSink;

        fn publish(self: &EventSink, event: &str);
    }

    unsafe extern "C++" {
        include!("Bridge.hpp");

        type CoreHandle;

        fn open_core(
            database: &str,
            state_directory: &str,
            probe_step_delay_ms: u32,
            sink: Box<EventSink>,
        ) -> Result<UniquePtr<CoreHandle>>;
        fn handle(self: &CoreHandle, request: &str) -> String;
        fn shutdown(self: &CoreHandle);
        fn state_directory(self: &CoreHandle) -> String;
    }
}

// SAFETY: every `CoreHandle` method is internally synchronised (see Native/Include/Bedform/Launcher/Core.hpp),
// and the handle owns no thread-affine resources.
unsafe impl Send for ffi::CoreHandle {}
// SAFETY: as above; shared references only reach thread-safe const methods.
unsafe impl Sync for ffi::CoreHandle {}

type EventCallback = dyn Fn(&str) + Send + Sync + 'static;

/// Receives serialized core events. The core may call it from several worker threads at once.
pub struct EventSink {
    callback: Box<EventCallback>,
}

impl EventSink {
    fn publish(&self, event: &str) {
        (self.callback)(event);
    }
}

/// Which state database a core owns.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Database {
    Application,
    Agent,
}

impl Database {
    fn as_str(self) -> &'static str {
        match self {
            Self::Application => "application",
            Self::Agent => "agent",
        }
    }
}

/// An open native core. Dropping it shuts the core down and joins its workers.
pub struct NativeCore {
    handle: cxx::UniquePtr<ffi::CoreHandle>,
}

impl NativeCore {
    /// Opens a core. `state_directory` of `None` selects the platform's per-user default, honouring
    /// `BEDFORM_LAUNCHER_STATE_DIR` / `BEDFORM_AGENT_STATE_DIR`.
    pub fn open(
        database: Database,
        state_directory: Option<&Path>,
        probe_step_delay_ms: u32,
        on_event: impl Fn(&str) + Send + Sync + 'static,
    ) -> Result<Self, String> {
        let directory = match state_directory {
            Some(path) => path
                .to_str()
                .ok_or_else(|| "invalid_request: the state directory is not valid Unicode".to_owned())?,
            None => "",
        };
        let sink = Box::new(EventSink {
            callback: Box::new(on_event),
        });
        ffi::open_core(database.as_str(), directory, probe_step_delay_ms, sink)
            .map(|handle| Self { handle })
            .map_err(|error| error.what().to_owned())
    }

    /// Handles one protocol request and returns the core's response text.
    pub fn request(&self, request: &str) -> String {
        self.handle.handle(request)
    }

    /// Cancels running tasks and stops event delivery. Idempotent.
    pub fn shutdown(&self) {
        self.handle.shutdown();
    }

    pub fn state_directory(&self) -> String {
        self.handle.state_directory()
    }
}

impl Drop for NativeCore {
    fn drop(&mut self) {
        if !self.handle.is_null() {
            self.handle.shutdown();
        }
    }
}
