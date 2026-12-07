import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';

const require = createRequire(import.meta.url);
const archiver = require('archiver') as (
  format: 'zip' | 'tar',
  options?: { zlib?: { level?: number } }
) => {
  on(event: 'error', listener: (err: Error) => void): unknown;
  pipe(dest: NodeJS.WritableStream): unknown;
  file(source: string, data: { name: string }): unknown;
  finalize(): Promise<void>;
};
import {
  checkFfmpegAvailable,
  detectSilences,
  extractAudioAndFrames,
  generateClipThumbnail,
  generateSamplePodcastVideo,
  generateSrt,
  probeVideo,
  renderExportClip,
} from './server/ffmpeg.ts';
import {
  analyzeVideoWithGemini,
  generateSamplePodcastAudio,
  translateClipWithGemini,
} from './server/gemini.ts';
import {
  addExportRecord,
  deleteProject,
  ensureDataDirs,
  EXPORTS_DIR,
  getExport,
  getProject,
  listExports,
  listProjects,
  resolveSafePath,
  saveProject,
  THUMBS_DIR,
  TMP_DIR,
  UPLOADS_DIR,
} from './server/store.ts';
import type { ClipExportSettings, ExportRecord, TranscriptSegment, VideoProject } from './src/types.ts';

ensureDataDirs();

const ALLOWED_EXTENSIONS = new Set(['.mp4', '.mov', '.webm', '.mkv', '.m4v']);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      ensureDataDirs();
      cb(null, UPLOADS_DIR);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.mp4';
      cb(null, `vid_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${safeExt}`);
    },
  }),
  limits: {
    fileSize: 500 * 1024 * 1024, // 500MB max upload
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const isVideoMime = file.mimetype.startsWith('video/') || file.mimetype === 'application/octet-stream';
    if (ALLOWED_EXTENSIONS.has(ext) && isVideoMime) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file type. Please upload an MP4, MOV, WebM, or MKV video.'));
    }
  },
});

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return 'An unexpected error occurred.';
}

