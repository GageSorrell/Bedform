//! Exercises the frozen capture protocol with controlled real media and FFmpeg.

use std::{
    fs,
    io::BufReader,
    path::{Path, PathBuf},
    process::Command,
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    },
};

use bedform_capture::*;
use serde_json::{Value, json};

fn session(name: &str, entity_id: &str) -> Session {
    Session {
        run_id: "run-fixture".into(),
        session_id: name.into(),
        generation: 1,
        player: Player {
            server_instance_id: "test-server".into(),
            entity_id: entity_id.into(),
            runtime_id: "12345".into(),
            spawn: Spawn::GameTest,
        },
    }
}

fn stamp(ms: f64, tick: u64) -> Stamp {
    Stamp {
        monotonic_ms: ms,
        tick: Some(tick),
    }
}

fn fixture(tools: Tools, limits: Limits) -> (tempfile::TempDir, CaptureRun, Session) {
    let cwd = tempfile::tempdir().expect("fixture directory");
    let owner = session("first", "-7");
    let mut run = CaptureRun::open(cwd.path(), &owner.run_id, tools, limits).expect("open engine");
    run.attach(owner.clone(), false).unwrap();
    (cwd, run, owner)
}

fn frame(index: u64, ms: f64, color: [u8; 4], released: &Arc<AtomicUsize>) -> Frame {
    let descriptor = FrameDescriptor {
        frame: FrameTime {
            index,
            at: stamp(ms, index + 40),
            media_pts_us: None,
        },
        width: 20,
        height: 14,
        row_stride: 84,
        pixel_format: PixelFormat::Bgra8,
    };
    let mut pixels = Vec::new();
    for _ in 0..descriptor.height {
        for _ in 0..descriptor.width {
            pixels.extend_from_slice(&[color[2], color[1], color[0], color[3]]);
        }
        pixels.extend_from_slice(&[13, 14, 15, 16]);
    }
    let released = released.clone();
    Frame::new(descriptor, pixels.into(), move || {
        released.fetch_add(1, Ordering::SeqCst);
    })
}

fn audio(ms: f64, frames: u32, released: &Arc<AtomicUsize>) -> Audio {
    let descriptor = AudioDescriptor {
        at: stamp(ms, 42),
        sample_rate: 48_000,
        channels: 1,
        frames,
        sample_format: SampleFormat::F32leInterleaved,
    };
    let data: Vec<u8> = (0..frames)
        .flat_map(|index| {
            (0.30 * (index as f32 * std::f32::consts::TAU * 440.0 / 48_000.0).sin()).to_le_bytes()
        })
        .collect();
    let released = released.clone();
    Audio::new(descriptor, data.into(), move || {
        released.fetch_add(1, Ordering::SeqCst);
    })
}

fn request(owner: &Session, observed: Stamp, receipt: f64, offsets: &[f64]) -> FrameRequest {
    FrameRequest {
        session: owner.clone(),
        observed,
        received_at_ms: receipt,
        offsets_ms: offsets.to_vec(),
    }
}

fn png_pixels(path: &Path) -> ([u32; 2], Vec<u8>) {
    let decoder = png::Decoder::new(BufReader::new(fs::File::open(path).unwrap()));
    let mut reader = decoder.read_info().unwrap();
    let mut bytes = vec![0; reader.output_buffer_size().unwrap()];
    let info = reader.next_frame(&mut bytes).unwrap();
    bytes.truncate(info.buffer_size());
    ([info.width, info.height], bytes)
}

fn result_path(artifact: &Value) -> PathBuf {
    artifact["result"]["path"].as_str().unwrap().into()
}

fn probe(path: &Path) -> Value {
    let result = Command::new("ffprobe")
        .args([
            "-v",
            "error",
            "-show_streams",
            "-show_format",
            "-of",
            "json",
        ])
        .arg(path)
        .output()
        .expect("ffprobe must be installed for capture qualification");
    assert!(result.status.success(), "{:?}", result.stderr);
    serde_json::from_slice(&result.stdout).unwrap()
}

fn manifest(engine: &CaptureRun) -> Value {
    serde_json::from_slice(&fs::read(engine.manifest_path()).unwrap()).unwrap()
}

