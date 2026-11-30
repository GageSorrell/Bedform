//! Run-scoped capture jobs driven by one timestamped renderer feed per session.

#[path = "plan.rs"]
mod plan;

use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    path::{Path, PathBuf},
};
use tempfile::TempDir;

use crate::{
    contract,
    media::{Pixels, Tools, VideoWriter},
    model::*,
    output::{Destination, Manifest, Names, artifact_path, path_key},
};
use plan::VideoBuild;

#[derive(Clone)]
struct Context {
    session: Session,
    observed: Stamp,
    activated: Stamp,
    occurrence: Option<Occurrence>,
    warnings: Vec<Warning>,
    look_back: Option<LookBackResult>,
    activation: u64,
}

impl Context {
    fn direct(session: Session, observed: Stamp, activated: Stamp) -> Self {
        Self {
            session,
            observed,
            activated,
            occurrence: None,
            warnings: Vec::new(),
            look_back: None,
            activation: 0,
        }
    }

    fn names(&self, index: u64, extension: &'static str) -> Names<'_> {
        Names {
            session: &self.session,
            trigger: self
                .occurrence
                .as_ref()
                .map_or("direct", |value| &value.name),
            activation: self.activation,
            index,
            observed: self.observed,
            activated: self.activated,
            extension,
        }
    }

    fn artifact(
        &self,
        job: &str,
        index: u64,
        kind: &str,
        drops: u64,
        result: Value,
        extra: Option<&str>,
    ) -> Value {
        let mut truncation = self
            .warnings
            .iter()
            .map(|warning| warning.reason.wire())
            .collect::<Vec<_>>();
        truncation.extend(extra);
        let mut artifact = json!({
            "id": format!("{job}-{index}"), "jobId": job, "session": self.session, "kind": kind,
            "observed": self.observed, "activated": self.activated, "warnings": self.warnings,
            "droppedFrames": drops.min(MAX_SAFE), "truncation": truncation, "result": result,
        });
        if let Some(occurrence) = &self.occurrence {
            artifact["occurrence"] = json!(occurrence);
        }
        if let Some(look_back) = &self.look_back {
            artifact["lookBack"] = json!(look_back);
        }
        artifact
    }
}

fn completed(path: &Path, start: FrameTime, end: FrameTime, source: &str) -> Value {
    json!({"kind":"completed","path":path,"mediaStart":start,"mediaEnd":end,"source":source})
}

fn failed(error: Failure, path: Option<&Path>, interrupted: bool) -> Value {
    let kind = if interrupted { "interrupted" } else { "failed" };
    let mut result = json!({"kind":kind,"failure":error});
    if let Some(path) = path {
        result["path"] = json!(path);
    }
    result
}

struct Shot {
    index: u64,
    after: f64,
    dest: Destination,
}

struct Shots {
    context: Context,
    id: String,
    pending: Vec<Shot>,
}

struct VideoJob {
    context: Context,
    id: String,
    dest: Destination,
    writer: VideoWriter,
    deadline: Option<f64>,
    condition: Option<Value>,
    source: &'static str,
}

struct ActiveSession {
    handle: Session,
    fixed_clock: bool,
    latest: Option<FrameTime>,
}

/// Independent capture engine. The host owns one instance per run and supplies session time.
pub struct CaptureRun {
    cwd: PathBuf,
    run_id: String,
    manifest: Manifest,
    staging: TempDir,
    tools: Tools,
    limits: Limits,
    sessions: HashMap<String, ActiveSession>,
    retired: HashSet<String>,
    shots: Vec<Shots>,
    videos: Vec<VideoJob>,
    reserved: HashSet<String>,
    artifacts: Vec<Value>,
    next: u64,
    dirty: bool,
    closed: bool,
}

impl CaptureRun {
    pub fn open(cwd: &Path, run_id: &str, tools: Tools, limits: Limits) -> Result<Self> {
        if !id(run_id) {
            return Err(malformed("Invalid run ID"));
        }
        let cwd = std::path::absolute(cwd).map_err(Failure::io)?;
        let manifest = Manifest::new(&cwd, run_id)?;
        let staging = tempfile::Builder::new()
            .prefix("bedform-capture-")
            .tempdir()
            .map_err(Failure::io)?;
        let mut run = Self {
            cwd,
            run_id: run_id.into(),
            manifest,
            staging,
            tools,
            limits,
            sessions: HashMap::new(),
            retired: HashSet::new(),
            shots: Vec::new(),
            videos: Vec::new(),
            reserved: HashSet::new(),
            artifacts: Vec::new(),
            next: 0,
            dirty: false,
            closed: false,
        };
        run.write_manifest(true)?;
        Ok(run)
    }

