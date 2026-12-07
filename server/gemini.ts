import fs from 'node:fs';
import { GoogleGenAI, Type } from '@google/genai';
import type {
  BRollSuggestion,
  SilenceInterval,
  TranscriptSegment,
  TranslatedTrack,
  ViralClip,
  ZoomMoment,
} from '../src/types.ts';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

function assertApiKey(): void {
  if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY.trim() === '' || process.env.GEMINI_API_KEY === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.'
    );
  }
}

export interface VideoAnalysisResult {
  title: string;
  sourceLanguage: string;
  summary: string;
  transcript: TranscriptSegment[];
  clips: ViralClip[];
}

interface RawGeminiClip {
  title?: string;
  startSec?: number;
  endSec?: number;
  viralScore?: number;
  hookScore?: number;
  pacingScore?: number;
  clarityScore?: number;
  reasoning?: string;
  hookText?: string;
  subjectFocusX?: number;
  bRollSuggestions?: Array<{
    timestampSec?: number;
    durationSec?: number;
    visualPrompt?: string;
    purpose?: string;
  }>;
  zoomMoments?: Array<{
    timestampSec?: number;
    zoomFactor?: number;
    reason?: string;
  }>;
}

interface RawGeminiAnalysis {
  title?: string;
  sourceLanguage?: string;
  summary?: string;
  transcript?: Array<{
    startSec?: number;
    endSec?: number;
    text?: string;
    speaker?: string;
  }>;
  clips?: RawGeminiClip[];
}