#[test]
fn shares_completed_frames_between_png_sequences_and_video_with_synchronized_audio() {
    let (cwd, mut engine, owner) = fixture(Tools::default(), Limits::default());
    let released = Arc::new(AtomicUsize::new(0));
    let observation = stamp(1000.0, 17);
    let job = engine
        .screenshot(
            request(&owner, observation, 1010.0, &[0.0, 20.0]),
            Screenshot::default(),
            stamp(1001.0, 17),
        )
        .unwrap();
    let relative = Output {
        directory: Some("captures".into()),
        template: Some(
            "{runId}/{playerId}/{trigger}/{activation}-{index}-{tick}-{timestamp}.{ext}".into(),
        ),
        filename: None,
    };
    let recording = engine
        .start_video(
            owner.clone(),
            Video {
                output: relative,
                audio: true,
                ..Video::default()
            },
            observation,
        )
        .unwrap();
    for (index, ms, color) in [
        (0, 1005.0, [10, 20, 30, 255]),
        (1, 1010.0, [40, 50, 60, 255]),
        (2, 1020.0, [70, 80, 90, 255]),
        (3, 1030.0, [100, 110, 120, 255]),
        (4, 1060.0, [130, 140, 150, 255]),
    ] {
        engine
            .frame(&owner, frame(index, ms, color, &released))
            .unwrap();
    }
    engine
        .audio(&owner, audio(1000.0, 2400, &released))
        .unwrap();
    engine
        .audio(&owner, audio(1050.0, 2400, &released))
        .unwrap();
    assert_eq!(released.load(Ordering::SeqCst), 7);
    let video = engine
        .stop_video(&owner, &recording.id, stamp(1100.0, 19))
        .unwrap();
    assert_eq!(video["result"]["kind"], "completed", "{video:#}");
    assert_eq!(video["result"]["source"], "renderer");
    assert_eq!(video["result"]["mediaStart"]["mediaPtsUs"], 0);
    assert_eq!(video["result"]["mediaEnd"]["mediaPtsUs"], 83_333);
    assert_eq!(video["result"]["mediaEnd"]["at"]["monotonicMs"], 1060.0);
    assert_eq!(video["droppedFrames"], 5);
    let path = result_path(&video);
    assert_eq!(
        path,
        cwd.path()
            .join("captures/run-fixture/-7/direct/2-0-17-1000000.mp4")
    );
    let info = probe(&path);
    assert_eq!(info["streams"][0]["codec_name"], "h264");
    assert_eq!(info["streams"][0]["avg_frame_rate"], "60/1");
    assert_eq!(info["streams"][0]["nb_frames"], "6");
    assert_eq!(info["streams"][1]["codec_name"], "aac");
    assert_eq!(info["streams"][1]["sample_rate"], "48000");
    assert_eq!(info["streams"][1]["start_time"], "0.000000");
    assert_eq!(info["format"]["duration"], "0.100000");
    let decoded = Command::new("ffmpeg")
        .args(["-v", "error", "-i"])
        .arg(&path)
        .args(["-map", "0:a:0", "-f", "f32le", "-"])
        .output()
        .unwrap();
    assert!(decoded.status.success());
    assert!(
        decoded
            .stdout
            .as_chunks::<4>()
            .0
            .iter()
            .any(|bytes| f32::from_le_bytes(*bytes).abs() > 0.10)
    );

    let screenshots: Vec<_> = engine
        .artifacts()
        .iter()
        .filter(|artifact| artifact["jobId"] == job.id)
        .collect();
    assert_eq!(screenshots.len(), 2);
    for (index, (artifact, color, frame_index)) in screenshots
        .into_iter()
        .zip([([70, 80, 90, 255], 2), ([130, 140, 150, 255], 4)])
        .map(|(artifact, (color, frame_index))| (artifact, color, frame_index))
        .enumerate()
    {
        assert_eq!(artifact["observed"]["tick"], 17);
        assert_eq!(artifact["activated"]["monotonicMs"], 1001.0);
        assert_eq!(artifact["result"]["mediaStart"]["index"], frame_index);
        let path = result_path(artifact);
        assert_eq!(
            path,
            cwd.path()
                .join(format!("run-fixture/-7/direct/1-{index}.png"))
        );
        let (dimensions, pixels) = png_pixels(&path);
        assert_eq!(dimensions, [20, 14]);
        assert!(
            pixels
                .as_chunks::<4>()
                .0
                .iter()
                .all(|pixel| *pixel == color)
        );
    }
    assert_eq!(
        manifest(&engine)["artifacts"].as_array().unwrap(),
        engine.artifacts()
    );
    let page: Vec<_> = engine.events(1, 2).collect();
    assert_eq!(page[0]["sequence"], 2);
    assert_eq!(page[1]["value"], video);
    if let Some(path) = std::env::var_os("BEDFORM_CAPTURE_EVIDENCE") {
        let evidence = json!({
            "manifest": manifest(&engine),
            "events": engine.events(0, usize::MAX).collect::<Vec<_>>()
        });
        fs::write(path, serde_json::to_vec_pretty(&evidence).unwrap()).unwrap();
    }
}

