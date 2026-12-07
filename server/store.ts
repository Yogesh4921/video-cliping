import fs from 'node:fs';
import path from 'node:path';
import type { ExportRecord, VideoProject } from '../src/types.ts';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const THUMBS_DIR = path.join(DATA_DIR, 'thumbs');
export const EXPORTS_DIR = path.join(DATA_DIR, 'exports');
export const TMP_DIR = path.join(DATA_DIR, 'tmp');
const DB_PATH = path.join(DATA_DIR, 'db.json');

interface DatabaseSchema {
  projects: VideoProject[];
  exports: ExportRecord[];
}

export function ensureDataDirs(): void {
  for (const dir of [DATA_DIR, UPLOADS_DIR, THUMBS_DIR, EXPORTS_DIR, TMP_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
  if (!fs.existsSync(DB_PATH)) {
    const initial: DatabaseSchema = { projects: [], exports: [] };
    fs.writeFileSync(DB_PATH, JSON.stringify(initial, null, 2), 'utf-8');
  }
}

export function resolveSafePath(baseDir: string, ...segments: string[]): string {
  const safeBase = path.resolve(baseDir);
  const target = path.resolve(safeBase, ...segments);
  if (!target.startsWith(safeBase + path.sep) && target !== safeBase) {
    throw new Error('Invalid file path outside permitted directory.');
  }
  return target;
}

function readDb(): DatabaseSchema {
  ensureDataDirs();
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    return {
      projects: Array.isArray(parsed.projects) ? parsed.projects : [],
      exports: Array.isArray(parsed.exports) ? parsed.exports : [],
    };
  } catch {
    return { projects: [], exports: [] };
  }
}

function writeDb(db: DatabaseSchema): void {
  ensureDataDirs();
  const tmpFile = `${DB_PATH}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf-8');
  fs.renameSync(tmpFile, DB_PATH);
}

export function listProjects(): VideoProject[] {
  const db = readDb();
  return [...db.projects].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function getProject(projectId: string): VideoProject | undefined {
  const db = readDb();
  return db.projects.find((p) => p.id === projectId);
}

export function saveProject(project: VideoProject): VideoProject {
  const db = readDb();
  const idx = db.projects.findIndex((p) => p.id === project.id);
  if (idx >= 0) {
    db.projects[idx] = project;
  } else {
    db.projects.unshift(project);
  }
  writeDb(db);
  return project;
}

export function deleteProject(projectId: string): boolean {
  const db = readDb();
  const project = db.projects.find((p) => p.id === projectId);
  if (!project) return false;

  db.projects = db.projects.filter((p) => p.id !== projectId);
  const removedExports = db.exports.filter((e) => e.projectId === projectId);
  db.exports = db.exports.filter((e) => e.projectId !== projectId);
  writeDb(db);

  // Clean up files safely
  try {
    const videoFile = resolveSafePath(UPLOADS_DIR, project.storedFilename);
    if (fs.existsSync(videoFile)) fs.unlinkSync(videoFile);
  } catch {
    // Ignore cleanup errors
  }

  try {
    const thumbDir = resolveSafePath(THUMBS_DIR, project.id);
    if (fs.existsSync(thumbDir)) fs.rmSync(thumbDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors
  }

  for (const exp of removedExports) {
    try {
      const expFile = resolveSafePath(EXPORTS_DIR, exp.filename);
      if (fs.existsSync(expFile)) fs.unlinkSync(expFile);
    } catch {
      // Ignore cleanup errors
    }
  }

  return true;
}

export function listExports(): ExportRecord[] {
  const db = readDb();
  return [...db.exports].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function getExport(exportId: string): ExportRecord | undefined {
  const db = readDb();
  return db.exports.find((e) => e.id === exportId);
}

export function addExportRecord(record: ExportRecord): ExportRecord {
  const db = readDb();
  db.exports.unshift(record);
  writeDb(db);
  return record;
}