    /// Registers a full immutable session handle. Fixed-clock permission is granted by the host.
    pub fn attach(&mut self, session: Session, fixed_clock: bool) -> Result<()> {
        if self.closed || self.retired.contains(&session.session_id) {
            return Err(Failure::new("StaleSession", "Capture attachment has ended"));
        }
        if session.run_id != self.run_id
            || !id(&session.session_id)
            || !id(&session.player.server_instance_id)
            || session.generation == 0
            || session.generation > MAX_SAFE
            || !canonical_integer::<i64>(&session.player.entity_id)
            || !canonical_integer::<u64>(&session.player.runtime_id)
        {
            return Err(malformed("Invalid session identity for this capture run"));
        }
        if self.sessions.contains_key(&session.session_id) {
            return Err(Failure::new(
                "AlreadyAttached",
                "This session ID is already registered",
            ));
        }
        if self.sessions.len() + self.retired.len() >= self.limits.artifacts {
            return Err(limited("Too many capture session handles"));
        }
        self.sessions.insert(
            session.session_id.clone(),
            ActiveSession {
                handle: session,
                fixed_clock,
                latest: None,
            },
        );
        Ok(())
    }

    fn session(&self, handle: &Session) -> Result<&ActiveSession> {
        self.sessions
            .get(&handle.session_id)
            .filter(|active| active.handle == *handle)
            .ok_or_else(|| Failure::new("StaleSession", "Capture session handle is stale"))
    }

    /// Direct requests take renderer receipt time separately from the originating observation.
    pub fn screenshot(
        &mut self,
        request: FrameRequest,
        options: Screenshot,
        accepted: Stamp,
    ) -> Result<CaptureJob> {
        let context = Context::direct(request.session.clone(), request.observed, accepted);
        self.current_shots(context, request, options)
    }

    fn current_shots(
        &mut self,
        mut context: Context,
        request: FrameRequest,
        options: Screenshot,
    ) -> Result<CaptureJob> {
        if request.session != context.session
            || request.observed != context.observed
            || !valid_time(request.received_at_ms)
            || request.received_at_ms < request.observed.monotonic_ms
            || options
                .offsets_ms
                .as_ref()
                .is_some_and(|offsets| *offsets != request.offsets_ms)
        {
            return Err(malformed("Inconsistent frame request"));
        }
        let after = request
            .offsets_ms
            .into_iter()
            .map(|offset| {
                let at = request.received_at_ms + offset;
                if valid_time(offset) && valid_time(at + f64::from(contract::DEFAULT_TIMEOUT_MS)) {
                    Ok(at)
                } else {
                    Err(malformed("Invalid screenshot time offset"))
                }
            })
            .collect::<Result<Vec<_>>>()?;
        let (job, dest) = self.prepare(
            &mut context,
            &options.output,
            after.len(),
            "screenshot",
            contract::DEFAULT_SCREENSHOT_FORMAT,
            options
                .format
                .as_deref()
                .is_none_or(|format| format == contract::DEFAULT_SCREENSHOT_FORMAT),
        )?;
        let pending = after
            .into_iter()
            .zip(dest)
            .enumerate()
            .map(|(index, (after, dest))| Shot {
                index: index as u64,
                after,
                dest,
            })
            .collect();
        self.shots.push(Shots {
            context,
            id: job.id.clone(),
            pending,
        });
        Ok(job)
    }

    /// Starts a direct recording. Conditions are evaluated externally via condition_changed.
    pub fn start_video(
        &mut self,
        session: Session,
        options: Video,
        start: Stamp,
    ) -> Result<Recording> {
        let context = Context::direct(session, start, start);
        self.video(
            context,
            VideoPlan {
                video: options,
                activated: start,
                history: None,
                post: None,
                post_deadline_ms: None,
                stop_condition: None,
            },
            &HistoryMedia::default(),
        )
    }