#[test]
fn manual_duration_condition_and_controlled_fixed_clock_keep_distinct_timing() {
    let (_cwd, mut engine, owner) = fixture(Tools::default(), Limits::default());
    let released = Arc::new(AtomicUsize::new(0));
    let controlled = session("controlled", "12");
    engine.attach(controlled.clone(), true).unwrap();

    assert_eq!(
        engine
            .start_video(
                owner.clone(),
                Video {
                    clock: Clock::Fixed,
                    ..Video::default()
                },
                stamp(100.0, 1)
            )
            .unwrap_err()
            .code,
        "UnsupportedCapability"
    );
    let duration = engine
        .start_video(
            owner.clone(),
            Video {
                stop: Stop::Duration { duration_ms: 100.0 },
                ..Video::default()
            },
            stamp(100.0, 1),
        )
        .unwrap();
    let condition = json!({"kind":"exists","fact":{"source":"script","name":"done"}});
    assert_eq!(
        engine
            .start_video(
                owner.clone(),
                Video {
                    stop: Stop::Condition {
                        condition: condition.clone(),
                        max_wall_clock_ms: 0.0
                    },
                    ..Video::default()
                },
                stamp(100.0, 1)
            )
            .unwrap_err()
            .code,
        "Malformed"
    );
    let matched = engine
        .start_video(
            owner.clone(),
            Video {
                stop: Stop::Condition {
                    condition: condition.clone(),
                    max_wall_clock_ms: 100.0,
                },
                ..Video::default()
            },
            stamp(100.0, 1),
        )
        .unwrap();
    let timed = engine
        .start_video(
            owner.clone(),
            Video {
                stop: Stop::Condition {
                    condition: condition.clone(),
                    max_wall_clock_ms: 50.0,
                },
                ..Video::default()
            },
            stamp(100.0, 1),
        )
        .unwrap();
    assert_eq!(
        engine.stop_condition(&owner, &matched.id).unwrap(),
        Some(&condition)
    );
    let fixed = engine
        .start_video(
            controlled.clone(),
            Video {
                fps: Some(29.97),
                clock: Clock::Fixed,
                ..Video::default()
            },
            stamp(100.0, 1),
        )
        .unwrap();
    for (index, ms) in [(0, 101.0), (1, 106.0), (2, 125.0)] {
        engine
            .frame(&owner, frame(index, ms, [180, 10, 20, 255], &released))
            .unwrap();
        engine
            .frame(&controlled, frame(index, ms, [8, 28, 180, 255], &released))
            .unwrap();
    }
    assert_eq!(released.load(Ordering::SeqCst), 6);
    assert!(
        engine
            .condition_changed(&owner, &matched.id, false, stamp(129.0, 1))
            .unwrap()
            .is_none()
    );
    let matched = engine
        .condition_changed(&owner, &matched.id, true, stamp(130.0, 1))
        .unwrap()
        .unwrap();
    assert_eq!(matched["result"]["kind"], "completed");
    assert_eq!(matched["truncation"], json!([]));
    engine.advance_session(&owner, stamp(200.0, 3)).unwrap();
    let timed = engine
        .stop_video(&owner, &timed.id, stamp(205.0, 3))
        .unwrap();
    assert_eq!(timed["truncation"], json!(["stopDeadline"]));
    assert_eq!(probe(&result_path(&timed))["streams"][0]["nb_frames"], "3");
    let duration = engine
        .stop_video(&owner, &duration.id, stamp(205.0, 3))
        .unwrap();
    assert_eq!(
        probe(&result_path(&duration))["streams"][0]["nb_frames"],
        "6"
    );
    let fixed = engine
        .stop_video(&controlled, &fixed.id, stamp(900.0, 20))
        .unwrap();
    assert_eq!(fixed["droppedFrames"], 0);
    assert_eq!(fixed["result"]["mediaEnd"]["mediaPtsUs"], 66_733);
    assert_eq!(probe(&result_path(&fixed))["streams"][0]["nb_frames"], "3");
}

