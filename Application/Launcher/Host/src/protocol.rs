//! Host-side protocol identifiers. They mirror Contract/Protocol.json; the contract tests compare them.

/// Protocol version spoken by this host and its core.
pub const PROTOCOL_VERSION: u64 = 1;

/// Tauri event on which core operation events are republished to the frontend.
pub const OPERATION_EVENT: &str = "bedform:operation-event";

/// Tauri command names. They equal the command functions registered in `configure`.
pub mod command {
    pub const OPERATION_REQUEST: &str = "operation_request";
    pub const LAUNCHER_SESSION: &str = "launcher_session";
    pub const SELF_TEST_REPORT: &str = "self_test_report";
}

/// Environment variables the host reads at startup.
pub mod environment {
    /// Path of a JSON report file; enables the end-to-end self-test and exits after reporting.
    pub const SELF_TEST_REPORT: &str = "BEDFORM_LAUNCHER_SELF_TEST";
}