    fn video(
        &mut self,
        mut context: Context,
        plan: VideoPlan,
        history: &HistoryMedia,
    ) -> Result<Recording> {
        let config = &plan.video;
        let fixed = self.session(&context.session)?.fixed_clock;
        let (job, mut destinations) = self.prepare(
            &mut context,
            &config.output,
            1,
            "video",
            contract::DEFAULT_VIDEO_CONTAINER,
            config
                .container
                .as_deref()
                .is_none_or(|name| name == contract::DEFAULT_VIDEO_CONTAINER)
                && config
                    .codec
                    .as_deref()
                    .is_none_or(|name| name == contract::DEFAULT_VIDEO_CODEC),
        )?;
        let dest = destinations.pop().expect("video has a single destination");
        match self.build_video(&context, &plan, history, fixed) {
            Ok(VideoBuild {
                writer,
                deadline,
                condition,
                source,
            }) => {
                let active = VideoJob {
                    context,
                    id: job.id.clone(),
                    dest,
                    writer,
                    deadline,
                    condition,
                    source,
                };
                if matches!(config.stop, Stop::HistoryOnly) {
                    self.finish_video(active, plan.activated, false)?;
                } else {
                    self.videos.push(active);
                }
                Ok(Recording {
                    id: job.id,
                    started: plan.activated,
                })
            }
            Err(error) => {
                self.reserved.remove(&path_key(&dest.path));
                self.rejected(
                    &context,
                    &job,
                    "video",
                    1,
                    std::slice::from_ref(&dest.path),
                    error.clone(),
                )?;
                Err(error)
            }
        }
    }

    fn prepare(
        &mut self,
        context: &mut Context,
        output: &Output,
        count: usize,
        kind: &str,
        extension: &'static str,
        supported: bool,
    ) -> Result<(CaptureJob, Vec<Destination>)> {
        let job = self.admit(context, count)?;
        let mut paths = Vec::new();
        let result = (|| {
            if !supported {
                return Err(Failure::new(
                    "UnsupportedCapability",
                    "Unsupported media format or capture settings",
                ));
            }
            if self.shots.len() + self.videos.len() >= self.limits.active_jobs {
                return Err(limited("Too many active capture jobs"));
            }
            for index in 0..count {
                paths.push(artifact_path(
                    &self.cwd,
                    output,
                    context.names(index as u64, extension),
                )?);
            }
            let mut keys = HashSet::new();
            for path in &paths {
                let key = path_key(path);
                if self.reserved.contains(&key)
                    || !keys.insert(key)
                    || path_key(&self.manifest.path) == path_key(path)
                {
                    return Err(Failure::new(
                        "Collision",
                        "Capture paths collide with another output",
                    ));
                }
            }
            let destinations = paths
                .iter()
                .cloned()
                .map(Destination::reserve)
                .collect::<Result<Vec<_>>>()?;
            self.reserved.extend(keys);
            Ok(destinations)
        })();
        match result {
            Ok(destinations) => Ok((job, destinations)),
            Err(error) => {
                self.rejected(context, &job, kind, count, &paths, error.clone())?;
                Err(error)
            }
        }
    }

    fn admit(&mut self, context: &mut Context, count: usize) -> Result<CaptureJob> {
        self.session(&context.session)?;
        if !valid_stamp(context.observed)
            || !valid_stamp(context.activated)
            || context.activated.monotonic_ms < context.observed.monotonic_ms
            || count == 0
        {
            return Err(malformed("Missing capture slots or invalid observation"));
        }
        let outstanding = self
            .shots
            .iter()
            .map(|job| job.pending.len())
            .sum::<usize>()
            + self.videos.len();
        if count > self.limits.sequence_frames
            || self
                .artifacts
                .len()
                .saturating_add(outstanding)
                .saturating_add(count)
                > self.limits.artifacts
        {
            return Err(limited(
                "Capture exceeds the run's artifact or sequence limit",
            ));
        }
        self.next += 1;
        if context.occurrence.is_none() {
            context.activation = self.next;
        }
        Ok(CaptureJob {
            id: format!("capture-{}", self.next),
            accepted: context.activated,
        })
    }