export async function analyzeVideoWithGemini(params: {
  audioPath?: string;
  framePaths: Array<{ path: string; timestampSec: number }>;
  durationSec: number;
  originalFilename: string;
  hasAudio: boolean;
  silences: SilenceInterval[];
}): Promise<VideoAnalysisResult> {
  assertApiKey();

  const { audioPath, framePaths, durationSec, originalFilename, hasAudio, silences } = params;
  const parts: Array<Record<string, unknown>> = [];
  let uploadedAudioFileName: string | null = null;

  try {
    if (hasAudio && audioPath && fs.existsSync(audioPath)) {
      const stat = fs.statSync(audioPath);
      if (stat.size <= 16 * 1024 * 1024) {
        const audioBase64 = fs.readFileSync(audioPath).toString('base64');
        parts.push({
          inlineData: {
            mimeType: 'audio/mp3',
            data: audioBase64,
          },
        });
      } else {
        const uploaded = await ai.files.upload({
          file: audioPath,
          config: { mimeType: 'audio/mp3' },
        });
        uploadedAudioFileName = uploaded.name ?? null;
        if (uploaded.uri) {
          parts.push({
            fileData: {
              fileUri: uploaded.uri,
              mimeType: 'audio/mp3',
            },
          });
        }
      }
    }

    for (const frame of framePaths.slice(0, 6)) {
      if (fs.existsSync(frame.path)) {
        const imgBase64 = fs.readFileSync(frame.path).toString('base64');
        parts.push({
          text: `Video frame at ${frame.timestampSec.toFixed(1)}s:`,
        });
        parts.push({
          inlineData: {
            mimeType: 'image/jpeg',
            data: imgBase64,
          },
        });
      }
    }

    const silenceSummary =
      silences.length > 0
        ? silences
            .slice(0, 15)
            .map((s) => `${s.startSec.toFixed(1)}s-${s.endSec.toFixed(1)}s`)
            .join(', ')
        : 'None detected';

    const targetClipCount = durationSec < 25 ? 2 : durationSec < 60 ? 3 : 5;
    const minClipLen = Math.min(8, Math.max(3, Math.floor(durationSec * 0.25)));
    const maxClipLen = Math.min(60, Math.max(12, Math.floor(durationSec * 0.75)));

    const promptText = `Analyze this video (${originalFilename}, total duration: ${durationSec.toFixed(2)} seconds, hasAudio: ${hasAudio}).
Detected audio silence intervals: ${silenceSummary}.

Tasks:
1. Create a concise, accurate project title and a 2-sentence summary.
2. ${
      hasAudio
        ? 'Transcribe the spoken audio accurately into short, punchy caption-ready segments (2 to 4.5 seconds each, ~5-12 words per segment) covering the full timeline from 0 to ' +
          durationSec.toFixed(1) +
          's. Include speaker labels if distinguishable.'
        : 'Since this video has no audio track, generate descriptive visual caption segments based on the keyframes across the timeline from 0 to ' +
          durationSec.toFixed(1) +
          's.'
    }
3. Identify ${targetClipCount} distinct, high-retention short-form viral clip candidates suitable for YouTube Shorts, Instagram Reels, and TikTok.
   - Each clip MUST satisfy 0 <= startSec < endSec <= ${durationSec.toFixed(2)}.
   - Ideal clip length is ${minClipLen}s to ${maxClipLen}s (never exceed the video duration).
   - Rank them by engagement potential with realistic viralScore (60-99), hookScore (55-99), pacingScore (55-99), and clarityScore (55-99).
   - Generate a punchy, scroll-stopping opening Smart Hook (max 8 words) in hookText.
   - Estimate subjectFocusX between 0.15 and 0.85 based on where the primary subject/speaker sits horizontally in the keyframes (0.50 = center).
   - Suggest 1-2 AI B-Roll visual ideas per clip with exact timestamps inside [startSec, endSec].
   - Suggest 1-2 Smart Zoom emphasis timestamps inside [startSec, endSec] (zoomFactor between 1.08 and 1.18).`;

    parts.push({ text: promptText });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: { parts },
      config: {
        systemInstruction:
          'You are an expert short-form video producer and retention editor. Return strictly valid JSON matching the requested schema. Every timestamp must fall within [0, durationSec].',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            sourceLanguage: { type: Type.STRING },
            summary: { type: Type.STRING },
            transcript: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  startSec: { type: Type.NUMBER },
                  endSec: { type: Type.NUMBER },
                  text: { type: Type.STRING },
                  speaker: { type: Type.STRING },
                },
                required: ['startSec', 'endSec', 'text'],
              },
            },
            clips: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  startSec: { type: Type.NUMBER },
                  endSec: { type: Type.NUMBER },
                  viralScore: { type: Type.INTEGER },
                  hookScore: { type: Type.INTEGER },
                  pacingScore: { type: Type.INTEGER },
                  clarityScore: { type: Type.INTEGER },
                  reasoning: { type: Type.STRING },
                  hookText: { type: Type.STRING },
                  subjectFocusX: { type: Type.NUMBER },
                  bRollSuggestions: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        timestampSec: { type: Type.NUMBER },
                        durationSec: { type: Type.NUMBER },
                        visualPrompt: { type: Type.STRING },
                        purpose: { type: Type.STRING },
                      },
                      required: ['timestampSec', 'visualPrompt', 'purpose'],
                    },
                  },
                  zoomMoments: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        timestampSec: { type: Type.NUMBER },
                        zoomFactor: { type: Type.NUMBER },
                        reason: { type: Type.STRING },
                      },
                      required: ['timestampSec', 'zoomFactor', 'reason'],
                    },
                  },
                },
                required: [
                  'title',
                  'startSec',
                  'endSec',
                  'viralScore',
                  'hookScore',
                  'pacingScore',
                  'clarityScore',
                  'reasoning',
                  'hookText',
                ],
              },
            },
          },
          required: ['title', 'sourceLanguage', 'summary', 'transcript', 'clips'],
        },
      },
    });

    const rawText = (response.text ?? '{}').trim();
    const parsed = JSON.parse(rawText) as RawGeminiAnalysis;

    const transcript: TranscriptSegment[] = (parsed.transcript ?? [])
      .map((seg, index) => {
        const start = Math.max(0, Math.min(durationSec - 0.5, Number(seg.startSec ?? 0)));
        const end = Math.max(start + 0.4, Math.min(durationSec, Number(seg.endSec ?? start + 2)));
        return {
          id: `seg_${index + 1}`,
          startSec: Number(start.toFixed(2)),
          endSec: Number(end.toFixed(2)),
          text: String(seg.text ?? '').trim(),
          speaker: seg.speaker ? String(seg.speaker).trim() : undefined,
        };
      })
      .filter((seg) => seg.text.length > 0)
      .sort((a, b) => a.startSec - b.startSec);

    const rawClips = Array.isArray(parsed.clips) ? parsed.clips : [];
    const normalizedClips: ViralClip[] = rawClips
      .map((clip, idx) => {
        let start = Math.max(0, Math.min(durationSec - 2, Number(clip.startSec ?? 0)));
        let end = Math.max(start + 2, Math.min(durationSec, Number(clip.endSec ?? Math.min(durationSec, start + 15))));
        if (end - start < 2 && durationSec >= 2) {
          start = Math.max(0, end - Math.min(10, durationSec));
        }
        const focusX = Math.max(0.15, Math.min(0.85, Number(clip.subjectFocusX ?? 0.5)));

        const bRollSuggestions: BRollSuggestion[] = (clip.bRollSuggestions ?? []).map((b, bIdx) => ({
          id: `broll_${idx + 1}_${bIdx + 1}`,
          timestampSec: Number(
            Math.max(start, Math.min(end - 0.5, Number(b.timestampSec ?? start + 2))).toFixed(2)
          ),
          durationSec: Math.max(1.5, Math.min(5, Number(b.durationSec ?? 2.5))),
          visualPrompt: String(b.visualPrompt ?? 'Supporting contextual B-roll').trim(),
          purpose: String(b.purpose ?? 'Reinforce spoken point').trim(),
        }));

        const zoomMoments: ZoomMoment[] = (clip.zoomMoments ?? []).map((z, zIdx) => ({
          id: `zoom_${idx + 1}_${zIdx + 1}`,
          timestampSec: Number(
            Math.max(start, Math.min(end - 0.5, Number(z.timestampSec ?? start + 3))).toFixed(2)
          ),
          zoomFactor: Number(Math.max(1.06, Math.min(1.22, Number(z.zoomFactor ?? 1.12))).toFixed(2)),
          reason: String(z.reason ?? 'Key emphasis moment').trim(),
        }));

        return {
          id: `clip_${Date.now()}_${idx + 1}`,
          rank: idx + 1,
          title: String(clip.title ?? `Highlight Clip ${idx + 1}`).trim(),
          startSec: Number(start.toFixed(2)),
          endSec: Number(end.toFixed(2)),
          viralScore: Math.max(1, Math.min(99, Math.round(Number(clip.viralScore ?? 85)))),
          hookScore: Math.max(1, Math.min(99, Math.round(Number(clip.hookScore ?? 84)))),
          pacingScore: Math.max(1, Math.min(99, Math.round(Number(clip.pacingScore ?? 82)))),
          clarityScore: Math.max(1, Math.min(99, Math.round(Number(clip.clarityScore ?? 86)))),
          reasoning: String(clip.reasoning ?? 'Strong opening hook and concise takeaway.').trim(),
          hookText: String(clip.hookText ?? 'Watch this before your next edit').trim(),
          subjectFocusX: Number(focusX.toFixed(2)),
          bRollSuggestions,
          zoomMoments,
          settings: {
            aspectRatio: '9:16' as const,
            framingMode: 'smart_track' as const,
            captionStyle: 'bold_impact' as const,
            removeSilences: false,
            smartZoom: true,
            burnHook: true,
            language: String(parsed.sourceLanguage || 'English'),
          },
          translations: {},
        };
      })
      .sort((a, b) => b.viralScore - a.viralScore)
      .map((clip, i) => ({ ...clip, rank: i + 1 }));

    if (normalizedClips.length === 0) {
      normalizedClips.push({
        id: `clip_${Date.now()}_1`,
        rank: 1,
        title: 'Primary Highlight',
        startSec: 0,
        endSec: Number(Math.min(durationSec, 30).toFixed(2)),
        viralScore: 84,
        hookScore: 82,
        pacingScore: 85,
        clarityScore: 86,
        reasoning: 'Opening segment selected from full video timeline.',
        hookText: 'The key takeaway in 30 seconds',
        subjectFocusX: 0.5,
        bRollSuggestions: [],
        zoomMoments: [],
        settings: {
          aspectRatio: '9:16',
          framingMode: 'smart_track',
          captionStyle: 'bold_impact',
          removeSilences: false,
          smartZoom: true,
          burnHook: true,
          language: String(parsed.sourceLanguage || 'English'),
        },
        translations: {},
      });
    }

    return {
      title: String(parsed.title || originalFilename.replace(/\.[^.]+$/, '')).trim(),
      sourceLanguage: String(parsed.sourceLanguage || 'English').trim(),
      summary: String(parsed.summary || 'AI-analyzed video project ready for short-form clipping.').trim(),
      transcript,
      clips: normalizedClips,
    };
  } finally {
    if (uploadedAudioFileName) {
      try {
        await ai.files.delete({ name: uploadedAudioFileName });
      } catch {
        // Ignore cleanup failure
      }
    }
  }
}

