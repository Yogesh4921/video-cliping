import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  FileText,
  Languages,
  SlidersHorizontal,
  TrendingUp,
} from 'lucide-react';
import type {
  AspectRatio,
  CaptionStyle,
  ClipExportSettings,
  FramingMode,
  TranscriptSegment,
  ViralClip,
} from '../types';
import { formatTimecode } from '../utils/format';

interface ClipInspectorProps {
  projectId: string;
  sourceLanguage: string;
  transcript: TranscriptSegment[];
  clip: ViralClip;
  onSeekTo: (sec: number) => void;
  onUpdateClip: (patch: {
    hookText?: string;
    subjectFocusX?: number;
    settings?: Partial<ClipExportSettings>;
    transcriptUpdates?: Array<{ id: string; text: string }>;
  }) => Promise<void>;
  onTranslateClip: (targetLanguage: string) => Promise<void>;
  onExportClip: () => Promise<void>;
  isExporting: boolean;
  isTranslating: boolean;
}

const LANGUAGES = [
  'English',
  'Spanish',
  'French',
  'German',
  'Hindi',
  'Japanese',
  'Portuguese',
  'Korean',
];

export const ClipInspector: React.FC<ClipInspectorProps> = ({
  projectId,
  sourceLanguage,
  transcript,
  clip,
  onSeekTo,
  onUpdateClip,
  onTranslateClip,
  onExportClip,
  isExporting,
  isTranslating,
}) => {
  const [activeTab, setActiveTab] = useState<'transcript' | 'customize' | 'insights'>('transcript');
  const [hookDraft, setHookDraft] = useState(clip.hookText);
  const [editedSegments, setEditedSegments] = useState<Record<string, string>>({});

  useEffect(() => {
    setHookDraft(clip.hookText);
    setEditedSegments({});
  }, [clip.id, clip.hookText]);

  const activeLang = clip.settings.language || sourceLanguage;
  const translated = activeLang !== sourceLanguage ? clip.translations[activeLang] : undefined;

  const clipSegments = useMemo(() => {
    const source = translated ? translated.segments : transcript;
    return source.filter((s) => s.endSec > clip.startSec && s.startSec < clip.endSec);
  }, [translated, transcript, clip.startSec, clip.endSec]);

  const languageOptions = useMemo(() => {
    const set = new Set([sourceLanguage, ...LANGUAGES]);
    return Array.from(set);
  }, [sourceLanguage]);

  const hasTranscriptEdits = Object.keys(editedSegments).length > 0;

  const saveTranscriptEdits = async () => {
    const updates = Object.entries(editedSegments).map(([id, text]) => ({ id, text }));
    if (updates.length === 0) return;
    await onUpdateClip({ transcriptUpdates: updates });
    setEditedSegments({});
  };

  const updateSettings = (partial: Partial<ClipExportSettings>) => {
    void onUpdateClip({ settings: partial });
  };

  return (
    <aside className="flex h-full flex-col border-l border-white/8 bg-[#12151C]">
      {/* Tab Selector */}
      <div className="border-b border-white/8 px-4 pt-3 pb-2.5">
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#0B0D11] p-1">
          <button
            type="button"
            onClick={() => setActiveTab('transcript')}
            className={`flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              activeTab === 'transcript'
                ? 'bg-[#1D2330] text-white'
                : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            <span>Transcript</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('customize')}
            className={`flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              activeTab === 'customize'
                ? 'bg-[#1D2330] text-white'
                : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Customize</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('insights')}
            className={`flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              activeTab === 'insights'
                ? 'bg-[#1D2330] text-white'
                : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            <TrendingUp className="h-3.5 w-3.5" />
            <span>Insights</span>
          </button>
        </div>
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        {activeTab === 'transcript' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="lang-select" className="flex items-center gap-1.5 text-xs font-medium text-[#9CA3AF]">
                <Languages className="h-3.5 w-3.5" />
                <span>Caption Language</span>
              </label>
              <select
                id="lang-select"
                value={activeLang}
                disabled={isTranslating}
                onChange={(e) => onTranslateClip(e.target.value)}
                className="rounded-md border border-white/12 bg-[#0B0D11] px-2.5 py-1.5 text-xs font-medium text-white focus:border-[#2563EB] focus:outline-none"
              >
                {languageOptions.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>
            </div>

            {isTranslating && (
              <p className="text-xs text-[#93C5FD]">Translating captions with Gemini...</p>
            )}

            {hasTranscriptEdits && (
              <div className="flex items-center justify-between rounded-lg border border-[#2563EB]/40 bg-[#2563EB]/10 px-3 py-2">
                <span className="text-xs text-[#BFDBFE]">Unsaved caption edits</span>
                <button
                  type="button"
                  onClick={saveTranscriptEdits}
                  className="rounded-md bg-[#2563EB] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                >
                  Save
                </button>
              </div>
            )}

            <div className="divide-y divide-white/8">
              {clipSegments.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#6B7280]">
                  No caption segments in this time window.
                </p>
              ) : (
                clipSegments.map((seg) => {
                  const value = editedSegments[seg.id] ?? seg.text;
                  return (
                    <div key={seg.id} className="py-2.5">
                      <div className="flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() => onSeekTo(seg.startSec)}
                          className="font-mono text-[11px] font-medium text-[#60A5FA] hover:underline tabular-nums"
                        >
                          {formatTimecode(seg.startSec)}
                        </button>
                        {seg.speaker && (
                          <span className="text-[11px] text-[#6B7280]">{seg.speaker}</span>
                        )}
                      </div>
                      <textarea
                        rows={2}
                        value={value}
                        onChange={(e) =>
                          setEditedSegments((prev) => ({ ...prev, [seg.id]: e.target.value }))
                        }
                        className="mt-1 w-full resize-none rounded-md border border-transparent bg-transparent px-1.5 py-1 text-[13px] leading-snug text-[#E5E7EB] transition-colors hover:border-white/10 focus:border-[#2563EB] focus:bg-[#0B0D11] focus:outline-none"
                      />
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {activeTab === 'customize' && (
          <div className="space-y-5">
            <div>
              <p className="text-xs font-medium text-[#9CA3AF]">Aspect Ratio</p>
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {(['9:16', '1:1', '16:9'] as AspectRatio[]).map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => updateSettings({ aspectRatio: ratio })}
                    className={`rounded-md border px-2.5 py-2 font-mono text-xs font-medium transition-colors ${
                      clip.settings.aspectRatio === ratio
                        ? 'border-[#2563EB] bg-[#2563EB]/15 text-white'
                        : 'border-white/10 bg-[#0B0D11] text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {ratio}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-[#9CA3AF]">Speaker Framing</p>
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'smart_track', label: 'Smart Track' },
                    { id: 'center_crop', label: 'Center' },
                    { id: 'blur_fit', label: 'Blur Fit' },
                  ] as Array<{ id: FramingMode; label: string }>
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => updateSettings({ framingMode: mode.id })}
                    className={`rounded-md border px-2 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                      clip.settings.framingMode === mode.id
                        ? 'border-[#2563EB] bg-[#2563EB]/15 text-white'
                        : 'border-white/10 bg-[#0B0D11] text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              {clip.settings.framingMode === 'smart_track' && (
                <div className="mt-3">
                  <div className="flex items-center justify-between text-[11px] text-[#9CA3AF]">
                    <span>Subject Horizontal Focus</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(clip.subjectFocusX * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.15}
                    max={0.85}
                    step={0.05}
                    value={clip.subjectFocusX}
                    onChange={(e) => onUpdateClip({ subjectFocusX: Number(e.target.value) })}
                    className="mt-1.5 w-full accent-[#2563EB]"
                  />
                </div>
              )}
            </div>

            <div>
              <p className="text-xs font-medium text-[#9CA3AF]">Auto-Caption Style</p>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'bold_impact', label: 'Bold Impact' },
                    { id: 'minimal_clean', label: 'Minimal Box' },
                    { id: 'karaoke_gold', label: 'Gold Highlight' },
                    { id: 'off', label: 'Captions Off' },
                  ] as Array<{ id: CaptionStyle; label: string }>
                ).map((style) => (
                  <button
                    key={style.id}
                    type="button"
                    onClick={() => updateSettings({ captionStyle: style.id })}
                    className={`rounded-md border px-2.5 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                      clip.settings.captionStyle === style.id
                        ? 'border-[#2563EB] bg-[#2563EB]/15 text-white'
                        : 'border-white/10 bg-[#0B0D11] text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {style.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3 border-t border-white/8 pt-4">
              <p className="text-xs font-medium text-[#9CA3AF]">FFmpeg Enhancements</p>

              <label className="flex cursor-pointer items-center justify-between gap-3">
                <div>
                  <span className="block text-xs font-medium text-white">Silence Remover</span>
                  <span className="block text-[11px] text-[#6B7280]">
                    Cuts dead pauses &gt;0.65s cleanly
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={clip.settings.removeSilences}
                  onChange={(e) => updateSettings({ removeSilences: e.target.checked })}
                  className="h-4 w-4 rounded accent-[#2563EB]"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3">
                <div>
                  <span className="block text-xs font-medium text-white">Smart Zoom</span>
                  <span className="block text-[11px] text-[#6B7280]">
                    Punches in on key emphasis cues
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={clip.settings.smartZoom}
                  onChange={(e) => updateSettings({ smartZoom: e.target.checked })}
                  className="h-4 w-4 rounded accent-[#2563EB]"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3">
                <div>
                  <span className="block text-xs font-medium text-white">Smart Hook Banner</span>
                  <span className="block text-[11px] text-[#6B7280]">
                    Burns opening hook for first 3.2s
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={clip.settings.burnHook}
                  onChange={(e) => updateSettings({ burnHook: e.target.checked })}
                  className="h-4 w-4 rounded accent-[#2563EB]"
                />
              </label>
            </div>
          </div>
        )}

        {activeTab === 'insights' && (
          <div className="space-y-5">
            <div>
              <p className="text-xs font-medium text-[#9CA3AF]">AI Clip Score Breakdown</p>
              <div className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2.5 border-y border-white/8 py-3">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs text-[#9CA3AF]">Viral Potential</span>
                  <span className="font-mono text-sm font-semibold text-white tabular-nums">
                    {clip.viralScore}/99
                  </span>
                </div>
                <div className="flex items-baseline justify-between">
                  <span className="text-xs text-[#9CA3AF]">Hook</span>
                  <span className="font-mono text-sm font-semibold text-white tabular-nums">
                    {clip.hookScore}/99
                  </span>
                </div>
                <div className="flex items-baseline justify-between">
                  <span className="text-xs text-[#9CA3AF]">Pacing</span>
                  <span className="font-mono text-sm font-semibold text-white tabular-nums">
                    {clip.pacingScore}/99
                  </span>
                </div>
                <div className="flex items-baseline justify-between">
                  <span className="text-xs text-[#9CA3AF]">Clarity</span>
                  <span className="font-mono text-sm font-semibold text-white tabular-nums">
                    {clip.clarityScore}/99
                  </span>
                </div>
              </div>
              <p className="mt-3 text-[13px] leading-relaxed text-[#D1D5DB]">{clip.reasoning}</p>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="hook-input" className="text-xs font-medium text-[#9CA3AF]">
                  Smart Hook Text
                </label>
                {hookDraft !== clip.hookText && (
                  <button
                    type="button"
                    onClick={() => onUpdateClip({ hookText: hookDraft })}
                    className="text-xs font-medium text-[#60A5FA] hover:underline"
                  >
                    Apply Hook
                  </button>
                )}
              </div>
              <input
                id="hook-input"
                type="text"
                value={hookDraft}
                onChange={(e) => setHookDraft(e.target.value)}
                onBlur={() => {
                  if (hookDraft.trim() && hookDraft !== clip.hookText) {
                    void onUpdateClip({ hookText: hookDraft });
                  }
                }}
                className="mt-1.5 w-full rounded-md border border-white/12 bg-[#0B0D11] px-3 py-2 text-xs font-medium text-white focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            <div>
              <p className="text-xs font-medium text-[#9CA3AF]">AI B-Roll Suggestions</p>
              <div className="mt-2 divide-y divide-white/8 border-t border-white/8">
                {clip.bRollSuggestions.length === 0 ? (
                  <p className="py-3 text-xs text-[#6B7280]">No B-roll cues flagged for this clip.</p>
                ) : (
                  clip.bRollSuggestions.map((b) => (
                    <div key={b.id} className="py-2.5">
                      <div className="flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() => onSeekTo(b.timestampSec)}
                          className="font-mono text-[11px] font-medium text-[#60A5FA] hover:underline tabular-nums"
                        >
                          @{formatTimecode(b.timestampSec)} · {b.durationSec}s
                        </button>
                        <span className="text-[11px] text-[#6B7280]">{b.purpose}</span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#D1D5DB]">{b.visualPrompt}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Export Footer */}
      <div className="space-y-2 border-t border-white/8 bg-[#0E1117] p-4">
        <button
          type="button"
          disabled={isExporting}
          onClick={onExportClip}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Download className="h-4 w-4" />
          <span>{isExporting ? 'Rendering Clip via FFmpeg...' : 'Render & Download MP4'}</span>
        </button>

        <a
          href={`/api/projects/${projectId}/clips/${clip.id}/srt?lang=${encodeURIComponent(activeLang)}`}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#151923] px-4 py-2 text-xs font-medium text-[#D1D5DB] transition-colors hover:bg-[#1D2330]"
        >
          <span>Download Subtitles (.SRT)</span>
        </a>
      </div>
    </aside>
  );
};