    fn rejected(
        &mut self,
        context: &Context,
        job: &CaptureJob,
        kind: &str,
        count: usize,
        paths: &[PathBuf],
        error: Failure,
    ) -> Result<()> {
        for index in 0..count {
            let result = failed(error.clone(), paths.get(index).map(PathBuf::as_path), false);
            self.publish(context.artifact(&job.id, index as u64, kind, 0, result, None));
        }
        self.flush()
    }

    /// Accepts one completed frame. Eligible screenshots and videos consume the same packed pixels.
    pub fn frame(&mut self, session: &Session, frame: Frame) -> Result<()> {
        let before = self.session(session)?.latest;
        let pixels = Pixels::from_frame(&frame, self.limits.frame_bytes)?;
        ensure_order(before, pixels.time)?;
        self.advance_session(session, pixels.time.at)?;
        self.sessions
            .get_mut(&session.session_id)
            .expect("registered session")
            .latest = Some(pixels.time);
        let mut remaining = Vec::new();
        for mut job in std::mem::take(&mut self.shots) {
            if job.context.session == *session {
                job.pending.retain(|shot| {
                    if pixels.time.at.monotonic_ms <= shot.after {
                        return true;
                    }
                    self.finish_shot(
                        &job.context,
                        &job.id,
                        shot.index,
                        &shot.dest,
                        Ok(&pixels),
                        "renderer",
                    );
                    false
                });
            }
            if !job.pending.is_empty() {
                remaining.push(job);
            }
        }
        self.shots = remaining;
        let mut remaining = Vec::new();
        for mut job in std::mem::take(&mut self.videos) {
            let result = if job.context.session == *session
                && pixels.time.at.monotonic_ms > job.context.activated.monotonic_ms
            {
                job.writer.push(&pixels)
            } else {
                Ok(())
            };
            match result {
                Err(error) => self.video_failed(job, error, false),
                Ok(()) => remaining.push(job),
            }
        }
        self.videos = remaining;
        self.flush()
    }

    /// Feeds timestamped audio to every interested recording on this exact session.
    pub fn audio(&mut self, session: &Session, audio: Audio) -> Result<()> {
        self.session(session)?;
        if audio.bytes().len() > self.limits.frame_bytes {
            return Err(limited("Audio block exceeds the media byte limit"));
        }
        let mut remaining = Vec::new();
        for mut job in std::mem::take(&mut self.videos) {
            let result = if job.context.session == *session
                && job
                    .deadline
                    .is_none_or(|end| audio.description().at.monotonic_ms < end)
            {
                job.writer.audio(&audio)
            } else {
                Ok(())
            };
            match result {
                Err(error) => self.video_failed(job, error, false),
                Ok(()) => remaining.push(job),
            }
        }
        self.videos = remaining;
        self.flush()
    }

    /// Advances this session's wall clock even when the renderer is between frames.
    pub fn advance_session(&mut self, session: &Session, now: Stamp) -> Result<()> {
        self.session(session)?;
        if !valid_stamp(now) {
            return Err(malformed("Invalid session clock"));
        }
        let mut remaining = Vec::new();
        for mut job in std::mem::take(&mut self.shots) {
            if job.context.session == *session {
                job.pending.retain(|shot| {
                    if now.monotonic_ms <= shot.after + f64::from(contract::DEFAULT_TIMEOUT_MS) {
                        return true;
                    }
                    self.finish_shot(
                        &job.context,
                        &job.id,
                        shot.index,
                        &shot.dest,
                        Err(Failure::new(
                            "Timeout",
                            "Renderer did not complete a requested screenshot frame",
                        )),
                        "renderer",
                    );
                    false
                });
            }
            if !job.pending.is_empty() {
                remaining.push(job);
            }
        }
        self.shots = remaining;
        let mut index = 0;
        while index < self.videos.len() {
            let job = &self.videos[index];
            if let Some(deadline) = job
                .deadline
                .filter(|deadline| job.context.session == *session && *deadline <= now.monotonic_ms)
            {
                let job = self.videos.remove(index);
                let condition_timeout = job.condition.is_some();
                self.finish_video(
                    job,
                    Stamp {
                        monotonic_ms: deadline,
                        tick: (deadline == now.monotonic_ms).then_some(now.tick).flatten(),
                    },
                    condition_timeout,
                )?;
            } else {
                index += 1;
            }
        }
        self.flush()
    }

