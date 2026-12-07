import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  AspectRatio,
  CaptionStyle,
  ClipExportSettings,
  FramingMode,
  SilenceInterval,
  TranscriptSegment,
  ZoomMoment,
} from '../src/types.ts';

const execFileAsync = promisify(execFile);

export interface VideoProbeInfo {
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
}

export async function checkFfmpegAvailable(): Promise<boolean> {
  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

export async function probeVideo(filePath: string): Promise<VideoProbeInfo> {
  const { stdout } = await execFileAsync(
    'ffprobe',
    ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    { timeout: 15000 }
  );

  const info = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
    }>;
  };

  const videoStream = info.streams?.find((s) => s.codec_type === 'video');
  const audioStream = info.streams?.find((s) => s.codec_type === 'audio');

  if (!videoStream) {
    throw new Error('No valid video stream found in the uploaded file.');
  }

  let fps = 30;
  if (videoStream.r_frame_rate && videoStream.r_frame_rate.includes('/')) {
    const [num, den] = videoStream.r_frame_rate.split('/').map(Number);
    if (num > 0 && den > 0) {
      fps = Math.round((num / den) * 100) / 100;
    }
  }

  const durationSec = Math.max(1, Number(info.format?.duration ?? 0));

  return {
    durationSec: Number(durationSec.toFixed(2)),
    width: videoStream.width ?? 1280,
    height: videoStream.height ?? 720,
    fps: fps || 30,
    hasAudio: Boolean(audioStream),
  };
}

export async function extractAudioAndFrames(params: {
  videoPath: string;
  workDir: string;
  thumbsDir: string;
  durationSec: number;
  hasAudio: boolean;
}): Promise<{
  audioPath?: string;
  framePaths: Array<{ path: string; timestampSec: number }>;
  projectThumbFilename: string;
}> {
  const { videoPath, workDir, thumbsDir, durationSec, hasAudio } = params;
  fs.mkdirSync(workDir, { recursive: true });
  fs.mkdirSync(thumbsDir, { recursive: true });

  let audioPath: string | undefined;
  if (hasAudio) {
    audioPath = path.join(workDir, 'audio.mp3');
    await execFileAsync(
      'ffmpeg',
      ['-y', '-i', videoPath, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', audioPath],
      { timeout: 120000 }
    );
  }

  const frameCount = 6;
  const framePaths: Array<{ path: string; timestampSec: number }> = [];

  for (let i = 0; i < frameCount; i++) {
    const ratio = (i + 0.5) / frameCount;
    const ts = Math.max(0.2, Math.min(durationSec - 0.2, durationSec * ratio));
    const frameOut = path.join(workDir, `frame_${i}.jpg`);
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-ss',
        ts.toFixed(2),
        '-i',
        videoPath,
        '-frames:v',
        '1',
        '-vf',
        'scale=640:-2',
        '-q:v',
        '4',
        frameOut,
      ],
      { timeout: 20000 }
    );
    if (fs.existsSync(frameOut)) {
      framePaths.push({ path: frameOut, timestampSec: Number(ts.toFixed(2)) });
    }
  }

  const projectThumbFilename = 'project_thumb.jpg';
  const projectThumbPath = path.join(thumbsDir, projectThumbFilename);
  const thumbTs = Math.min(durationSec * 0.2, Math.max(0.5, durationSec - 0.5));
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-ss',
      thumbTs.toFixed(2),
      '-i',
      videoPath,
      '-frames:v',
      '1',
      '-vf',
      'scale=720:-2',
      '-q:v',
      '3',
      projectThumbPath,
    ],
    { timeout: 20000 }
  );

  return { audioPath, framePaths, projectThumbFilename };
}

export async function generateClipThumbnail(
  videoPath: string,
  timeSec: number,
  outPath: string
): Promise<void> {
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-ss',
      Math.max(0, timeSec).toFixed(2),
      '-i',
      videoPath,
      '-frames:v',
      '1',
      '-vf',
      'scale=480:-2',
      '-q:v',
      '4',
      outPath,
    ],
    { timeout: 15000 }
  );
}