#[test]
fn resolved_history_preserves_frame_identity_and_prepends_media() {
    let (_cwd, mut engine, owner) = fixture(Tools::default(), Limits::default());
    let released = Arc::new(AtomicUsize::new(0));
    let frames = vec![
        frame(1, 100.0, [12, 31, 150, 255], &released),
        frame(2, 120.0, [11, 160, 28, 255], &released),
    ];
    let occurrence = json!({"name":"jumped","activation":3,"observed":stamp(124.0, 11),"activated":stamp(130.0, 12)});
    let warning = json!({"reason":"historyWarmUp","occurrence":occurrence,"requestedMs":60.0,"retentionMs":90.0,"availableMs":30.0,"effectiveMs":30.0});
    let plan: CapturePlan = serde_json::from_value(json!({
        "session":owner,"occurrence":occurrence,"warnings":[
            {"session":owner,"warning":warning,"sink":"hostConsole"},
            {"session":owner,"warning":warning,"sink":"mcp"}
        ],
        "lookBack":{"requestedMs":60,"effectiveMs":30,"availableMs":30,"retentionMs":90},
        "screenshot":{"kind":"historical","epoch":7,"targetMs":108,
            "frames":[{"frame":frames[0].description().frame,"segmentId":"segment-1","keyframe":true}],"screenshot":{}},
        "video":{"video":{"stop":{"kind":"duration","durationMs":50}},"activated":stamp(130.0, 12),
            "history":{"session":owner,"epoch":7,"interval":{"startMs":100,"endMs":130}},
            "post":{"startMs":130,"endMs":180}}
    })).unwrap();
    let jobs = engine
        .capture_plan(
            plan,
            HistoryMedia {
                epoch: 7,
                frames,
                audio: Vec::new(),
            },
        )
        .unwrap();
    assert!(jobs.failures.is_empty(), "{:?}", jobs.failures);
    assert_eq!(released.load(Ordering::SeqCst), 2);
    let first = &engine.artifacts()[0];
    assert_eq!(first["result"]["source"], "videoDerived");
    assert_eq!(first["result"]["mediaStart"]["index"], 1);
    assert!(result_path(first).ends_with("run-fixture/-7/jumped/3-0.png"));
    for (index, ms) in [(3, 137.0), (4, 160.0)] {
        engine
            .frame(&owner, frame(index, ms, [31, 172, 18, 255], &released))
            .unwrap();
    }
    let video = engine
        .stop_video(&owner, &jobs.video.unwrap().id, stamp(180.0, 13))
        .unwrap();
    assert_eq!(video["result"]["source"], "mixed", "{video:#}");
    assert_eq!(video["result"]["mediaStart"]["at"]["monotonicMs"], 100.0);
    assert_eq!(video["result"]["mediaEnd"]["at"]["monotonicMs"], 160.0);
    assert_eq!(video["warnings"], json!([warning]));
    assert_eq!(video["truncation"], json!(["historyWarmUp"]));
    assert_eq!(video["lookBack"]["effectiveMs"], 30.0);
}