async function processVideoPipeline(params: {
  projectId: string;
  videoPath: string;
  storedFilename: string;
  originalFilename: string;
  fileSizeBytes: number;
}): Promise<VideoProject> {
  const { projectId, videoPath, storedFilename, originalFilename, fileSizeBytes } = params;
  const workDir = resolveSafePath(TMP_DIR, projectId);
  const projectThumbsDir = resolveSafePath(THUMBS_DIR, projectId);

  try {
    const probe = await probeVideo(videoPath);
    const { audioPath, framePaths, projectThumbFilename } = await extractAudioAndFrames({
      videoPath,
      workDir,
      thumbsDir: projectThumbsDir,
      durationSec: probe.durationSec,
      hasAudio: probe.hasAudio,
    });

    const silences = await detectSilences(videoPath, probe.hasAudio);

    const analysis = await analyzeVideoWithGemini({
      audioPath,
      framePaths,
      durationSec: probe.durationSec,
      originalFilename,
      hasAudio: probe.hasAudio,
      silences,
    });

    // Extract a real thumbnail for each detected viral clip
    for (let i = 0; i < analysis.clips.length; i++) {
      const clip = analysis.clips[i];
      const clipThumbFilename = `clip_${i + 1}.jpg`;
      const clipThumbPath = resolveSafePath(projectThumbsDir, clipThumbFilename);
      const midTime = Math.min(probe.durationSec - 0.2, clip.startSec + (clip.endSec - clip.startSec) * 0.25);
      try {
        await generateClipThumbnail(videoPath, midTime, clipThumbPath);
        clip.thumbnailFilename = clipThumbFilename;
      } catch {
        clip.thumbnailFilename = projectThumbFilename;
      }
    }

    const project: VideoProject = {
      id: projectId,
      title: analysis.title,
      originalFilename,
      storedFilename,
      thumbnailFilename: projectThumbFilename,
      durationSec: probe.durationSec,
      width: probe.width,
      height: probe.height,
      fps: probe.fps,
      fileSizeBytes,
      hasAudio: probe.hasAudio,
      sourceLanguage: analysis.sourceLanguage,
      summary: analysis.summary,
      transcript: analysis.transcript,
      silences,
      clips: analysis.clips,
      createdAt: new Date().toISOString(),
    };

    return saveProject(project);
  } finally {
    if (fs.existsSync(workDir)) {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  }
}

function getClipSegmentsForLanguage(
  project: VideoProject,
  clipId: string,
  language?: string
): { segments: TranscriptSegment[]; hookText: string } {
  const clip = project.clips.find((c) => c.id === clipId);
  if (!clip) {
    throw new Error('Clip not found.');
  }
  const targetLang = language ?? clip.settings.language;
  if (targetLang && targetLang !== project.sourceLanguage && clip.translations[targetLang]) {
    const tr = clip.translations[targetLang];
    return {
      segments: tr.segments,
      hookText: tr.hookText,
    };
  }
  return {
    segments: project.transcript.filter((s) => s.endSec > clip.startSec && s.startSec < clip.endSec),
    hookText: clip.hookText,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', async (_req, res) => {
    const ffmpeg = await checkFfmpegAvailable();
    res.json({ ok: true, ffmpeg });
  });

  app.get('/api/projects', (_req, res) => {
    res.json({ projects: listProjects() });
  });

  app.get('/api/projects/:id', (req, res) => {
    const project = getProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json({ project });
  });

  app.delete('/api/projects/:id', (req, res) => {
    const deleted = deleteProject(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/projects/upload', (req, res) => {
    upload.single('video')(req, res, async (uploadErr) => {
      if (uploadErr) {
        res.status(400).json({ error: getErrorMessage(uploadErr) });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'No video file was provided.' });
        return;
      }

      const projectId = `proj_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const videoPath = req.file.path;

      try {
        const project = await processVideoPipeline({
          projectId,
          videoPath,
          storedFilename: req.file.filename,
          originalFilename: req.file.originalname,
          fileSizeBytes: req.file.size,
        });
        res.status(201).json({ project });
      } catch (err) {
        if (fs.existsSync(videoPath)) {
          fs.unlinkSync(videoPath);
        }
        const message = getErrorMessage(err);
        const status = message.includes('GEMINI_API_KEY') ? 400 : 500;
        res.status(status).json({ error: message });
      }
    });
  });

  app.post('/api/projects/sample', async (_req, res) => {
    const projectId = `proj_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const storedFilename = `sample_${Date.now()}.mp4`;
    const videoPath = resolveSafePath(UPLOADS_DIR, storedFilename);
    const wavPath = resolveSafePath(TMP_DIR, `${projectId}_sample.wav`);

    try {
      await generateSamplePodcastAudio(wavPath);
      await generateSamplePodcastVideo(wavPath, videoPath);
      const stat = fs.statSync(videoPath);

      const project = await processVideoPipeline({
        projectId,
        videoPath,
        storedFilename,
        originalFilename: 'Creator_Retention_Podcast_Ep42.mp4',
        fileSizeBytes: stat.size,
      });
      res.status(201).json({ project });
    } catch (err) {
      if (fs.existsSync(videoPath)) fs.unlinkSync(videoPath);
      const message = getErrorMessage(err);
      const status = message.includes('GEMINI_API_KEY') ? 400 : 500;
      res.status(status).json({ error: message });
    } finally {
      if (fs.existsSync(wavPath)) fs.unlinkSync(wavPath);
    }
  });

  app.get('/api/media/video/:projectId', (req, res) => {
    const project = getProject(req.params.projectId);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    let videoPath: string;
    try {
      videoPath = resolveSafePath(UPLOADS_DIR, project.storedFilename);
    } catch {
      res.status(400).json({ error: 'Invalid video path.' });
      return;
    }

    if (!fs.existsSync(videoPath)) {
      res.status(404).json({ error: 'Video file missing on server.' });
      return;
    }

    const stat = fs.statSync(videoPath);
    const fileSize = stat.size;
    const ext = path.extname(videoPath).toLowerCase();
    const contentType =
      ext === '.webm' ? 'video/webm' : ext === '.mov' ? 'video/quicktime' : 'video/mp4';

    const range = req.headers.range;
    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      if (Number.isNaN(start) || start >= fileSize || end >= fileSize) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': contentType,
      });
      fs.createReadStream(videoPath, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Length': fileSize,
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes',
      });
      fs.createReadStream(videoPath).pipe(res);
    }
  });

  app.get('/api/media/thumb/:projectId/:filename', (req, res) => {
    try {
      const thumbPath = resolveSafePath(THUMBS_DIR, req.params.projectId, req.params.filename);
      if (!fs.existsSync(thumbPath)) {
        res.status(404).json({ error: 'Thumbnail not found.' });
        return;
      }
      res.sendFile(thumbPath);
    } catch {
      res.status(400).json({ error: 'Invalid thumbnail path.' });
    }
  });

  app.patch('/api/projects/:projectId/clips/:clipId', (req, res) => {
    const project = getProject(req.params.projectId);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const clipIdx = project.clips.findIndex((c) => c.id === req.params.clipId);
    if (clipIdx < 0) {
      res.status(404).json({ error: 'Clip not found.' });
      return;
    }

    const clip = project.clips[clipIdx];
    const body = req.body as {
      title?: string;
      hookText?: string;
      startSec?: number;
      endSec?: number;
      subjectFocusX?: number;
      settings?: Partial<ClipExportSettings>;
      transcriptUpdates?: Array<{ id: string; text: string }>;
    };

    if (typeof body.title === 'string' && body.title.trim()) {
      clip.title = body.title.trim();
    }
    if (typeof body.hookText === 'string') {
      clip.hookText = body.hookText.trim();
    }
    if (typeof body.startSec === 'number' && Number.isFinite(body.startSec)) {
      clip.startSec = Math.max(0, Math.min(project.durationSec - 1, Number(body.startSec.toFixed(2))));
    }
    if (typeof body.endSec === 'number' && Number.isFinite(body.endSec)) {
      clip.endSec = Math.max(
        clip.startSec + 1,
        Math.min(project.durationSec, Number(body.endSec.toFixed(2)))
      );
    }
    if (typeof body.subjectFocusX === 'number' && Number.isFinite(body.subjectFocusX)) {
      clip.subjectFocusX = Math.max(0.1, Math.min(0.9, Number(body.subjectFocusX.toFixed(2))));
    }
    if (body.settings) {
      clip.settings = { ...clip.settings, ...body.settings };
    }
    if (Array.isArray(body.transcriptUpdates)) {
      const updateMap = new Map(body.transcriptUpdates.map((u) => [u.id, u.text]));
      const activeLang = clip.settings.language;
      if (activeLang && activeLang !== project.sourceLanguage && clip.translations[activeLang]) {
        clip.translations[activeLang].segments = clip.translations[activeLang].segments.map((s) =>
          updateMap.has(s.id) ? { ...s, text: String(updateMap.get(s.id)) } : s
        );
      } else {
        project.transcript = project.transcript.map((s) =>
          updateMap.has(s.id) ? { ...s, text: String(updateMap.get(s.id)) } : s
        );
      }
    }

    project.clips[clipIdx] = clip;
    saveProject(project);
    res.json({ project });
  });

  app.post('/api/projects/:projectId/clips/:clipId/translate', async (req, res) => {
    const project = getProject(req.params.projectId);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const clipIdx = project.clips.findIndex((c) => c.id === req.params.clipId);
    if (clipIdx < 0) {
      res.status(404).json({ error: 'Clip not found.' });
      return;
    }

    const { targetLanguage } = req.body as { targetLanguage?: string };
    if (!targetLanguage || typeof targetLanguage !== 'string') {
      res.status(400).json({ error: 'targetLanguage is required.' });
      return;
    }

    const clip = project.clips[clipIdx];
    if (targetLanguage === project.sourceLanguage) {
      clip.settings.language = project.sourceLanguage;
      project.clips[clipIdx] = clip;
      saveProject(project);
      res.json({ project });
      return;
    }

    if (clip.translations[targetLanguage]) {
      clip.settings.language = targetLanguage;
      project.clips[clipIdx] = clip;
      saveProject(project);
      res.json({ project });
      return;
    }

    try {
      const clipSegments = project.transcript.filter(
        (s) => s.endSec > clip.startSec && s.startSec < clip.endSec
      );
      const translated = await translateClipWithGemini({
        hookText: clip.hookText,
        segments: clipSegments,
        targetLanguage,
      });

      clip.translations[targetLanguage] = translated;
      clip.settings.language = targetLanguage;
      project.clips[clipIdx] = clip;
      saveProject(project);
      res.json({ project });
    } catch (err) {
      res.status(500).json({ error: getErrorMessage(err) });
    }
  });

  app.post('/api/projects/:projectId/clips/:clipId/export', async (req, res) => {
    const project = getProject(req.params.projectId);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const clipIdx = project.clips.findIndex((c) => c.id === req.params.clipId);
    if (clipIdx < 0) {
      res.status(404).json({ error: 'Clip not found.' });
      return;
    }

    const clip = project.clips[clipIdx];
    const overrideSettings = (req.body as { settings?: Partial<ClipExportSettings> })?.settings;
    const finalSettings: ClipExportSettings = {
      ...clip.settings,
      ...(overrideSettings ?? {}),
    };

    try {
      const videoPath = resolveSafePath(UPLOADS_DIR, project.storedFilename);
      if (!fs.existsSync(videoPath)) {
        res.status(404).json({ error: 'Source video file not found.' });
        return;
      }

      const exportId = `exp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const safeTitle = clip.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 36) || 'clip';
      const outFilename = `${safeTitle}_${finalSettings.aspectRatio.replace(':', 'x')}_${exportId}.mp4`;
      const outPath = resolveSafePath(EXPORTS_DIR, outFilename);
      const tmpDir = resolveSafePath(TMP_DIR, exportId);

      const { segments, hookText } = getClipSegmentsForLanguage(
        project,
        clip.id,
        finalSettings.language
      );

      const result = await renderExportClip({
        videoPath,
        outPath,
        tmpDir,
        srcWidth: project.width,
        srcHeight: project.height,
        hasAudio: project.hasAudio,
        startSec: clip.startSec,
        endSec: clip.endSec,
        silences: project.silences,
        segments,
        hookText,
        zoomMoments: clip.zoomMoments,
        subjectFocusX: clip.subjectFocusX,
        settings: finalSettings,
      });

      if (fs.existsSync(tmpDir)) {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }

      const exportRecord: ExportRecord = {
        id: exportId,
        projectId: project.id,
        projectTitle: project.title,
        clipId: clip.id,
        clipTitle: clip.title,
        filename: outFilename,
        fileSizeBytes: result.fileSizeBytes,
        durationSec: result.durationSec,
        settings: finalSettings,
        createdAt: new Date().toISOString(),
      };

      addExportRecord(exportRecord);
      clip.settings = finalSettings;
      clip.exportedAt = exportRecord.createdAt;
      project.clips[clipIdx] = clip;
      saveProject(project);

      res.json({ exportRecord, project });
    } catch (err) {
      res.status(500).json({ error: getErrorMessage(err) });
    }
  });

  app.get('/api/projects/:projectId/clips/:clipId/srt', (req, res) => {
    const project = getProject(req.params.projectId);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const clip = project.clips.find((c) => c.id === req.params.clipId);
    if (!clip) {
      res.status(404).json({ error: 'Clip not found.' });
      return;
    }

    const lang = typeof req.query.lang === 'string' ? req.query.lang : clip.settings.language;
    const { segments } = getClipSegmentsForLanguage(project, clip.id, lang);
    const srtContent = generateSrt(segments, clip.startSec, clip.endSec);
    const safeTitle = clip.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40) || 'clip';

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeTitle}_${lang}.srt"`);
    res.send(srtContent);
  });

  app.post('/api/projects/:projectId/batch-export', async (req, res) => {
    const project = getProject(req.params.projectId);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const { clipIds } = req.body as { clipIds?: string[] };
    const selectedClips =
      Array.isArray(clipIds) && clipIds.length > 0
        ? project.clips.filter((c) => clipIds.includes(c.id))
        : project.clips;

    if (selectedClips.length === 0) {
      res.status(400).json({ error: 'No matching clips selected for batch export.' });
      return;
    }

    let videoPath: string;
    try {
      videoPath = resolveSafePath(UPLOADS_DIR, project.storedFilename);
    } catch {
      res.status(400).json({ error: 'Invalid source video path.' });
      return;
    }

    if (!fs.existsSync(videoPath)) {
      res.status(404).json({ error: 'Source video file not found.' });
      return;
    }

    const renderedFiles: Array<{ path: string; zipName: string }> = [];
    const batchId = `batch_${Date.now()}`;
    const batchTmpDir = resolveSafePath(TMP_DIR, batchId);

    try {
      for (const clip of selectedClips) {
        const exportId = `exp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
        const safeTitle = clip.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 32) || 'clip';
        const outFilename = `${safeTitle}_${clip.settings.aspectRatio.replace(':', 'x')}_${exportId}.mp4`;
        const outPath = resolveSafePath(EXPORTS_DIR, outFilename);
        const clipTmpDir = resolveSafePath(batchTmpDir, clip.id);

        const { segments, hookText } = getClipSegmentsForLanguage(
          project,
          clip.id,
          clip.settings.language
        );

        const result = await renderExportClip({
          videoPath,
          outPath,
          tmpDir: clipTmpDir,
          srcWidth: project.width,
          srcHeight: project.height,
          hasAudio: project.hasAudio,
          startSec: clip.startSec,
          endSec: clip.endSec,
          silences: project.silences,
          segments,
          hookText,
          zoomMoments: clip.zoomMoments,
          subjectFocusX: clip.subjectFocusX,
          settings: clip.settings,
        });

        const exportRecord: ExportRecord = {
          id: exportId,
          projectId: project.id,
          projectTitle: project.title,
          clipId: clip.id,
          clipTitle: clip.title,
          filename: outFilename,
          fileSizeBytes: result.fileSizeBytes,
          durationSec: result.durationSec,
          settings: clip.settings,
          createdAt: new Date().toISOString(),
        };
        addExportRecord(exportRecord);
        clip.exportedAt = exportRecord.createdAt;

        renderedFiles.push({
          path: outPath,
          zipName: `${String(clip.rank).padStart(2, '0')}_${safeTitle}_${clip.settings.aspectRatio.replace(':', 'x')}.mp4`,
        });
      }

      saveProject(project);

      const safeProj = project.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 32) || 'clips';
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${safeProj}_batch_clips.zip"`);

      const archive = archiver('zip', { zlib: { level: 5 } });
      archive.on('error', (err: Error) => {
        if (!res.headersSent) {
          res.status(500).json({ error: err.message });
        }
      });
      archive.pipe(res);
      for (const file of renderedFiles) {
        archive.file(file.path, { name: file.zipName });
      }
      await archive.finalize();
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({ error: getErrorMessage(err) });
      }
    } finally {
      if (fs.existsSync(batchTmpDir)) {
        fs.rmSync(batchTmpDir, { recursive: true, force: true });
      }
    }
  });

  app.get('/api/exports', (_req, res) => {
    res.json({ exports: listExports() });
  });

  app.get('/api/exports/:exportId/download', (req, res) => {
    const record = getExport(req.params.exportId);
    if (!record) {
      res.status(404).json({ error: 'Export record not found.' });
      return;
    }

    try {
      const filePath = resolveSafePath(EXPORTS_DIR, record.filename);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Rendered file is no longer available.' });
        return;
      }
      res.download(filePath, record.filename);
    } catch {
      res.status(400).json({ error: 'Invalid export file path.' });
    }
  });

  // Vite middleware in development, static files in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ClipGenius AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