export async function detectSilences(
  videoPath: string,
  hasAudio: boolean
): Promise<SilenceInterval[]> {
  if (!hasAudio) return [];

  try {
    const { stderr } = await execFileAsync(
      'ffmpeg',
      ['-i', videoPath, '-af', 'silencedetect=noise=-32dB:d=0.65', '-f', 'null', '-'],
      { timeout: 60000, maxBuffer: 1024 * 1024 * 10 }
    );

    const silences: SilenceInterval[] = [];
    let currentStart: number | null = null;

    for (const line of stderr.split('\n')) {
      const startMatch = line.match(/silence_start:\s*([\d.]+)/);
      if (startMatch) {
        currentStart = parseFloat(startMatch[1]);
        continue;
      }
      const endMatch = line.match(/silence_end:\s*([\d.]+)\s*\|\s*silence_duration:\s*([\d.]+)/);
      if (endMatch && currentStart !== null) {
        const endSec = parseFloat(endMatch[1]);
        const durationSec = parseFloat(endMatch[2]);
        silences.push({
          startSec: Number(currentStart.toFixed(2)),
          endSec: Number(endSec.toFixed(2)),
          durationSec: Number(durationSec.toFixed(2)),
        });
        currentStart = null;
      }
    }

    return silences;
  } catch {
    return [];
  }
}

export async function generateSamplePodcastVideo(wavPath: string, outMp4Path: string): Promise<void> {
  const { stdout } = await execFileAsync(
    'ffprobe',
    ['-v', 'quiet', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', wavPath],
    { timeout: 10000 }
  );
  const duration = Math.max(5, parseFloat(stdout.trim()) || 30);

  // Build a crisp 1280x720 dual-host studio podcast visualization with live audio spectrum
  const filterComplex = [
    `color=c=#0D1017:s=1280x720:r=30:d=${duration.toFixed(2)}[bg]`,
    `[0:a]showwaves=s=1120x120:mode=cline:rate=30:colors=#3B82F6|#F59E0B[waves]`,
    `[bg]drawbox=x=80:y=110:w=530:h=390:color=#141924@1:t=fill,drawbox=x=80:y=110:w=530:h=390:color=#273043@1:t=2,drawbox=x=670:y=110:w=530:h=390:color=#141924@1:t=fill,drawbox=x=670:y=110:w=530:h=390:color=#273043@1:t=2,drawbox=x=275:y=200:w=140:h=140:color=#2563EB@1:t=fill,drawbox=x=865:y=200:w=140:h=140:color=#D97706@1:t=fill,drawtext=font='DejaVu Sans':text='ALEX  ·  CREATOR STRATEGIST':x=185:y=380:fontsize=22:fontcolor=#F8FAFC,drawtext=font='DejaVu Sans':text='SAM  ·  PODCAST CO-HOST':x=795:y=380:fontsize=22:fontcolor=#F8FAFC,drawtext=font='DejaVu Sans':text='CREATOR RETENTION PODCAST  ·  EP. 42':x=80:y=58:fontsize=24:fontcolor=#94A3B8[stage]`,
    `[stage][waves]overlay=x=80:y=545[vout]`,
  ].join(';');

  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-i',
      wavPath,
      '-filter_complex',
      filterComplex,
      '-map',
      '[vout]',
      '-map',
      '0:a',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '22',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-shortest',
      outMp4Path,
    ],
    { timeout: 120000 }
  );
}

interface KeepRange {
  start: number;
  end: number;
  outStart: number;
  outEnd: number;
}

function computeKeepRanges(
  startSec: number,
  endSec: number,
  silences: SilenceInterval[],
  removeSilences: boolean
): KeepRange[] {
  if (!removeSilences || silences.length === 0) {
    return [{ start: startSec, end: endSec, outStart: 0, outEnd: endSec - startSec }];
  }

  const relevant = silences
    .map((s) => ({
      // Preserve 0.14s margin around speech so words never clip
      start: Math.max(startSec, s.startSec + 0.14),
      end: Math.min(endSec, s.endSec - 0.14),
    }))
    .filter((s) => s.end - s.start >= 0.45)
    .sort((a, b) => a.start - b.start);

  if (relevant.length === 0) {
    return [{ start: startSec, end: endSec, outStart: 0, outEnd: endSec - startSec }];
  }

  const rawRanges: Array<{ start: number; end: number }> = [];
  let cursor = startSec;
  for (const sil of relevant) {
    if (sil.start > cursor + 0.2) {
      rawRanges.push({ start: cursor, end: sil.start });
    }
    cursor = Math.max(cursor, sil.end);
  }
  if (endSec > cursor + 0.2) {
    rawRanges.push({ start: cursor, end: endSec });
  }

  if (rawRanges.length === 0) {
    return [{ start: startSec, end: endSec, outStart: 0, outEnd: endSec - startSec }];
  }

  let outCursor = 0;
  return rawRanges.map((r) => {
    const dur = r.end - r.start;
    const item: KeepRange = {
      start: r.start,
      end: r.end,
      outStart: outCursor,
      outEnd: outCursor + dur,
    };
    outCursor += dur;
    return item;
  });
}