    /// Reports the evaluated stop condition at a session clock boundary.
    pub fn condition_changed(
        &mut self,
        session: &Session,
        id: &str,
        matched: bool,
        now: Stamp,
    ) -> Result<Option<Value>> {
        self.session(session)?;
        if let Some(value) = self.video_result(session, id) {
            return Ok(Some(value.clone()));
        }
        let at = self.video_index(session, id)?;
        if self.videos[at].condition.is_none() {
            return Err(malformed("Recording has no stop condition"));
        }
        if matched {
            self.stop_video(session, id, now).map(Some)
        } else {
            self.advance_session(session, now)?;
            Ok(self.video_result(session, id).cloned())
        }
    }

    /// Finishes and verifies the encoder before returning its terminal artifact.
    pub fn stop_video(&mut self, session: &Session, id: &str, stop: Stamp) -> Result<Value> {
        self.session(session)?;
        if let Some(artifact) = self.video_result(session, id) {
            return Ok(artifact.clone());
        }
        let at = self.video_index(session, id)?;
        if !valid_stamp(stop) || stop.monotonic_ms < self.videos[at].context.activated.monotonic_ms
        {
            return Err(malformed("Video stop precedes its activation"));
        }
        self.advance_session(session, stop)?;
        if let Some(artifact) = self.video_result(session, id) {
            return Ok(artifact.clone());
        }
        let at = self.video_index(session, id)?;
        let job = self.videos.remove(at);
        self.finish_video(job, stop, false)
    }

    /// Conditions carried by active recordings for the host's observation evaluator.
    pub fn stop_condition(&self, session: &Session, id: &str) -> Result<Option<&Value>> {
        self.session(session)?;
        Ok(self.videos[self.video_index(session, id)?]
            .condition
            .as_ref())
    }

    fn video_index(&self, session: &Session, id: &str) -> Result<usize> {
        self.videos
            .iter()
            .position(|job| job.id == id && job.context.session == *session)
            .ok_or_else(|| Failure::new("StaleSession", "Unknown video recording for this session"))
    }

    fn video_result(&self, session: &Session, id: &str) -> Option<&Value> {
        let handle = json!(session);
        self.artifacts.iter().find(|artifact| {
            artifact["jobId"] == id && artifact["session"] == handle && artifact["kind"] == "video"
        })
    }

    fn finish_shot(
        &mut self,
        context: &Context,
        id: &str,
        index: u64,
        dest: &Destination,
        pixels: Result<&Pixels>,
        source: &str,
    ) {
        let result = match pixels.and_then(|pixels| {
            pixels.png(dest)?;
            Ok(pixels.time)
        }) {
            Ok(time) => completed(&dest.path, time, time, source),
            Err(error) => {
                self.reserved.remove(&path_key(&dest.path));
                failed(error, Some(&dest.path), false)
            }
        };
        self.publish(context.artifact(id, index, "screenshot", 0, result, None));
    }

    fn finish_video(&mut self, job: VideoJob, stop: Stamp, deadline: bool) -> Result<Value> {
        let prior_drops = job.writer.drops;
        let (result, drops) = match job
            .writer
            .finish(stop, &self.tools, &self.limits, &job.dest)
        {
            Ok((start, end, drops)) => (completed(&job.dest.path, start, end, job.source), drops),
            Err(error) => {
                self.reserved.remove(&path_key(&job.dest.path));
                (failed(error, Some(&job.dest.path), false), prior_drops)
            }
        };
        let artifact = job.context.artifact(
            &job.id,
            0,
            "video",
            drops,
            result,
            deadline.then_some("stopDeadline"),
        );
        self.publish(artifact.clone());
        self.flush()?;
        Ok(artifact)
    }

    fn video_failed(&mut self, job: VideoJob, error: Failure, interrupted: bool) {
        self.reserved.remove(&path_key(&job.dest.path));
        let result = failed(error, Some(&job.dest.path), interrupted);
        self.publish(job.context.artifact(
            &job.id,
            0,
            "video",
            job.writer.drops,
            result,
            interrupted.then_some("interrupted"),
        ));
    }

