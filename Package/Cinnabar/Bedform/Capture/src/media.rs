//! Bounded media staging and verified MP4/H.264 finalization.

use std::{
    fs::{self, File},
    io::{self, BufWriter, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::Arc,
    thread,
    time::{Duration, Instant},
};

use serde_json::Value;
use tempfile::TempDir;

use crate::output::Destination;
use crate::{
    Audio, Clock, Failure, Frame, FrameTime, Limits, PixelFormat, Result, Stamp, contract,
    model::{MAX_SAFE, limited, malformed, valid_stamp},
};

#[derive(Clone, Debug)]
pub struct Tools {
    pub ffmpeg: PathBuf,
    pub ffprobe: PathBuf,
}

impl Default for Tools {
    fn default() -> Self {
        Self {
            ffmpeg: "ffmpeg".into(),
            ffprobe: "ffprobe".into(),
        }
    }
}

/// Tightly packed RGBA shared by every output consuming the same completed frame.
pub(crate) struct Pixels {
    pub time: FrameTime,
    pub width: u32,
    pub height: u32,
    pub rgba: Arc<[u8]>,
}

impl Pixels {
    pub(crate) fn from_frame(frame: &Frame, limit: usize) -> Result<Self> {
        let descriptor = frame.description();
        let row = (descriptor.width as usize)
            .checked_mul(4)
            .ok_or_else(|| limited("Frame width overflowed"))?;
        let padded = descriptor.row_stride as usize;
        let size = padded
            .checked_mul(descriptor.height as usize)
            .ok_or_else(|| limited("Frame size overflowed"))?;
        if size > limit {
            return Err(limited("Frame exceeds the media byte limit"));
        }
        if row == 0
            || descriptor.height == 0
            || padded < row
            || frame.bytes().len() != size
            || !valid_stamp(descriptor.frame.at)
            || descriptor.frame.index > MAX_SAFE
            || descriptor
                .frame
                .media_pts_us
                .is_some_and(|pts| pts > MAX_SAFE)
        {
            return Err(malformed("Invalid frame descriptor or pixel payload"));
        }
        let mut rgba = Vec::with_capacity(row * descriptor.height as usize);
        for pixels in frame.bytes().chunks_exact(padded) {
            rgba.extend_from_slice(&pixels[..row]);
        }
        if matches!(descriptor.pixel_format, PixelFormat::Bgra8) {
            for pixel in rgba.as_chunks_mut::<4>().0 {
                pixel.swap(0, 2);
            }
        }
        Ok(Self {
            time: descriptor.frame,
            width: descriptor.width,
            height: descriptor.height,
            rgba: rgba.into(),
        })
    }

    pub(crate) fn png(&self, destination: &Destination) -> Result<()> {
        destination.publish(|file| {
            let failure = |error: png::EncodingError| match error {
                png::EncodingError::IoError(error) => Failure::io(error),
                _ => Failure::new("EncoderFailed", error.to_string()),
            };
            let mut encoder = png::Encoder::new(file, self.width, self.height);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            let mut writer = encoder.write_header().map_err(failure)?;
            writer.write_image_data(&self.rgba).map_err(failure)?;
            writer.finish().map_err(failure)
        })
    }
}

pub(crate) struct VideoWriter {
    files: TempDir,
    picture: BufWriter<File>,
    sound: Option<AudioWriter>,
    audio_requested: bool,
    fps: f64,
    clock: Clock,
    origin: f64,
    limit: u64,
    slots: u64,
    previous: Option<Arc<[u8]>>,
    dimensions: Option<(u32, u32)>,
    start: Option<FrameTime>,
    end: Option<FrameTime>,
    pub drops: u64,
}

struct AudioWriter {
    file: BufWriter<File>,
    sample_rate: u32,
    channels: u32,
    frames: u64,
}

impl VideoWriter {
    pub(crate) fn new(
        staging: &Path,
        fps: f64,
        clock: Clock,
        origin: f64,
        audio: bool,
        limit: u64,
    ) -> Result<Self> {
        let files = tempfile::Builder::new()
            .prefix("video-")
            .tempdir_in(staging)
            .map_err(Failure::io)?;
        let picture =
            BufWriter::new(File::create(files.path().join("frames.rgba")).map_err(Failure::io)?);
        Ok(Self {
            files,
            picture,
            sound: None,
            audio_requested: audio,
            fps,
            clock,
            origin,
            limit,
            slots: 0,
            previous: None,
            dimensions: None,
            start: None,
            end: None,
            drops: 0,
        })
    }

    fn scaled(&self, ms: f64) -> f64 {
        (ms - self.origin).max(0.0) * self.fps / 1000.0
    }

    pub(crate) fn push(&mut self, frame: &Pixels) -> Result<()> {
        let dimensions = (frame.width, frame.height);
        if self.dimensions.is_some_and(|size| size != dimensions) {
            return Err(Failure::new(
                "EncoderFailed",
                "The video frame size changed during capture",
            ));
        }
        let slot = match self.clock {
            Clock::RealTime => slot_number(self.scaled(frame.time.at.monotonic_ms).floor())?,
            Clock::Fixed => self.slots,
        };
        if slot < self.slots {
            self.drops = self.drops.saturating_add(1);
            return Ok(());
        }
        self.check_size(slot + 1, frame.rgba.len() as u64, self.audio_bytes())?;
        let prior = self.previous.as_deref().unwrap_or(&frame.rgba);
        for _ in self.slots..slot {
            self.picture.write_all(prior).map_err(Failure::io)?;
        }
        self.drops = self.drops.saturating_add(slot - self.slots);
        self.picture.write_all(&frame.rgba).map_err(Failure::io)?;
        self.slots = slot + 1;
        self.dimensions = Some(dimensions);
        self.previous = Some(frame.rgba.clone());
        self.start.get_or_insert(frame.time);
        self.end = Some(frame.time);
        Ok(())
    }

    pub(crate) fn audio(&mut self, audio: &Audio) -> Result<()> {
        if !self.audio_requested {
            return Ok(());
        }
        let descriptor = audio.description();
        let width = u64::from(descriptor.channels) * 4;
        let size = u64::from(descriptor.frames).checked_mul(width);
        if !valid_stamp(descriptor.at)
            || descriptor.sample_rate == 0
            || !(1..=8).contains(&descriptor.channels)
            || descriptor.frames == 0
            || size != Some(audio.bytes().len() as u64)
        {
            return Err(malformed("Invalid audio descriptor or payload"));
        }
        let offset =
            (descriptor.at.monotonic_ms - self.origin) * f64::from(descriptor.sample_rate) / 1000.0;
        let timeline_start = slot_number(offset.round().max(0.0))?;
        let previous = self.sound.as_ref().map_or(0, |sound| sound.frames);
        let negative = slot_number((-offset).round().max(0.0))?;
        let skip = negative
            .saturating_add(previous.saturating_sub(timeline_start))
            .min(u64::from(descriptor.frames));
        if skip == u64::from(descriptor.frames) {
            return Ok(());
        }
        let first = timeline_start.max(previous);
        let final_count = first
            .checked_add(u64::from(descriptor.frames) - skip)
            .ok_or_else(|| limited("Audio staging limit exceeded"))?;
        let bytes = final_count
            .checked_mul(width)
            .ok_or_else(|| limited("Audio staging limit exceeded"))?;
        self.check_size(self.slots, self.pixel_bytes(), bytes)?;
        if self.sound.is_none() {
            self.sound = Some(AudioWriter {
                file: BufWriter::new(
                    File::create(self.files.path().join("audio.f32")).map_err(Failure::io)?,
                ),
                channels: descriptor.channels,
                sample_rate: descriptor.sample_rate,
                frames: 0,
            });
        }
        let sound = self.sound.as_mut().expect("audio staging exists");
        if (sound.channels, sound.sample_rate) != (descriptor.channels, descriptor.sample_rate) {
            return Err(Failure::new(
                "EncoderFailed",
                "Audio layout changed during capture",
            ));
        }
        silence(&mut sound.file, (first - sound.frames) * width)?;
        sound
            .file
            .write_all(&audio.bytes()[(skip * width) as usize..])
            .map_err(Failure::io)?;
        sound.frames = final_count;
        Ok(())
    }

    fn pixel_bytes(&self) -> u64 {
        self.previous.as_ref().map_or(0, |rgba| rgba.len() as u64)
    }
    fn audio_bytes(&self) -> u64 {
        self.sound
            .as_ref()
            .map_or(0, |sound| sound.frames * u64::from(sound.channels) * 4)
    }

    fn check_size(&self, slots: u64, pixels: u64, audio: u64) -> Result<()> {
        if slots
            .checked_mul(pixels)
            .and_then(|used| used.checked_add(audio))
            .is_none_or(|used| used > self.limit)
        {
            return Err(limited("Video exceeds its staging byte budget"));
        }
        Ok(())
    }

    pub(crate) fn finish(
        mut self,
        stop: Stamp,
        tools: &Tools,
        limits: &Limits,
        dest: &Destination,
    ) -> Result<(FrameTime, FrameTime, u64)> {
        let (width, height) = self
            .dimensions
            .ok_or_else(|| Failure::new("FrameUnavailable", "The recording received no frames"))?;
        if self.clock == Clock::RealTime {
            let last = slot_number(self.scaled(stop.monotonic_ms).ceil())?.max(self.slots);
            self.check_size(last, self.pixel_bytes(), self.audio_bytes())?;
            let prior = self.previous.as_deref().expect("recording contains frames");
            for _ in self.slots..last {
                self.picture.write_all(prior).map_err(Failure::io)?;
            }
            self.drops = self.drops.saturating_add(last - self.slots);
            self.slots = last;
        }
        self.picture.flush().map_err(Failure::io)?;
        let target_audio = if let Some(sound) = &self.sound {
            let frames = slot_number(
                (self.slots as f64 * f64::from(sound.sample_rate) / self.fps)
                    .round()
                    .max(1.0),
            )?;
            let bytes = frames
                .checked_mul(u64::from(sound.channels) * 4)
                .ok_or_else(|| limited("Audio staging limit exceeded"))?;
            self.check_size(self.slots, self.pixel_bytes(), bytes)?;
            Some((frames, bytes))
        } else {
            if self.audio_requested {
                return Err(Failure::new(
                    "FrameUnavailable",
                    "The recording received no requested audio",
                ));
            }
            None
        };
        if let Some((frames, bytes)) = target_audio {
            let sound = self.sound.as_mut().expect("audio staging exists");
            if frames > sound.frames {
                silence(
                    &mut sound.file,
                    (frames - sound.frames) * u64::from(sound.channels) * 4,
                )?;
            }
            sound.file.flush().map_err(Failure::io)?;
            sound.file.get_ref().set_len(bytes).map_err(Failure::io)?;
        }
        let output = self.files.path().join("encoded.mp4");
        let mut encode = Command::new(&tools.ffmpeg);
        encode
            .args([
                "-nostdin",
                "-hide_banner",
                "-loglevel",
                "error",
                "-n",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgba",
                "-video_size",
                &format!("{width}x{height}"),
                "-framerate",
                &self.fps.to_string(),
                "-i",
            ])
            .arg(self.files.path().join("frames.rgba"));
        if let Some(sound) = &self.sound {
            encode
                .args([
                    "-f",
                    "f32le",
                    "-ar",
                    &sound.sample_rate.to_string(),
                    "-ac",
                    &sound.channels.to_string(),
                    "-i",
                ])
                .arg(self.files.path().join("audio.f32"))
                .args(["-map", "0:v:0", "-map", "1:a:0", "-c:a", "aac"]);
        }
        encode
            .args([
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "16",
                "-pix_fmt",
                "yuv420p",
                "-vf",
                "pad=ceil(iw/2)*2:ceil(ih/2)*2",
                "-movflags",
                "+faststart",
                "-f",
                "mp4",
            ])
            .arg(&output);
        run(&mut encode, limits.process_timeout, None, "FFmpeg encoding")?;
        self.verify(&output, tools, limits.process_timeout)?;
        let mut start = self.start.expect("first frame");
        let mut end = self.end.expect("last frame");
        start.media_pts_us = Some(0);
        end.media_pts_us = Some(slot_number(
            ((self.slots - 1) as f64 / self.fps * 1_000_000.0).round(),
        )?);
        dest.publish(|file| {
            io::copy(&mut File::open(&output).map_err(Failure::io)?, file)
                .map(|_| ())
                .map_err(Failure::io)
        })?;
        Ok((start, end, self.drops))
    }

    fn verify(&self, output: &Path, tools: &Tools, timeout: Duration) -> Result<()> {
        let report = self.files.path().join("probe.json");
        let mut probe = Command::new(&tools.ffprobe);
        probe
            .args([
                "-v",
                "error",
                "-show_entries",
                "stream=codec_name,codec_type,nb_frames:format=duration",
                "-of",
                "json",
            ])
            .arg(output);
        run(&mut probe, timeout, Some(&report), "FFprobe verification")?;
        let bytes = fs::read(report).map_err(Failure::io)?;
        let report: Value = serde_json::from_slice(&bytes)
            .map_err(|_| Failure::new("EncoderFailed", "FFprobe returned invalid JSON"))?;
        let streams = report["streams"]
            .as_array()
            .ok_or_else(|| Failure::new("EncoderFailed", "MP4 contains no streams"))?;
        let video = streams
            .iter()
            .find(|stream| stream["codec_type"] == "video");
        let frames = video.and_then(|stream| stream["nb_frames"].as_str()?.parse::<u64>().ok());
        let audio = streams
            .iter()
            .any(|stream| stream["codec_type"] == "audio" && stream["codec_name"] == "aac");
        let duration = report["format"]["duration"]
            .as_str()
            .and_then(|value| value.parse::<f64>().ok());
        if !video.is_some_and(|stream| stream["codec_name"] == contract::DEFAULT_VIDEO_CODEC)
            || frames != Some(self.slots)
            || audio != self.audio_requested
            || !duration.is_some_and(|value| value.is_finite() && value > 0.0)
        {
            return Err(Failure::new(
                "EncoderFailed",
                "MP4 streams, duration or frame count did not match capture",
            ));
        }
        let mut decode = Command::new(&tools.ffmpeg);
        decode
            .args(["-nostdin", "-v", "error", "-xerror", "-i"])
            .arg(output)
            .args(["-map", "0:v:0", "-map", "0:a:0?", "-f", "null", "-"]);
        run(&mut decode, timeout, None, "FFmpeg playback verification")
    }
}

fn slot_number(value: f64) -> Result<u64> {
    if !value.is_finite() || value < 0.0 || value > MAX_SAFE as f64 {
        return Err(limited("Media timeline exceeds the supported range"));
    }
    Ok(value as u64)
}

fn silence(file: &mut BufWriter<File>, mut bytes: u64) -> Result<()> {
    let zeros = [0u8; 8192];
    while bytes > 0 {
        let length = bytes.min(zeros.len() as u64) as usize;
        file.write_all(&zeros[..length]).map_err(Failure::io)?;
        bytes -= length as u64;
    }
    Ok(())
}

fn run(command: &mut Command, timeout: Duration, report: Option<&Path>, stage: &str) -> Result<()> {
    let stdout = match report {
        Some(path) => Stdio::from(File::create(path).map_err(Failure::io)?),
        None => Stdio::null(),
    };
    let mut child = command
        .stdin(Stdio::null())
        .stdout(stdout)
        .stderr(Stdio::null())
        .spawn()
        .map_err(|error| Failure::new("EncoderFailed", format!("{stage}: {error}")))?;
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => return Ok(()),
            Ok(Some(status)) => {
                return Err(Failure::new(
                    "EncoderFailed",
                    format!("{stage} exited with {status}"),
                ));
            }
            Ok(None) if started.elapsed() < timeout => thread::sleep(Duration::from_millis(10)),
            outcome => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(match outcome {
                    Err(error) => Failure::new("EncoderFailed", format!("{stage}: {error}")),
                    _ => Failure::new("Timeout", format!("{stage} timed out")),
                });
            }
        }
    }
}