#[test]
fn collisions_and_unsafe_paths_never_overwrite_and_cancellation_releases_reservations() {
    let (cwd, mut engine, owner) = fixture(Tools::default(), Limits::default());
    let at = stamp(50.0, 1);
    let shot = |filename: &str| Screenshot {
        output: Output {
            filename: Some(filename.into()),
            ..Output::default()
        },
        ..Screenshot::default()
    };
    for filename in [
        "../outside.png",
        "/root.png",
        "C:\\absolute.png",
        "a//b.png",
        "con.txt",
        "a:stream.png",
        "other./b.png",
        "folder~/b.png",
        "COM¹.png",
    ] {
        assert_eq!(
            engine
                .screenshot(request(&owner, at, 51.0, &[0.0]), shot(filename), at)
                .unwrap_err()
                .code,
            "InvalidPath"
        );
    }
    for template in ["{other}", "{ext", "wrong}"] {
        let screenshot = Screenshot {
            output: Output {
                template: Some(template.into()),
                ..Output::default()
            },
            ..Screenshot::default()
        };
        assert_eq!(
            engine
                .screenshot(request(&owner, at, 51.0, &[0.0]), screenshot, at)
                .unwrap_err()
                .code,
            "InvalidPath"
        );
    }
    let existing = cwd.path().join("Existing.png");
    fs::write(&existing, b"owned by caller").unwrap();
    assert_eq!(
        engine
            .screenshot(request(&owner, at, 51.0, &[0.0]), shot("existing.png"), at)
            .unwrap_err()
            .code,
        "Collision"
    );
    assert_eq!(
        engine
            .screenshot(request(&owner, at, 51.0, &[0.0, 1.0]), shot("same.png"), at)
            .unwrap_err()
            .code,
        "Collision"
    );
    let job = engine
        .screenshot(request(&owner, at, 51.0, &[0.0]), shot("reserved.png"), at)
        .unwrap();
    assert_eq!(
        engine
            .screenshot(request(&owner, at, 51.0, &[0.0]), shot("Reserved.png"), at)
            .unwrap_err()
            .code,
        "Collision"
    );
    engine.cancel(&owner, &job.id).unwrap();
    assert_eq!(
        engine.artifacts().last().unwrap()["result"]["kind"],
        "interrupted"
    );
    let retry = engine
        .screenshot(request(&owner, at, 51.0, &[0.0]), shot("reserved.png"), at)
        .unwrap();
    fs::write(cwd.path().join("RESERVED.PNG"), b"won publication race").unwrap();
    let released = Arc::new(AtomicUsize::new(0));
    engine
        .frame(&owner, frame(1, 52.0, [130, 20, 31, 255], &released))
        .unwrap();
    let artifact = engine.artifacts().last().unwrap();
    assert_eq!(artifact["jobId"], retry.id);
    assert_eq!(artifact["result"]["failure"]["code"], "Collision");
    assert_eq!(fs::read(existing).unwrap(), b"owned by caller");
    assert_eq!(
        fs::read(cwd.path().join("RESERVED.PNG")).unwrap(),
        b"won publication race"
    );
    assert!(!fs::read_dir(cwd.path()).unwrap().any(|entry| {
        entry
            .unwrap()
            .file_name()
            .to_string_lossy()
            .ends_with(".tmp")
    }));
    assert_eq!(
        manifest(&engine)["artifacts"].as_array().unwrap(),
        engine.artifacts()
    );
}

#[test]
fn replaced_manifest_is_preserved_and_detached_session_stays_revoked() {
    let (_cwd, mut engine, owner) = fixture(Tools::default(), Limits::default());
    let at = stamp(50.0, 1);
    let job = engine
        .screenshot(request(&owner, at, 51.0, &[0.0]), Screenshot::default(), at)
        .unwrap();
    let path = engine.manifest_path().to_owned();
    let displaced = path.with_file_name("displaced.json");
    fs::rename(&path, &displaced).unwrap();
    fs::write(&path, b"someone else's file").unwrap();
    assert_eq!(engine.detach(&owner).unwrap_err().code, "Collision");
    assert_eq!(
        engine.attach(owner, false).unwrap_err().code,
        "StaleSession"
    );
    assert_eq!(fs::read(&path).unwrap(), b"someone else's file");
    assert_eq!(engine.artifacts().last().unwrap()["jobId"], job.id);
    fs::remove_file(&path).unwrap();
    fs::rename(&displaced, &path).unwrap();
    engine.flush().unwrap();
    assert_eq!(
        manifest(&engine)["artifacts"][0]["result"]["kind"],
        "interrupted"
    );
}

