//! Adapts resolved trigger plans and decoded retention media to ordinary capture jobs.

use super::*;

impl CaptureRun {
    /// Consumes an already-resolved trigger plan and, when required, decoded media from its pin.
    pub fn capture_plan(&mut self, plan: CapturePlan, history: HistoryMedia) -> Result<PlanJobs> {
        self.session(&plan.session)?;
        if !valid_stamp(plan.occurrence.observed)
            || !valid_stamp(plan.occurrence.activated)
            || plan.occurrence.activation == 0
            || plan.occurrence.activation > MAX_SAFE
            || !(1..=128).contains(&plan.occurrence.name.chars().count())
            || plan.occurrence.activated.monotonic_ms < plan.occurrence.observed.monotonic_ms
            || plan.look_back.is_some_and(|value| {
                !valid_history_times(
                    value.requested_ms,
                    value.retention_ms,
                    value.available_ms,
                    value.effective_ms,
                )
            })
        {
            return Err(malformed("Invalid trigger occurrence"));
        }
        let mut reasons = HashSet::new();
        let warnings = plan
            .warnings
            .into_iter()
            .filter_map(|delivery| {
                if delivery.session != plan.session {
                    return Some(Err(malformed("Warning belongs to another session")));
                }
                let warning = delivery.warning;
                if warning.occurrence != plan.occurrence
                    || !valid_history_times(
                        warning.requested_ms,
                        warning.retention_ms,
                        warning.available_ms,
                        warning.effective_ms,
                    )
                {
                    return Some(Err(malformed("Invalid capture warning occurrence")));
                }
                reasons.insert(warning.reason).then_some(Ok(warning))
            })
            .collect::<Result<Vec<_>>>()?;
        let context = Context {
            session: plan.session,
            observed: plan.occurrence.observed,
            activated: plan.occurrence.activated,
            activation: plan.occurrence.activation,
            occurrence: Some(plan.occurrence),
            warnings,
            look_back: plan.look_back,
        };
        let mut jobs = PlanJobs::default();
        if let Some(error) = plan.failure {
            if let Some(screenshot) = plan.screenshot {
                let count = match screenshot {
                    ScreenshotPlan::Current { request, .. } => request.offsets_ms.len(),
                    ScreenshotPlan::Historical { frames, .. } => frames.len(),
                };
                self.reject_plan(context.clone(), "screenshot", count, error.clone())?;
            }
            if plan.video.is_some() {
                self.reject_plan(context, "video", 1, error.clone())?;
            }
            jobs.failures.push(error);
            return Ok(jobs);
        }
        if let Some(screenshot) = plan.screenshot {
            let result = match screenshot {
                ScreenshotPlan::Current {
                    request,
                    screenshot,
                } => self.current_shots(context.clone(), request, screenshot),
                ScreenshotPlan::Historical {
                    epoch,
                    target_ms,
                    frames,
                    screenshot,
                } => self.history_shots(
                    context.clone(),
                    epoch,
                    target_ms,
                    &frames,
                    screenshot,
                    &history,
                ),
            };
            match result {
                Ok(job) => jobs.screenshot = Some(job),
                Err(error) => jobs.failures.push(error),
            }
        }
        if let Some(video) = plan.video {
            match self.video(context, video, &history) {
                Ok(recording) => jobs.video = Some(recording),
                Err(error) => jobs.failures.push(error),
            }
        }
        Ok(jobs)
    }

    fn reject_plan(
        &mut self,
        mut context: Context,
        kind: &str,
        count: usize,
        error: Failure,
    ) -> Result<()> {
        let job = self.admit(&mut context, count)?;
        self.rejected(&context, &job, kind, count, &[], error)
    }

    fn history_shots(
        &mut self,
        mut context: Context,
        epoch: u64,
        target: f64,
        frames: &[HistoricalFrame],
        options: Screenshot,
        history: &HistoryMedia,
    ) -> Result<CaptureJob> {
        let (job, destinations) = self.prepare(
            &mut context,
            &options.output,
            frames.len(),
            "screenshot",
            contract::DEFAULT_SCREENSHOT_FORMAT,
            valid_time(target)
                && options
                    .format
                    .as_deref()
                    .is_none_or(|format| format == contract::DEFAULT_SCREENSHOT_FORMAT),
        )?;
        for (index, (expected, destination)) in frames.iter().zip(destinations).enumerate() {
            let result = if epoch == history.epoch && epoch != 0 {
                history
                    .frames
                    .iter()
                    .find(|frame| frame.description().frame == expected.frame)
                    .ok_or_else(|| {
                        Failure::new("HistoryUnavailable", "Pinned screenshot frame is missing")
                    })
                    .and_then(|frame| Pixels::from_frame(frame, self.limits.frame_bytes))
            } else {
                Err(Failure::new(
                    "HistoryUnavailable",
                    "Historical screenshot epoch does not match",
                ))
            };
            self.finish_shot(
                &context,
                &job.id,
                index as u64,
                &destination,
                result.as_ref().map_err(Clone::clone),
                "videoDerived",
            );
        }
        self.flush()?;
        Ok(job)
    }