export async function translateClipWithGemini(params: {
  hookText: string;
  segments: TranscriptSegment[];
  targetLanguage: string;
}): Promise<TranslatedTrack> {
  assertApiKey();
  const { hookText, segments, targetLanguage } = params;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Translate the following short-form video hook and caption segments into ${targetLanguage}.
Preserve exact segment IDs and keep translations natural, concise, and punchy for on-screen subtitles.

Hook: ${hookText}
Segments:
${JSON.stringify(
  segments.map((s) => ({ id: s.id, text: s.text })),
  null,
  2
)}`,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          hookText: { type: Type.STRING },
          segments: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                text: { type: Type.STRING },
              },
              required: ['id', 'text'],
            },
          },
        },
        required: ['hookText', 'segments'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    hookText?: string;
    segments?: Array<{ id: string; text: string }>;
  };

  const translatedMap = new Map<string, string>();
  for (const item of parsed.segments ?? []) {
    translatedMap.set(item.id, item.text);
  }

  return {
    language: targetLanguage,
    hookText: String(parsed.hookText || hookText).trim(),
    segments: segments.map((seg) => ({
      ...seg,
      text: translatedMap.get(seg.id) ?? seg.text,
    })),
  };
}

export async function generateSamplePodcastAudio(outWavPath: string): Promise<void> {
  assertApiKey();

  const response = await ttsAi.models.generateContent({
    model: 'gemini-3.8-flash-tts',
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: "Alex: Stop scrolling for three seconds—most creators lose seventy percent of their viewers before the first cut! If your opening frame looks like a static webcam, nobody stays for the insight.",
            speechMetadata: {
              speaker: 'Alex',
              style: 'Energetic, authoritative creator strategist',
            },
          },
          {
            text: "Sam: Wait, really? Seventy percent in three seconds? <breath> So what actually fixes retention on YouTube Shorts and Reels?",
            speechMetadata: {
              speaker: 'Sam',
              style: 'Curious, sharp podcast co-host',
            },
          },
          {
            text: "Alex: Three things. First, tighten every dead pause so the pacing feels effortless. Second, reframe the speaker dead-center in nine-by-sixteen with high-contrast captions. Third, drop a punchy visual hook right at zero seconds so viewers immediately know the payoff.",
            speechMetadata: {
              speaker: 'Alex',
              style: 'Clear, rhythmic, confident',
            },
          },
          {
            text: "Sam: |yeah| That makes total sense. And when you batch ten clips from one forty-minute podcast using AI highlight detection, you turn a single recording into two weeks of daily vertical content.",
            speechMetadata: {
              speaker: 'Sam',
              style: 'Enthusiastic, insightful co-host',
            },
          },
        ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        multiSpeakerVoiceConfig: {
          speakerVoiceConfigs: [
            {
              speaker: 'Alex',
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: 'Puck' },
              },
            },
            {
              speaker: 'Sam',
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: 'Kore' },
              },
            },
          ],
        },
      },
    },
  });

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) {
    throw new Error('Failed to synthesize sample podcast audio from Gemini TTS.');
  }
  const wavBuffer = Buffer.from(base64Audio, 'base64');
  fs.writeFileSync(outWavPath, wavBuffer);
}
