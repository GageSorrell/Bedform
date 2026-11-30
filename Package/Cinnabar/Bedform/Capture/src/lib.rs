//! Renderer-host capture and export against the Bedform v1 automation contract.

mod media;
mod model;
mod output;
mod run;

#[allow(dead_code)]
#[path = "../../Contract/automation_contract.rs"]
mod contract;

pub use media::Tools;
pub use model::{
    Audio, AudioDescriptor, CaptureJob, CapturePlan, Clock, Failure, Frame, FrameDescriptor,
    FrameRequest, FrameTime, HistoricalFrame, HistoryMedia, HistoryRequest, Interval, Limits,
    LookBackResult, MediaHandle, Occurrence, Output, PixelFormat, PlanJobs, Player, Recording,
    Result, SampleFormat, Screenshot, ScreenshotPlan, Session, Spawn, Stamp, Stop, Video,
    VideoPlan, Warning, WarningDelivery, WarningReason, WarningSink,
};
pub use run::CaptureRun;