#[test]
fn directory_links_cannot_redirect_artifacts() {
    let (cwd, mut engine, owner) = fixture(Tools::default(), Limits::default());
    let outside = cwd.path().join("outside");
    fs::create_dir(&outside).unwrap();
    let redirect = cwd.path().join("redirect");
    #[cfg(unix)]
    std::os::unix::fs::symlink(&outside, &redirect).unwrap();
    #[cfg(windows)]
    {
        let result = Command::new("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command",
            "$ErrorActionPreference = 'Stop'; New-Item -ItemType Junction -Path $env:BEDFORM_CAPTURE_TEST_LINK -Target $env:BEDFORM_CAPTURE_TEST_TARGET | Out-Null"])
            .env("BEDFORM_CAPTURE_TEST_LINK", &redirect).env("BEDFORM_CAPTURE_TEST_TARGET", &outside)
            .output().unwrap();
        assert!(result.status.success(), "{:?}", result.stderr);
    }
    let at = stamp(50.0, 1);
    let config = Screenshot {
        output: Output {
            directory: Some(redirect),
            ..Output::default()
        },
        ..Screenshot::default()
    };
    assert_eq!(
        engine
            .screenshot(request(&owner, at, 51.0, &[0.0]), config, at)
            .unwrap_err()
            .code,
        "InvalidPath"
    );
    assert!(fs::read_dir(outside).unwrap().next().is_none());
}

#[test]
fn independent_failures_and_shutdown_flush_terminal_status() {
    let (cwd, mut engine, owner) = fixture(
        Tools {
            ffmpeg: "missing-capture-ffmpeg".into(),
            ..Tools::default()
        },
        Limits {
            active_jobs: 3,
            staging_bytes: 4096,
            ..Limits::default()
        },
    );
    let released = Arc::new(AtomicUsize::new(0));
    let start = stamp(100.0, 5);
    let missing_encoder = engine
        .start_video(owner.clone(), Video::default(), start)
        .unwrap();
    let quota = engine
        .start_video(owner.clone(), Video::default(), start)
        .unwrap();
    let captured = engine
        .screenshot(
            request(&owner, start, 105.0, &[0.0, 100.0]),
            Screenshot::default(),
            start,
        )
        .unwrap();
    let invalid = engine
        .screenshot(
            request(&owner, start, 105.0, &[0.0]),
            Screenshot::default(),
            start,
        )
        .unwrap_err();
    assert_eq!(invalid.code, "ResourceLimit");
    engine
        .frame(&owner, frame(1, 108.0, [3, 90, 100, 255], &released))
        .unwrap();
    let failed = engine
        .stop_video(&owner, &missing_encoder.id, stamp(116.0, 5))
        .unwrap();
    assert_eq!(failed["result"]["failure"]["code"], "EncoderFailed");
    assert!(!result_path(&failed).exists());
    engine
        .frame(&owner, frame(2, 500.0, [110, 2, 90, 255], &released))
        .unwrap();
    let failure = engine
        .stop_video(&owner, &quota.id, stamp(501.0, 10))
        .unwrap();
    assert_eq!(failure["result"]["failure"]["code"], "ResourceLimit");
    let abandoned = engine
        .start_video(owner.clone(), Video::default(), stamp(502.0, 10))
        .unwrap();
    let unavailable = engine
        .screenshot(
            request(&owner, start, 110.0, &[0.0]),
            Screenshot::default(),
            start,
        )
        .unwrap();
    let stale = session("intruder", "8");
    assert_eq!(
        engine
            .frame(&stale, frame(3, 505.0, [0, 1, 2, 255], &released))
            .unwrap_err()
            .code,
        "StaleSession"
    );
    assert_eq!(released.load(Ordering::SeqCst), 3);
    // Keep the video open while the unserved screenshot expires.
    engine
        .advance_session(&owner, stamp(10_111.0, 200))
        .unwrap();
    assert_eq!(engine.artifacts().last().unwrap()["jobId"], unavailable.id);
    assert_eq!(
        engine.artifacts().last().unwrap()["result"]["failure"]["code"],
        "Timeout"
    );
    let path = engine.manifest_path().to_owned();
    let existing = fs::read(&path).unwrap();
    assert!(
        CaptureRun::open(
            cwd.path(),
            &owner.run_id,
            Tools::default(),
            Limits::default()
        )
        .is_err()
    );
    assert_eq!(fs::read(&path).unwrap(), existing);
    drop(engine);
    let saved: Value = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
    let artifacts = saved["artifacts"].as_array().unwrap();
    assert!(
        artifacts
            .iter()
            .any(|artifact| artifact["jobId"] == captured.id
                && artifact["result"]["kind"] == "completed")
    );
    assert_eq!(artifacts.last().unwrap()["jobId"], abandoned.id);
    assert_eq!(artifacts.last().unwrap()["result"]["kind"], "interrupted");
}