    pub(super) fn build_video(
        &self,
        context: &Context,
        plan: &VideoPlan,
        history: &HistoryMedia,
        fixed: bool,
    ) -> Result<VideoBuild> {
        let config = &plan.video;
        let start = plan.activated.monotonic_ms;
        let fps = config.fps.unwrap_or(f64::from(contract::DEFAULT_FPS));
        if !valid_stamp(plan.activated)
            || plan.activated != context.activated
            || !fps.is_finite()
            || fps <= 0.0
        {
            return Err(malformed("Invalid activation time or video rate"));
        }
        if config.clock == Clock::Fixed && (!fixed || plan.history.is_some()) {
            return Err(Failure::new(
                "UnsupportedCapability",
                "Fixed capture requires a controlled live source",
            ));
        }
        let (deadline, condition) = schedule(plan)?;
        let source = match (&plan.history, &config.stop) {
            (Some(_), Stop::HistoryOnly) => "videoDerived",
            (Some(_), _) => "mixed",
            (None, Stop::HistoryOnly) => {
                return Err(Failure::new(
                    "HistoryUnavailable",
                    "Historical video has no retention pin",
                ));
            }
            (None, _) => "renderer",
        };
        let origin = plan
            .history
            .as_ref()
            .map_or(start, |request| request.interval.start_ms);
        let mut writer = VideoWriter::new(
            self.staging.path(),
            fps,
            config.clock,
            origin,
            config.audio,
            self.limits.staging_bytes,
        )?;
        if let Some(request) = &plan.history {
            if request.session != context.session
                || request.epoch == 0
                || request.epoch != history.epoch
                || !valid_time(origin)
                || request.interval.end_ms <= origin
                || request.interval.end_ms != start
            {
                return Err(Failure::new(
                    "HistoryUnavailable",
                    "Historical video does not match the pin and activation",
                ));
            }
            let mut previous = None;
            for frame in history.frames.iter().filter(|frame| {
                let time = frame.description().frame.at.monotonic_ms;
                time >= origin && time <= start
            }) {
                let pixels = Pixels::from_frame(frame, self.limits.frame_bytes)?;
                ensure_order(previous, pixels.time)?;
                previous = Some(pixels.time);
                writer.push(&pixels)?;
            }
            if previous.is_none() {
                return Err(Failure::new(
                    "HistoryUnavailable",
                    "Video interval has no decoded frames",
                ));
            }
            for audio in history
                .audio
                .iter()
                .filter(|audio| audio.description().at.monotonic_ms < start)
            {
                writer.audio(audio)?;
            }
        }
        Ok(VideoBuild {
            writer,
            deadline,
            condition,
            source,
        })
    }
}

pub(super) struct VideoBuild {
    pub(super) writer: VideoWriter,
    pub(super) deadline: Option<f64>,
    pub(super) condition: Option<Value>,
    pub(super) source: &'static str,
}

fn schedule(plan: &VideoPlan) -> Result<(Option<f64>, Option<Value>)> {
    let start = plan.activated.monotonic_ms;
    let duration = |duration: f64| {
        let end = start + duration;
        if end.is_finite() && end > start {
            Ok(end)
        } else {
            Err(malformed("Video stop duration must be finite and positive"))
        }
    };
    if let Some(post) = plan.post
        && (post.start_ms != start || !post.end_ms.is_finite() || post.end_ms <= start)
    {
        return Err(malformed("Invalid post-trigger interval"));
    }
    if let Some(deadline) = plan.post_deadline_ms
        && (!deadline.is_finite() || deadline <= start)
    {
        return Err(malformed("Invalid post-trigger deadline"));
    }
    let (mut end, condition) = match &plan.video.stop {
        Stop::Manual | Stop::HistoryOnly => (None, None),
        Stop::Duration { duration_ms } => (Some(duration(*duration_ms)?), None),
        Stop::Condition {
            condition,
            max_wall_clock_ms,
        } => (Some(duration(*max_wall_clock_ms)?), Some(condition.clone())),
    };
    let condition = plan.stop_condition.clone().or(condition);
    for time in [plan.post.map(|post| post.end_ms), plan.post_deadline_ms]
        .into_iter()
        .flatten()
    {
        end = Some(end.map_or(time, |old| old.min(time)));
    }
    if condition
        .as_ref()
        .is_some_and(|condition| !condition.is_object())
        || (condition.is_some() && end.is_none())
    {
        return Err(malformed(
            "Conditional recording requires a condition and a wall-clock deadline",
        ));
    }
    Ok((end, condition))
}

fn valid_history_times(requested: f64, retention: f64, available: f64, effective: f64) -> bool {
    valid_time(requested)
        && requested > 0.0
        && valid_time(retention)
        && retention > 0.0
        && valid_time(available)
        && valid_time(effective)
        && effective <= requested.min(retention).min(available)
}