function mapOrigTimeToOutTime(t: number, ranges: KeepRange[]): number | null {
  for (const r of ranges) {
    if (t >= r.start && t <= r.end) {
      return r.outStart + (t - r.start);
    }
  }
  return null;
}

function formatAssTime(sec: number): string {
  const safe = Math.max(0, sec);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const cs = Math.floor((safe - Math.floor(safe)) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function wrapSubtitleText(text: string, maxChars = 28): string {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if ((current + ' ' + word).trim().length > maxChars && current.length > 0) {
      lines.push(current.trim());
      current = word;
    } else {
      current = (current + ' ' + word).trim();
    }
  }
  if (current.trim()) lines.push(current.trim());
  return lines.join('\\N');
}

function escapeAssText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\{/g, '\\{').replace(/\}/g, '\\}');
}

function getTargetDimensions(aspectRatio: AspectRatio): { width: number; height: number } {
  if (aspectRatio === '9:16') return { width: 1080, height: 1920 };
  if (aspectRatio === '1:1') return { width: 1080, height: 1080 };
  return { width: 1920, height: 1080 };
}

function buildAssContent(params: {
  width: number;
  height: number;
  captionStyle: CaptionStyle;
  burnHook: boolean;
  hookText: string;
  segments: TranscriptSegment[];
  keepRanges: KeepRange[];
  totalOutDuration: number;
}): string {
  const { width, height, captionStyle, burnHook, hookText, segments, keepRanges, totalOutDuration } = params;
  const isPortrait = height > width;
  const fontSize = isPortrait ? 62 : height >= 1080 ? 52 : 44;
  const marginV = isPortrait ? 270 : 90;
  const hookFontSize = isPortrait ? 58 : 48;
  const hookMarginV = isPortrait ? 220 : 60;

  let primaryColour = '&H00FFFFFF';
  let outlineColour = '&H00000000';
  let backColour = '&H80000000';
  let borderStyle = 1;
  let outline = 4;
  let shadow = 2;

  if (captionStyle === 'minimal_clean') {
    borderStyle = 3;
    outline = 14;
    shadow = 0;
    backColour = '&H990B0D11';
  } else if (captionStyle === 'karaoke_gold') {
    primaryColour = '&H001CD8FF'; // Bright gold in ASS BGR
    outline = 4;
    shadow = 2;
  }

  const lines: string[] = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Caption,DejaVu Sans,${fontSize},${primaryColour},&H00FFFFFF,${outlineColour},${backColour},-1,0,0,0,100,100,0,0,${borderStyle},${outline},${shadow},2,60,60,${marginV},1`,
    `Style: Hook,DejaVu Sans,${hookFontSize},&H00FFFFFF,&H00FFFFFF,&H000B0D11,&HCC141924,-1,0,0,0,100,100,0,0,3,18,0,8,70,70,${hookMarginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  if (burnHook && hookText.trim()) {
    const hookEnd = Math.min(3.2, totalOutDuration);
    const wrappedHook = wrapSubtitleText(escapeAssText(hookText.toUpperCase()), isPortrait ? 22 : 34);
    lines.push(`Dialogue: 1,0:00:00.00,${formatAssTime(hookEnd)},Hook,,0,0,0,,${wrappedHook}`);
  }

  if (captionStyle !== 'off') {
    for (const seg of segments) {
      for (const r of keepRanges) {
        const overlapStart = Math.max(seg.startSec, r.start);
        const overlapEnd = Math.min(seg.endSec, r.end);
        if (overlapEnd - overlapStart < 0.15) continue;

        const outStart = r.outStart + (overlapStart - r.start);
        const outEnd = r.outStart + (overlapEnd - r.start);
        const wrapped = wrapSubtitleText(escapeAssText(seg.text), isPortrait ? 24 : 38);
        lines.push(
          `Dialogue: 0,${formatAssTime(outStart)},${formatAssTime(outEnd)},Caption,,0,0,0,,${wrapped}`
        );
      }
    }
  }

  return lines.join('\n');
}

function buildFramingFilter(params: {
  srcWidth: number;
  srcHeight: number;
  targetWidth: number;
  targetHeight: number;
  framingMode: FramingMode;
  subjectFocusX: number;
}): string {
  const { srcWidth, srcHeight, targetWidth, targetHeight, framingMode, subjectFocusX } = params;

  if (framingMode === 'blur_fit') {
    return (
      `split=2[bg][fg];` +
      `[bg]scale=${targetWidth}:${targetHeight}:force_original_aspect_ratio=increase,crop=${targetWidth}:${targetHeight},boxblur=24:4[bgblur];` +
      `[fg]scale=${targetWidth}:${targetHeight}:force_original_aspect_ratio=decrease[fgfit];` +
      `[bgblur][fgfit]overlay=(W-w)/2:(H-h)/2,setsar=1`
    );
  }

  const targetAspect = targetWidth / targetHeight;
  const srcAspect = srcWidth / srcHeight;

  let cropW = srcWidth;
  let cropH = srcHeight;

  if (srcAspect > targetAspect) {
    cropH = srcHeight;
    cropW = Math.min(srcWidth, Math.round(srcHeight * targetAspect));
  } else {
    cropW = srcWidth;
    cropH = Math.min(srcHeight, Math.round(srcWidth / targetAspect));
  }

  // Ensure even dimensions for libx264
  cropW = Math.max(2, cropW - (cropW % 2));
  cropH = Math.max(2, cropH - (cropH % 2));

  const focusX = framingMode === 'smart_track' ? subjectFocusX : 0.5;
  const idealX = Math.round(focusX * srcWidth - cropW / 2);
  const cropX = Math.max(0, Math.min(srcWidth - cropW, idealX));
  const cropY = Math.max(0, Math.round((srcHeight - cropH) / 2));

  return `crop=${cropW}:${cropH}:${cropX}:${cropY},scale=${targetWidth}:${targetHeight}:flags=lanczos,setsar=1`;
}

export async function renderExportClip(params: {
  videoPath: string;
  outPath: string;
  tmpDir: string;
  srcWidth: number;
  srcHeight: number;
  hasAudio: boolean;
  startSec: number;
  endSec: number;
  silences: SilenceInterval[];
  segments: TranscriptSegment[];
  hookText: string;
  zoomMoments: ZoomMoment[];
  subjectFocusX: number;
  settings: ClipExportSettings;
}): Promise<{ durationSec: number; fileSizeBytes: number }> {
  const {
    videoPath,
    outPath,
    tmpDir,
    srcWidth,
    srcHeight,
    hasAudio,
    startSec,
    endSec,
    silences,
    segments,
    hookText,
    zoomMoments,
    subjectFocusX,
    settings,
  } = params;

  fs.mkdirSync(tmpDir, { recursive: true });
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const keepRanges = computeKeepRanges(startSec, endSec, silences, settings.removeSilences);
  const totalOutDuration = keepRanges.reduce((sum, r) => sum + (r.outEnd - r.outStart), 0);
  const { width: targetWidth, height: targetHeight } = getTargetDimensions(settings.aspectRatio);

  const filterParts: string[] = [];

  // 1. Trim & concat keepRanges (handles both normal single-cut and silence-removed multi-cut)
  if (keepRanges.length === 1) {
    const r = keepRanges[0];
    filterParts.push(`[0:v]trim=start=${r.start.toFixed(3)}:end=${r.end.toFixed(3)},setpts=PTS-STARTPTS[vtrim]`);
    if (hasAudio) {
      filterParts.push(`[0:a]atrim=start=${r.start.toFixed(3)}:end=${r.end.toFixed(3)},asetpts=PTS-STARTPTS[aout]`);
    }
  } else {
    const vLabels: string[] = [];
    const aLabels: string[] = [];
    keepRanges.forEach((r, idx) => {
      filterParts.push(
        `[0:v]trim=start=${r.start.toFixed(3)}:end=${r.end.toFixed(3)},setpts=PTS-STARTPTS[v${idx}]`
      );
      vLabels.push(`[v${idx}]`);
      if (hasAudio) {
        filterParts.push(
          `[0:a]atrim=start=${r.start.toFixed(3)}:end=${r.end.toFixed(3)},asetpts=PTS-STARTPTS[a${idx}]`
        );
        aLabels.push(`[a${idx}]`);
      }
    });
    if (hasAudio) {
      const interleaved = keepRanges.map((_, idx) => `[v${idx}][a${idx}]`).join('');
      filterParts.push(`${interleaved}concat=n=${keepRanges.length}:v=1:a=1[vtrim][aout]`);
    } else {
      filterParts.push(`${vLabels.join('')}concat=n=${keepRanges.length}:v=1:a=0[vtrim]`);
    }
  }

  // 2. Reframing & Smart Track
  const framingFilter = buildFramingFilter({
    srcWidth,
    srcHeight,
    targetWidth,
    targetHeight,
    framingMode: settings.framingMode,
    subjectFocusX,
  });
  filterParts.push(`[vtrim]${framingFilter}[vframed]`);

  let currentVideoLabel = 'vframed';

  // 3. Smart Zoom on key moments
  if (settings.smartZoom && zoomMoments.length > 0) {
    const mappedZooms = zoomMoments
      .map((z) => {
        const mapped = mapOrigTimeToOutTime(z.timestampSec, keepRanges);
        return mapped !== null ? { t: mapped, factor: Math.min(1.18, Math.max(1.06, z.zoomFactor)) } : null;
      })
      .filter((z): z is { t: number; factor: number } => z !== null);

    if (mappedZooms.length > 0) {
      const zExprParts = mappedZooms.map(
        (z) => `between(t,${Math.max(0, z.t - 0.2).toFixed(2)},${(z.t + 1.8).toFixed(2)})`
      );
      const activeCondition = zExprParts.join('+');
      const zoomDelta = (mappedZooms[0].factor - 1).toFixed(2);
      filterParts.push(
        `[${currentVideoLabel}]scale=w='trunc(iw*(1+${zoomDelta}*min(1,${activeCondition}))/2)*2':h='trunc(ih*(1+${zoomDelta}*min(1,${activeCondition}))/2)*2':eval=frame,crop=${targetWidth}:${targetHeight}:(iw-ow)/2:(ih-oh)/2[vzoom]`
      );
      currentVideoLabel = 'vzoom';
    }
  }

  // 4. Burn-in ASS subtitles & Smart Hook
  const needsAss = settings.captionStyle !== 'off' || (settings.burnHook && hookText.trim().length > 0);
  const assPath = path.join(tmpDir, `subs_${Date.now()}.ass`);

  if (needsAss) {
    const assContent = buildAssContent({
      width: targetWidth,
      height: targetHeight,
      captionStyle: settings.captionStyle,
      burnHook: settings.burnHook,
      hookText,
      segments,
      keepRanges,
      totalOutDuration,
    });
    fs.writeFileSync(assPath, assContent, 'utf-8');
    // Escape colons and backslashes for FFmpeg filter path
    const escapedAssPath = assPath.replace(/\\/g, '/').replace(/:/g, '\\:');
    filterParts.push(`[${currentVideoLabel}]ass='${escapedAssPath}'[vsub]`);
    currentVideoLabel = 'vsub';
  }

  const ffmpegArgs = [
    '-y',
    '-i',
    videoPath,
    '-filter_complex',
    filterParts.join(';'),
    '-map',
    `[${currentVideoLabel}]`,
  ];

  if (hasAudio) {
    ffmpegArgs.push('-map', '[aout]', '-c:a', 'aac', '-b:a', '128k');
  }

  ffmpegArgs.push(
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '21',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    outPath
  );

  try {
    await execFileAsync('ffmpeg', ffmpegArgs, { timeout: 180000, maxBuffer: 1024 * 1024 * 10 });
  } finally {
    if (fs.existsSync(assPath)) {
      fs.unlinkSync(assPath);
    }
  }

  const stat = fs.statSync(outPath);
  return {
    durationSec: Number(totalOutDuration.toFixed(2)),
    fileSizeBytes: stat.size,
  };
}

function formatSrtTime(sec: number): string {
  const safe = Math.max(0, sec);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.floor((safe - Math.floor(safe)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function generateSrt(
  segments: TranscriptSegment[],
  startSec: number,
  endSec: number
): string {
  const clipSegments = segments
    .filter((s) => s.endSec > startSec && s.startSec < endSec)
    .map((s) => ({
      start: Math.max(0, s.startSec - startSec),
      end: Math.max(0.2, Math.min(endSec, s.endSec) - startSec),
      text: s.text,
    }));

  return clipSegments
    .map(
      (seg, index) =>
        `${index + 1}\n${formatSrtTime(seg.start)} --> ${formatSrtTime(seg.end)}\n${seg.text}\n`
    )
    .join('\n');
}
