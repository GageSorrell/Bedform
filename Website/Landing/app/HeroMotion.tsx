"use client";

import Image from "next/image";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { HeroPetals } from "./HeroPetals";

const MotionPreference = "(prefers-reduced-motion: reduce)";

function subscribeToMotionPreference(listener: () => void) {
  const preference = window.matchMedia(MotionPreference);
  preference.addEventListener("change", listener);
  return () => preference.removeEventListener("change", listener);
}

function prefersReducedMotion() {
  return window.matchMedia(MotionPreference).matches;
}

function showPosterOnServer() {
  return true;
}

export function HeroMotion() {
  const video = useRef<HTMLVideoElement>(null);
  const userPaused = useRef(false);
  const reducedMotion = useSyncExternalStore(
    subscribeToMotionPreference,
    prefersReducedMotion,
    showPosterOnServer,
  );
  const [started, setStarted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const media = video.current;
    if (!media) return;

    // Reload the source list when the motion preference adds or removes it.
    media.load();
    if (!reducedMotion && !userPaused.current) {
      media.muted = true;
      // Autoplay may be blocked by the browser. Keep the Play button available.
      void media.play().catch(() => {});
    }
    return () => media.pause();
  }, [reducedMotion]);

  function showPoster() {
    setPlaying(false);
    setFailed(true);
  }

  function togglePlayback() {
    const media = video.current;
    if (!media) return;

    userPaused.current = !media.paused;
    if (userPaused.current) {
      media.pause();
    } else {
      media.muted = true;
      void media.play().catch(() => {});
    }
  }

  return (
    <>
      <div className="landing-hero-media" aria-hidden="true">
        <Image
          alt=""
          className="landing-hero-poster"
          fill
          preload
          sizes="100vw"
          src="/Bedform-Hero-Loop-Poster.jpg"
          unoptimized
        />
        <video
          className="landing-hero-video"
          data-visible={!reducedMotion && started && !failed}
          loop
          muted
          onEmptied={() => {
            setStarted(false);
            setPlaying(false);
            setFailed(false);
          }}
          onError={(event) => {
            if (event.target === event.currentTarget) showPoster();
          }}
          onPause={() => setPlaying(false)}
          onPlaying={() => {
            setStarted(true);
            setPlaying(true);
          }}
          playsInline
          preload="none"
          ref={video}
        >
          {!reducedMotion && (
            <>
              <source src="/Bedform-Hero-Loop.webm" type="video/webm" />
              <source src="/Bedform-Hero-Loop.mp4" type="video/mp4" onError={showPoster} />
            </>
          )}
        </video>
      </div>
      {!reducedMotion && !failed && <HeroPetals Running={playing} Shown={started} />}
      {!reducedMotion && !failed && (
        <button
          aria-label={playing ? "Pause background" : started ? "Resume background" : "Play background"}
          className="landing-hero-toggle"
          data-playing={playing}
          onClick={togglePlayback}
          type="button"
        >
          <span className="landing-motion-icon" aria-hidden="true" />
        </button>
      )}
    </>
  );
}
