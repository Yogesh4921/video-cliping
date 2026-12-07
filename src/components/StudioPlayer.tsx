import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { SilenceInterval, TranscriptSegment, ViralClip } from '../types';
import { formatTimecode } from '../utils/format';

interface StudioPlayerProps {
  projectId: string;
  projectDuration: number;
  sourceLanguage: string;
  transcript: TranscriptSegment[];
  silences: SilenceInterval[];
  clip: ViralClip;
  seekRequestSec: number | null;
  onTrimChange: (startSec: number, endSec: number) => void;
}

export const StudioPlayer: React.FC<StudioPlayerProps> = ({
  projectId,
  projectDuration,
  sourceLanguage,
  transcript,
  silences,
  clip,
  seekRequestSec,
  onTrimChange,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const bgVideoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(clip.startSec);

  const activeLang = clip.settings.language || sourceLanguage;
  const translated = activeLang !== sourceLanguage ? clip.translations[activeLang] : undefined;

  const activeSegments = useMemo(() => {
    const sourceSegs = translated ? translated.segments : transcript;
    return sourceSegs.filter((s) => s.endSec > clip.startSec && s.startSec < clip.endSec);
  }, [translated, transcript, clip.startSec, clip.endSec]);

  const activeHook = translated ? translated.hookText : clip.hookText;

  // Sync video to clip start when clip changes
  useEffect(() => {
    const vid = videoRef.current;
    const bgVid = bgVideoRef.current;
    setIsPlaying(false);
    setCurrentTime(clip.startSec);
    if (vid) {
      vid.pause();
      vid.currentTime = clip.startSec;
    }
    if (bgVid) {
      bgVid.pause();
      bgVid.currentTime = clip.startSec;
    }
  }, [clip.id, clip.startSec]);

  // Handle external seek requests (e.g. clicking a transcript line)
  useEffect(() => {
    if (seekRequestSec === null) return;
    const clamped = Math.max(clip.startSec, Math.min(clip.endSec - 0.1, seekRequestSec));
    if (videoRef.current) videoRef.current.currentTime = clamped;
    if (bgVideoRef.current) bgVideoRef.current.currentTime = clamped;
    setCurrentTime(clamped);
  }, [seekRequestSec, clip.startSec, clip.endSec]);

  const handleTimeUpdate = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const t = vid.currentTime;

    if (t >= clip.endSec) {
      vid.currentTime = clip.startSec;
      if (bgVideoRef.current) bgVideoRef.current.currentTime = clip.startSec;
      setCurrentTime(clip.startSec);
      return;
    }

    // Preview silence skipping if removeSilences is enabled
    if (clip.settings.removeSilences) {
      const insideSilence = silences.find(
        (s) =>
          t >= Math.max(clip.startSec, s.startSec + 0.14) &&
          t < Math.min(clip.endSec, s.endSec - 0.14) &&
          s.durationSec >= 0.45
      );
      if (insideSilence) {
        const skipTo = Math.min(clip.endSec - 0.05, insideSilence.endSec - 0.12);
        if (skipTo > t) {
          vid.currentTime = skipTo;
          if (bgVideoRef.current) bgVideoRef.current.currentTime = skipTo;
          setCurrentTime(skipTo);
          return;
        }
      }
    }

    setCurrentTime(t);
  };

  const togglePlay = async () => {
    const vid = videoRef.current;
    const bgVid = bgVideoRef.current;
    if (!vid) return;

    if (isPlaying) {
      vid.pause();
      bgVid?.pause();
      setIsPlaying(false);
    } else {
      if (vid.currentTime < clip.startSec || vid.currentTime >= clip.endSec) {
        vid.currentTime = clip.startSec;
        if (bgVid) bgVid.currentTime = clip.startSec;
      }
      try {
        await vid.play();
        if (bgVid && clip.settings.framingMode === 'blur_fit') {
          bgVid.currentTime = vid.currentTime;
          await bgVid.play().catch(() => {});
        }
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
      }
    }
  };

  const toggleMute = () => {
    if (videoRef.current) {
      videoRef.current.muted = !isMuted;
    }
    setIsMuted(!isMuted);
  };

  const restartClip = () => {
    if (videoRef.current) videoRef.current.currentTime = clip.startSec;
    if (bgVideoRef.current) bgVideoRef.current.currentTime = clip.startSec;
    setCurrentTime(clip.startSec);
  };

  const currentCaption = useMemo(() => {
    if (clip.settings.captionStyle === 'off') return null;
    return activeSegments.find((s) => currentTime >= s.startSec && currentTime <= s.endSec) ?? null;
  }, [activeSegments, currentTime, clip.settings.captionStyle]);

  const showHookBanner =
    clip.settings.burnHook &&
    activeHook.trim().length > 0 &&
    currentTime >= clip.startSec &&
    currentTime <= clip.startSec + 3.2;

  const isZoomActive =
    clip.settings.smartZoom &&
    clip.zoomMoments.some((z) => currentTime >= z.timestampSec - 0.2 && currentTime <= z.timestampSec + 1.8);

  const clipDuration = Math.max(1, clip.endSec - clip.startSec);
  const progressPct = Math.max(0, Math.min(100, ((currentTime - clip.startSec) / clipDuration) * 100));

  const frameDimensionsClass =
    clip.settings.aspectRatio === '9:16'
      ? 'aspect-[9/16] h-[460px]'
      : clip.settings.aspectRatio === '1:1'
        ? 'aspect-square h-[430px]'
        : 'aspect-video w-full max-w-[640px]';

  const objectPosition =
    clip.settings.framingMode === 'smart_track'
      ? `${Math.round(clip.subjectFocusX * 100)}% 50%`
      : '50% 50%';

  const videoSrc = `/api/media/video/${projectId}`;

  return (
    <div className="flex h-full flex-col justify-between bg-[#0E1117] px-5 py-4">
      <div className="flex items-center justify-between border-b border-white/8 pb-3">
        <div className="min-w-0">
          <h2 className="truncate font-display text-base font-semibold text-white">
            {clip.title}
          </h2>
          <p className="mt-0.5 font-mono text-xs text-[#9CA3AF] tabular-nums">
            {formatTimecode(clip.startSec)} – {formatTimecode(clip.endSec)} ·{' '}
            {clipDuration.toFixed(1)}s · {clip.settings.aspectRatio} · Score {clip.viralScore}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onTrimChange(Math.max(0, clip.startSec - 0.5), clip.endSec)}
            title="Extend start 0.5s earlier"
            className="flex items-center gap-0.5 rounded-md border border-white/10 bg-[#151923] px-2 py-1 text-xs font-medium text-[#D1D5DB] hover:bg-[#1D2330]"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            <span>-0.5s In</span>
          </button>
          <button
            type="button"
            onClick={() => onTrimChange(Math.min(clip.endSec - 2, clip.startSec + 0.5), clip.endSec)}
            title="Trim start 0.5s later"
            className="rounded-md border border-white/10 bg-[#151923] px-2 py-1 text-xs font-medium text-[#D1D5DB] hover:bg-[#1D2330]"
          >
            +0.5s In
          </button>
          <button
            type="button"
            onClick={() => onTrimChange(clip.startSec, Math.max(clip.startSec + 2, clip.endSec - 0.5))}
            title="Trim end 0.5s earlier"
            className="rounded-md border border-white/10 bg-[#151923] px-2 py-1 text-xs font-medium text-[#D1D5DB] hover:bg-[#1D2330]"
          >
            -0.5s Out
          </button>
          <button
            type="button"
            onClick={() => onTrimChange(clip.startSec, Math.min(projectDuration, clip.endSec + 0.5))}
            title="Extend end 0.5s later"
            className="flex items-center gap-0.5 rounded-md border border-white/10 bg-[#151923] px-2 py-1 text-xs font-medium text-[#D1D5DB] hover:bg-[#1D2330]"
          >
            <span>+0.5s Out</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Video Stage */}
      <div className="flex flex-1 items-center justify-center py-4">
        <div
          className={`relative overflow-hidden rounded-xl border border-white/12 bg-black shadow-2xl ${frameDimensionsClass}`}
        >
          {clip.settings.framingMode === 'blur_fit' && (
            <video
              ref={bgVideoRef}
              src={videoSrc}
              muted
              playsInline
              className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-55 blur-xl"
            />
          )}

          <video
            ref={videoRef}
            src={videoSrc}
            playsInline
            muted={isMuted}
            onTimeUpdate={handleTimeUpdate}
            onClick={togglePlay}
            style={{
              objectPosition,
              transform: isZoomActive ? 'scale(1.12)' : 'scale(1)',
            }}
            className={`relative z-10 h-full w-full cursor-pointer transition-transform duration-300 ${
              clip.settings.framingMode === 'blur_fit' ? 'object-contain' : 'object-cover'
            }`}
          />

          {/* Smart Hook Opening Overlay */}
          {showHookBanner && (
            <div className="pointer-events-none absolute inset-x-4 top-8 z-20 flex justify-center">
              <div className="rounded-lg bg-[#0B0D11]/90 px-3.5 py-2 text-center shadow-lg border border-white/15">
                <p className="font-display text-sm font-extrabold uppercase tracking-tight text-white">
                  {activeHook}
                </p>
              </div>
            </div>
          )}

          {/* Live Synchronized Caption Overlay */}
          {currentCaption && (
            <div className="pointer-events-none absolute inset-x-4 bottom-10 z-20 flex justify-center">
              {clip.settings.captionStyle === 'bold_impact' && (
                <p
                  className="text-center font-display text-base font-extrabold leading-snug text-white"
                  style={{
                    textShadow: '0 2px 6px rgba(0,0,0,0.95), 0 0 2px rgba(0,0,0,1)',
                  }}
                >
                  {currentCaption.text}
                </p>
              )}
              {clip.settings.captionStyle === 'minimal_clean' && (
                <p className="rounded-md bg-[#0B0D11]/85 px-3 py-1.5 text-center text-sm font-semibold leading-snug text-white">
                  {currentCaption.text}
                </p>
              )}
              {clip.settings.captionStyle === 'karaoke_gold' && (
                <p
                  className="text-center font-display text-base font-extrabold leading-snug text-[#FACC15]"
                  style={{
                    textShadow: '0 2px 6px rgba(0,0,0,0.95), 0 0 3px rgba(0,0,0,1)',
                  }}
                >
                  {currentCaption.text}
                </p>
              )}
            </div>
          )}

          {/* Center Play Trigger when Paused */}
          {!isPlaying && (
            <button
              type="button"
              onClick={togglePlay}
              aria-label="Play clip preview"
              className="absolute inset-0 z-30 flex items-center justify-center bg-black/25 transition-opacity hover:bg-black/35"
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/95 text-[#0B0D11] shadow-lg">
                <Play className="ml-0.5 h-5 w-5 fill-current" />
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Transport & Timeline Scrubber */}
      <div className="border-t border-white/8 pt-3">
        <div
          className="relative h-6 cursor-pointer select-none"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            const target = clip.startSec + ratio * clipDuration;
            if (videoRef.current) videoRef.current.currentTime = target;
            if (bgVideoRef.current) bgVideoRef.current.currentTime = target;
            setCurrentTime(target);
          }}
        >
          <div className="absolute inset-x-0 top-2.5 h-1.5 rounded-full bg-white/12">
            {/* Silence markers */}
            {silences
              .filter((s) => s.endSec > clip.startSec && s.startSec < clip.endSec)
              .map((s, idx) => {
                const left = Math.max(0, ((s.startSec - clip.startSec) / clipDuration) * 100);
                const width = Math.min(
                  100 - left,
                  ((Math.min(clip.endSec, s.endSec) - Math.max(clip.startSec, s.startSec)) /
                    clipDuration) *
                    100
                );
                return (
                  <div
                    key={idx}
                    title={`Silence (${s.durationSec}s)`}
                    className="absolute top-0 h-full bg-[#D97706]/65"
                    style={{ left: `${left}%`, width: `${Math.max(1, width)}%` }}
                  />
                );
              })}

            {/* Playback progress */}
            <div
              className="relative h-full rounded-full bg-[#2563EB]"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          {/* Smart Zoom Markers */}
          {clip.zoomMoments.map((z) => {
            const pct = ((z.timestampSec - clip.startSec) / clipDuration) * 100;
            if (pct < 0 || pct > 100) return null;
            return (
              <div
                key={z.id}
                title={`Smart Zoom (${z.zoomFactor}x): ${z.reason}`}
                className="absolute top-1 h-4 w-0.5 bg-[#60A5FA]"
                style={{ left: `${pct}%` }}
              />
            );
          })}
        </div>

        <div className="mt-1 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={togglePlay}
              className="flex h-8 items-center gap-1.5 rounded-md bg-white/10 px-3 text-xs font-medium text-white hover:bg-white/15"
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>
            <button
              type="button"
              onClick={restartClip}
              aria-label="Restart clip"
              className="flex h-8 w-8 items-center justify-center rounded-md border border-white/10 text-[#D1D5DB] hover:bg-white/10"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={toggleMute}
              aria-label={isMuted ? 'Unmute preview' : 'Mute preview'}
              className="flex h-8 w-8 items-center justify-center rounded-md border border-white/10 text-[#D1D5DB] hover:bg-white/10"
            >
              {isMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>
          </div>

          <div className="font-mono text-xs text-[#9CA3AF] tabular-nums">
            {formatTimecode(Math.max(0, currentTime - clip.startSec))} /{' '}
            {formatTimecode(clipDuration)}
          </div>
        </div>
      </div>
    </div>
  );
};