    /// Interrupts one accepted job without ending other jobs or the native session.
    pub fn cancel(&mut self, session: &Session, id: &str) -> Result<()> {
        self.session(session)?;
        if let Some(index) = self
            .shots
            .iter()
            .position(|job| job.id == id && job.context.session == *session)
        {
            let job = self.shots.remove(index);
            self.interrupt_shots(job);
        } else {
            let index = self.video_index(session, id)?;
            let job = self.videos.remove(index);
            self.video_failed(
                job,
                Failure::new("Cancelled", "Capture was interrupted"),
                true,
            );
        }
        self.flush()
    }

    fn interrupt_shots(&mut self, job: Shots) {
        for shot in job.pending {
            self.reserved.remove(&path_key(&shot.dest.path));
            let result = failed(
                Failure::new("Cancelled", "Capture was interrupted"),
                Some(&shot.dest.path),
                true,
            );
            self.publish(job.context.artifact(
                &job.id,
                shot.index,
                "screenshot",
                0,
                result,
                Some("interrupted"),
            ));
        }
    }

    /// Revokes one attachment and flushes interrupted work.
    pub fn detach(&mut self, session: &Session) -> Result<()> {
        self.session(session)?;
        self.interrupt(Some(session));
        self.sessions.remove(&session.session_id);
        self.retired.insert(session.session_id.clone());
        self.flush()
    }

    fn interrupt(&mut self, session: Option<&Session>) {
        for job in std::mem::take(&mut self.shots) {
            if session.is_none_or(|session| job.context.session == *session) {
                self.interrupt_shots(job);
            } else {
                self.shots.push(job);
            }
        }
        for job in std::mem::take(&mut self.videos) {
            if session.is_none_or(|session| job.context.session == *session) {
                self.video_failed(
                    job,
                    Failure::new("Cancelled", "Capture session ended"),
                    true,
                );
            } else {
                self.videos.push(job);
            }
        }
    }

    pub fn shutdown(&mut self) -> Result<()> {
        self.closed = true;
        self.interrupt(None);
        self.sessions.clear();
        self.flush()
    }

    fn publish(&mut self, artifact: Value) {
        self.artifacts.push(artifact);
        self.dirty = true;
    }

    fn write_manifest(&mut self, initial: bool) -> Result<()> {
        let bytes = serde_json::to_vec_pretty(
            &json!({"v":contract::VERSION,"runId":self.run_id,"artifacts":self.artifacts}),
        )
        .map_err(|error| Failure::new("DiskFailed", error.to_string()))?;
        self.manifest.write(&bytes, initial)?;
        self.dirty = false;
        Ok(())
    }

    pub fn flush(&mut self) -> Result<()> {
        if self.dirty {
            self.write_manifest(false)?;
        }
        Ok(())
    }

    pub fn artifacts(&self) -> &[Value] {
        &self.artifacts
    }

    /// Copies the requested page into v1 events. The adapter scopes events to its clients.
    pub fn events(&self, after: usize, limit: usize) -> impl Iterator<Item = Value> + '_ {
        self.artifacts
            .iter()
            .enumerate()
            .skip(after)
            .take(limit)
            .map(|(index, value)| {
                json!({"v":contract::VERSION,"kind":"event","event":contract::EVENT_ARTIFACT,
                "sequence": index + 1, "value": value})
            })
    }

    pub fn manifest_path(&self) -> &Path {
        &self.manifest.path
    }
}

impl Drop for CaptureRun {
    fn drop(&mut self) {
        if self.dirty || !self.shots.is_empty() || !self.videos.is_empty() {
            let _ = self.shutdown();
        }
    }
}

fn ensure_order(previous: Option<FrameTime>, next: FrameTime) -> Result<()> {
    if previous.is_some_and(|before| {
        next.index <= before.index || next.at.monotonic_ms < before.at.monotonic_ms
    }) {
        return Err(malformed(
            "Completed frame index or timestamp went backwards",
        ));
    }
    Ok(())
}

fn id(value: &str) -> bool {
    let mut chars = value.bytes();
    value.len() <= 128
        && chars
            .next()
            .is_some_and(|byte| byte.is_ascii_alphanumeric())
        && chars.all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-')
}

fn canonical_integer<T: std::str::FromStr + ToString>(value: &str) -> bool {
    value.parse::<T>().is_ok_and(|id| id.to_string() == value)
}
