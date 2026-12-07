import React, { useRef, useState } from 'react';
import {
  Clapperboard,
  Film,
  Languages,
  Scissors,
  Upload,
  VolumeX,
  ZoomIn,
} from 'lucide-react';
import type { VideoProject } from '../types';

interface UploadWorkspaceProps {
  onProjectCreated: (project: VideoProject) => void;
  hasExistingProjects: boolean;
  onBrowseProjects: () => void;
}

export const UploadWorkspace: React.FC<UploadWorkspaceProps> = ({
  onProjectCreated,
  hasExistingProjects,
  onBrowseProjects,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [processingStage, setProcessingStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleFile = (file: File) => {
    setError(null);
    setUploadProgress(0);
    setProcessingStage('Uploading source video...');

    const formData = new FormData();
    formData.append('video', file);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/projects/upload', true);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        const pct = Math.round((event.loaded / event.total) * 100);
        setUploadProgress(pct);
        if (pct >= 100) {
          setProcessingStage('Probing streams, detecting silences, and ranking viral moments...');
        }
      }
    };

    xhr.onload = () => {
      setUploadProgress(null);
      setProcessingStage(null);
      try {
        const data = JSON.parse(xhr.responseText) as { project?: VideoProject; error?: string };
        if (xhr.status >= 200 && xhr.status < 300 && data.project) {
          onProjectCreated(data.project);
        } else {
          setError(data.error || 'Video processing failed.');
        }
      } catch {
        setError('Server returned an unexpected response while processing video.');
      }
    };

    xhr.onerror = () => {
      setUploadProgress(null);
      setProcessingStage(null);
      setError('Network error during video upload.');
    };

    xhr.send(formData);
  };

  const handleSampleProject = async () => {
    setError(null);
    setUploadProgress(null);
    setProcessingStage('Synthesizing dual-host podcast video and running AI highlight detection...');

    try {
      const res = await fetch('/api/projects/sample', { method: 'POST' });
      const data = (await res.json()) as { project?: VideoProject; error?: string };
      if (!res.ok || !data.project) {
        throw new Error(data.error || 'Failed to generate sample project.');
      }
      onProjectCreated(data.project);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate sample project.');
    } finally {
      setProcessingStage(null);
    }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  };

  const isBusy = processingStage !== null;

  return (
    <div className="mx-auto max-w-[1120px] px-6 py-10">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-white [text-wrap:balance]">
            Turn long-form video into ready-to-publish vertical clips
          </h1>
          <p className="mt-2 max-w-[66ch] text-[15px] leading-relaxed text-[#9CA3AF]">
            Upload a podcast, interview, lecture, or product demo. ClipGenius transcribes speech,
            ranks viral moments, reframes speakers to 9:16, removes dead pauses, and burns in
            captions with FFmpeg.
          </p>
        </div>
        {hasExistingProjects && (
          <button
            type="button"
            onClick={onBrowseProjects}
            className="shrink-0 whitespace-nowrap rounded-lg border border-white/10 bg-[#141821] px-4 py-2 text-sm font-medium text-[#E5E7EB] transition-colors hover:bg-[#1C222E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
          >
            Open Existing Projects
          </button>
        )}
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!isBusy) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={onDrop}
        className={`mt-8 rounded-xl border p-10 transition-colors ${
          isDragging
            ? 'border-[#2563EB] bg-[#2563EB]/10'
            : 'border-white/10 bg-[#12151C]'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept="video/mp4,video/quicktime,video/webm,video/x-matroska,.mp4,.mov,.webm,.mkv"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleFile(file);
            e.target.value = '';
          }}
        />

        {isBusy ? (
          <div className="mx-auto max-w-lg py-6 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-white/10 bg-[#181C26]">
              <Clapperboard className="h-5 w-5 text-[#60A5FA]" />
            </div>
            <p className="font-display text-lg font-semibold text-white">{processingStage}</p>
            {uploadProgress !== null && (
              <div className="mt-4">
                <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full bg-[#2563EB] transition-all duration-200"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
                <p className="mt-2 font-mono text-xs text-[#9CA3AF] tabular-nums">
                  {uploadProgress}% uploaded
                </p>
              </div>
            )}
            <p className="mt-3 text-xs text-[#6B7280]">
              FFmpeg audio extraction and AI highlight detection run directly on your media file.
            </p>
          </div>
        ) : (
          <div className="flex flex-col items-center text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/10 bg-[#181C26]">
              <Upload className="h-5 w-5 text-[#93C5FD]" />
            </div>
            <h2 className="mt-4 font-display text-xl font-semibold text-white">
              Drop a video file to begin clipping
            </h2>
            <p className="mt-1.5 text-sm text-[#9CA3AF]">
              Supports MP4, MOV, WebM, and MKV up to 500 MB
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="whitespace-nowrap rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
              >
                Select Video File
              </button>
              <button
                type="button"
                onClick={handleSampleProject}
                className="whitespace-nowrap rounded-lg border border-white/12 bg-[#181C26] px-5 py-2.5 text-sm font-medium text-[#E5E7EB] transition-colors hover:bg-[#202634] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
              >
                Try Sample Podcast Video
              </button>
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-6 rounded-lg border border-[#DC2626]/40 bg-[#DC2626]/10 px-4 py-3 text-sm text-[#FCA5A5]"
          >
            {error}
          </div>
        )}
      </div>

      <div className="mt-8 grid grid-cols-1 divide-y divide-white/8 border-y border-white/8 md:grid-cols-4 md:divide-x md:divide-y-0">
        <div className="py-5 md:pr-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Scissors className="h-4 w-4 text-[#60A5FA]" />
            <span>AI Viral Ranking</span>
          </div>
          <p className="mt-1.5 text-[13px] leading-relaxed text-[#9CA3AF]">
            Scores hook strength, pacing, and clarity to isolate the highest-retention segments.
          </p>
        </div>

        <div className="py-5 md:px-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Film className="h-4 w-4 text-[#60A5FA]" />
            <span>Smart 9:16 Reframing</span>
          </div>
          <p className="mt-1.5 text-[13px] leading-relaxed text-[#9CA3AF]">
            Tracks speaker horizontal position or adds blurred studio framing for Shorts and Reels.
          </p>
        </div>

        <div className="py-5 md:px-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <VolumeX className="h-4 w-4 text-[#60A5FA]" />
            <span>Silence & Smart Zoom</span>
          </div>
          <p className="mt-1.5 text-[13px] leading-relaxed text-[#9CA3AF]">
            Detects dead pauses via FFmpeg and applies dynamic emphasis zooms on key takeaways.
          </p>
        </div>

        <div className="py-5 md:pl-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Languages className="h-4 w-4 text-[#60A5FA]" />
            <span>Burn-in & Translation</span>
          </div>
          <p className="mt-1.5 text-[13px] leading-relaxed text-[#9CA3AF]">
            Renders styled ASS subtitles, exports SRT tracks, and translates clips into 8+ languages.
          </p>
        </div>
      </div>

      <div className="mt-6 flex items-center gap-6 text-xs text-[#6B7280]">
        <span className="flex items-center gap-1.5">
          <ZoomIn className="h-3.5 w-3.5" />
          Frame-accurate FFmpeg cutting
        </span>
        <span>·</span>
        <span>Batch ZIP export included</span>
        <span>·</span>
        <span>Server-side processing</span>
      </div>
    </div>
  );
};
