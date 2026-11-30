//! Capture's typed v1 messages and ownership of renderer media.

use std::{io, path::PathBuf, sync::Arc, time::Duration};

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Clone, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Player {
    pub server_instance_id: String,
    pub entity_id: String,
    pub runtime_id: String,
    pub spawn: Spawn,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Spawn {
    Standalone,
    GameTest,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Session {
    pub run_id: String,
    pub session_id: String,
    pub generation: u64,
    pub player: Player,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Stamp {
    pub monotonic_ms: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tick: Option<u64>,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FrameTime {
    pub index: u64,
    pub at: Stamp,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub media_pts_us: Option<u64>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FrameRequest {
    pub session: Session,
    pub observed: Stamp,
    pub received_at_ms: f64,
    pub offsets_ms: Vec<f64>,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PixelFormat {
    Rgba8,
    Bgra8,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FrameDescriptor {
    pub frame: FrameTime,
    pub width: u32,
    pub height: u32,
    pub row_stride: u32,
    pub pixel_format: PixelFormat,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AudioDescriptor {
    pub at: Stamp,
    pub sample_rate: u32,
    pub channels: u32,
    pub frames: u32,
    pub sample_format: SampleFormat,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SampleFormat {
    F32leInterleaved,
}

struct Media<T> {
    description: T,
    bytes: Arc<[u8]>,
    release: Option<Box<dyn FnOnce() + Send + Sync>>,
}

impl<T> Drop for Media<T> {
    fn drop(&mut self) {
        if let Some(release) = self.release.take() {
            release();
        }
    }
}

/// Immutable media shared by simultaneous jobs. The provider is notified after the last clone.
pub struct MediaHandle<T>(Arc<Media<T>>);

impl<T> Clone for MediaHandle<T> {
    fn clone(&self) -> Self {
        Self(self.0.clone())
    }
}

impl<T> MediaHandle<T> {
    pub fn new(
        description: T,
        bytes: Arc<[u8]>,
        release: impl FnOnce() + Send + Sync + 'static,
    ) -> Self {
        Self(Arc::new(Media {
            description,
            bytes,
            release: Some(Box::new(release)),
        }))
    }

    pub fn description(&self) -> &T {
        &self.0.description
    }

    pub fn bytes(&self) -> &[u8] {
        &self.0.bytes
    }
}

pub type Frame = MediaHandle<FrameDescriptor>;
pub type Audio = MediaHandle<AudioDescriptor>;

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Output {
    pub directory: Option<PathBuf>,
    pub filename: Option<String>,
    pub template: Option<String>,
}

impl Output {
    /// Applies trigger defaults while letting either explicit naming field replace inherited naming.
    pub fn with_defaults(mut self, defaults: &Self) -> Self {
        if self.directory.is_none() {
            self.directory.clone_from(&defaults.directory);
        }
        if self.filename.is_none() && self.template.is_none() {
            self.filename.clone_from(&defaults.filename);
            self.template.clone_from(&defaults.template);
        }
        self
    }
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Screenshot {
    pub output: Output,
    pub offsets_ms: Option<Vec<f64>>,
    pub format: Option<String>,
}

impl Screenshot {
    /// Builds the request for the renderer receipt time, using one immediate offset by default.
    pub fn request(&self, session: Session, observed: Stamp, received_at_ms: f64) -> FrameRequest {
        FrameRequest {
            session,
            observed,
            received_at_ms,
            offsets_ms: self.offsets_ms.clone().unwrap_or_else(|| vec![0.0]),
        }
    }
}

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Clock {
    #[default]
    RealTime,
    Fixed,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Stop {
    #[default]
    Manual,
    Duration {
        duration_ms: f64,
    },
    Condition {
        condition: Value,
        max_wall_clock_ms: f64,
    },
    HistoryOnly,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Video {
    pub output: Output,
    pub container: Option<String>,
    pub codec: Option<String>,
    pub fps: Option<f64>,
    pub audio: bool,
    pub clock: Clock,
    pub stop: Stop,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Occurrence {
    pub name: String,
    pub activation: u64,
    pub observed: Stamp,
    pub activated: Stamp,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum WarningReason {
    RetentionClamp,
    HistoryUnavailable,
    HistoryWarmUp,
}

impl WarningReason {
    pub(crate) fn wire(self) -> &'static str {
        match self {
            Self::RetentionClamp => "retentionClamp",
            Self::HistoryUnavailable => "historyUnavailable",
            Self::HistoryWarmUp => "historyWarmUp",
        }
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Warning {
    pub reason: WarningReason,
    pub occurrence: Occurrence,
    pub requested_ms: f64,
    pub retention_ms: f64,
    pub available_ms: f64,
    pub effective_ms: f64,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LookBackResult {
    pub requested_ms: f64,
    pub retention_ms: f64,
    pub available_ms: f64,
    pub effective_ms: f64,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Interval {
    pub start_ms: f64,
    pub end_ms: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HistoryRequest {
    pub session: Session,
    pub epoch: u64,
    pub interval: Interval,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HistoricalFrame {
    pub frame: FrameTime,
    pub segment_id: String,
    pub keyframe: bool,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum ScreenshotPlan {
    Current {
        request: FrameRequest,
        screenshot: Screenshot,
    },
    Historical {
        epoch: u64,
        target_ms: f64,
        frames: Vec<HistoricalFrame>,
        screenshot: Screenshot,
    },
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct VideoPlan {
    pub video: Video,
    pub activated: Stamp,
    pub history: Option<HistoryRequest>,
    pub post: Option<Interval>,
    pub post_deadline_ms: Option<f64>,
    pub stop_condition: Option<Value>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WarningDelivery {
    pub session: Session,
    pub warning: Warning,
    pub sink: WarningSink,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum WarningSink {
    HostConsole,
    BdsConsole,
    Mcp,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CapturePlan {
    pub session: Session,
    pub occurrence: Occurrence,
    pub warnings: Vec<WarningDelivery>,
    pub screenshot: Option<ScreenshotPlan>,
    pub video: Option<VideoPlan>,
    pub look_back: Option<LookBackResult>,
    pub failure: Option<Failure>,
}

/// A decoded snapshot from a retention pin. Media owners can release a pin on the last lease drop.
#[derive(Default)]
pub struct HistoryMedia {
    pub epoch: u64,
    pub frames: Vec<Frame>,
    pub audio: Vec<Audio>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Failure {
    pub code: String,
    pub message: String,
    pub retryable: bool,
}

impl Failure {
    pub fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            retryable: matches!(code, "Timeout" | "ResourceLimit"),
        }
    }

    pub(crate) fn io(error: io::Error) -> Self {
        let code = match error.kind() {
            io::ErrorKind::PermissionDenied => "PermissionDenied",
            io::ErrorKind::AlreadyExists => "Collision",
            _ => "DiskFailed",
        };
        Self::new(code, error.to_string())
    }
}

impl std::fmt::Display for Failure {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for Failure {}

pub type Result<T> = std::result::Result<T, Failure>;

#[derive(Clone, Debug, Serialize)]
pub struct CaptureJob {
    pub id: String,
    pub accepted: Stamp,
}

#[derive(Clone, Debug, Serialize)]
pub struct Recording {
    pub id: String,
    pub started: Stamp,
}

#[derive(Default, Debug)]
pub struct PlanJobs {
    pub screenshot: Option<CaptureJob>,
    pub video: Option<Recording>,
    /// Admission failures that already have corresponding terminal artifacts.
    pub failures: Vec<Failure>,
}

/// Limits for admission and isolated FFmpeg jobs.
#[derive(Clone, Debug)]
pub struct Limits {
    pub active_jobs: usize,
    pub artifacts: usize,
    pub sequence_frames: usize,
    pub frame_bytes: usize,
    pub staging_bytes: u64,
    pub process_timeout: Duration,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            active_jobs: 8,
            artifacts: 4096,
            sequence_frames: 64,
            frame_bytes: 128 * 1024 * 1024,
            staging_bytes: 16 * 1024 * 1024 * 1024,
            process_timeout: Duration::from_secs(120),
        }
    }
}

pub(crate) const MAX_SAFE: u64 = 9_007_199_254_740_991;

pub(crate) fn valid_stamp(stamp: Stamp) -> bool {
    valid_time(stamp.monotonic_ms) && stamp.tick.is_none_or(|tick| tick <= MAX_SAFE)
}

pub(crate) fn valid_time(time: f64) -> bool {
    time.is_finite() && time >= 0.0
}

pub(crate) fn malformed(message: &str) -> Failure {
    Failure::new("Malformed", message)
}

pub(crate) fn limited(message: &str) -> Failure {
    Failure::new("ResourceLimit", message)
}
