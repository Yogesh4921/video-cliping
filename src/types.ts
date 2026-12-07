export type AspectRatio = '9:16' | '1:1' | '16:9';
export type FramingMode = 'smart_track' | 'center_crop' | 'blur_fit';
export type CaptionStyle = 'bold_impact' | 'minimal_clean' | 'karaoke_gold' | 'off';

export interface TranscriptSegment {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
  speaker?: string;
}

export interface BRollSuggestion {
  id: string;
  timestampSec: number;
  durationSec: number;
  visualPrompt: string;
  purpose: string;
}

export interface ZoomMoment {
  id: string;
  timestampSec: number;
  zoomFactor: number;
  reason: string;
}

export interface SilenceInterval {
  startSec: number;
  endSec: number;
  durationSec: number;
}

export interface TranslatedTrack {
  language: string;
  hookText: string;
  segments: TranscriptSegment[];
}

export interface ClipExportSettings {
  aspectRatio: AspectRatio;
  framingMode: FramingMode;
  captionStyle: CaptionStyle;
  removeSilences: boolean;
  smartZoom: boolean;
  burnHook: boolean;
  language: string;
}

export interface ViralClip {
  id: string;
  rank: number;
  title: string;
  startSec: number;
  endSec: number;
  viralScore: number;
  hookScore: number;
  pacingScore: number;
  clarityScore: number;
  reasoning: string;
  hookText: string;
  subjectFocusX: number; // 0.0 (left) to 1.0 (right), 0.5 center
  thumbnailFilename?: string;
  bRollSuggestions: BRollSuggestion[];
  zoomMoments: ZoomMoment[];
  settings: ClipExportSettings;
  translations: Record<string, TranslatedTrack>;
  exportedAt?: string;
}

export interface ExportRecord {
  id: string;
  projectId: string;
  projectTitle: string;
  clipId: string;
  clipTitle: string;
  filename: string;
  fileSizeBytes: number;
  durationSec: number;
  settings: ClipExportSettings;
  createdAt: string;
}

export interface VideoProject {
  id: string;
  title: string;
  originalFilename: string;
  storedFilename: string;
  thumbnailFilename?: string;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  fileSizeBytes: number;
  hasAudio: boolean;
  sourceLanguage: string;
  summary: string;
  transcript: TranscriptSegment[];
  silences: SilenceInterval[];
  clips: ViralClip[];
  createdAt: string;
}
