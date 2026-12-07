import { useCallback, useEffect, useMemo, useState } from 'react';
import { FolderArchive, Search } from 'lucide-react';
import { ClipInspector } from './components/ClipInspector';
import { ExportsView } from './components/ExportsView';
import { ProjectsView } from './components/ProjectsView';
import { StudioPlayer } from './components/StudioPlayer';
import { UploadWorkspace } from './components/UploadWorkspace';
import type { ClipExportSettings, ExportRecord, VideoProject } from './types';
import { formatDuration } from './utils/format';

type NavView = 'studio' | 'projects' | 'exports' | 'upload';

export default function App() {
  const [view, setView] = useState<NavView>('upload');
  const [projects, setProjects] = useState<VideoProject[]>([]);
  const [exportsList, setExportsList] = useState<ExportRecord[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeClipId, setActiveClipId] = useState<string | null>(null);
  const [selectedBatchIds, setSelectedBatchIds] = useState<string[]>([]);
  const [clipFilter, setClipFilter] = useState<'all' | 'top' | 'exported'>('all');
  const [clipSearch, setClipSearch] = useState('');
  const [seekRequestSec, setSeekRequestSec] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [isBatchExporting, setIsBatchExporting] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [notice, setNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [projRes, expRes] = await Promise.all([
        fetch('/api/projects'),
        fetch('/api/exports'),
      ]);
      const projData = (await projRes.json()) as { projects?: VideoProject[] };
      const expData = (await expRes.json()) as { exports?: ExportRecord[] };

      const fetchedProjects = projData.projects ?? [];
      setProjects(fetchedProjects);
      setExportsList(expData.exports ?? []);

      if (fetchedProjects.length > 0) {
        const firstProj = fetchedProjects[0];
        setActiveProjectId(firstProj.id);
        if (firstProj.clips.length > 0) {
          setActiveClipId(firstProj.clips[0].id);
          setSelectedBatchIds(firstProj.clips.map((c) => c.id));
        }
        setView('studio');
      } else {
        setView('upload');
      }
    } catch {
      setNotice({ type: 'error', text: 'Unable to load workspace projects.' });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? null,
    [projects, activeProjectId]
  );

  const activeClip = useMemo(
    () => activeProject?.clips.find((c) => c.id === activeClipId) ?? activeProject?.clips[0] ?? null,
    [activeProject, activeClipId]
  );

  const filteredClips = useMemo(() => {
    if (!activeProject) return [];
    const q = clipSearch.trim().toLowerCase();
    return activeProject.clips.filter((c) => {
      if (clipFilter === 'top' && c.viralScore < 85) return false;
      if (clipFilter === 'exported' && !c.exportedAt) return false;
      if (q && !c.title.toLowerCase().includes(q) && !c.hookText.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [activeProject, clipFilter, clipSearch]);

  const replaceProjectInState = (updated: VideoProject) => {
    setProjects((prev) => {
      const exists = prev.some((p) => p.id === updated.id);
      if (!exists) return [updated, ...prev];
      return prev.map((p) => (p.id === updated.id ? updated : p));
    });
  };

  const handleProjectCreated = (project: VideoProject) => {
    replaceProjectInState(project);
    setActiveProjectId(project.id);
    setActiveClipId(project.clips[0]?.id ?? null);
    setSelectedBatchIds(project.clips.map((c) => c.id));
    setNotice({
      type: 'success',
      text: `Detected ${project.clips.length} ranked viral clips in "${project.title}".`,
    });
    setView('studio');
  };

  const handleOpenProject = (project: VideoProject) => {
    setActiveProjectId(project.id);
    setActiveClipId(project.clips[0]?.id ?? null);
    setSelectedBatchIds(project.clips.map((c) => c.id));
    setView('studio');
  };

  const handleDeleteProject = async (projectId: string) => {
    try {
      const res = await fetch(`/api/projects/${projectId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete project.');
      const remaining = projects.filter((p) => p.id !== projectId);
      setProjects(remaining);
      setExportsList((prev) => prev.filter((e) => e.projectId !== projectId));

      if (activeProjectId === projectId) {
        const next = remaining[0] ?? null;
        setActiveProjectId(next?.id ?? null);
        setActiveClipId(next?.clips[0]?.id ?? null);
        setSelectedBatchIds(next ? next.clips.map((c) => c.id) : []);
        if (!next) setView('upload');
      }
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete project.',
      });
    }
  };

  const handleUpdateClip = async (patch: {
    hookText?: string;
    startSec?: number;
    endSec?: number;
    subjectFocusX?: number;
    settings?: Partial<ClipExportSettings>;
    transcriptUpdates?: Array<{ id: string; text: string }>;
  }) => {
    if (!activeProject || !activeClip) return;
    try {
      const res = await fetch(`/api/projects/${activeProject.id}/clips/${activeClip.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = (await res.json()) as { project?: VideoProject; error?: string };
      if (!res.ok || !data.project) {
        throw new Error(data.error || 'Failed to update clip.');
      }
      replaceProjectInState(data.project);
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save clip changes.',
      });
    }
  };

  const handleTranslateClip = async (targetLanguage: string) => {
    if (!activeProject || !activeClip) return;
    setIsTranslating(true);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/projects/${activeProject.id}/clips/${activeClip.id}/translate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetLanguage }),
        }
      );
      const data = (await res.json()) as { project?: VideoProject; error?: string };
      if (!res.ok || !data.project) {
        throw new Error(data.error || 'Translation failed.');
      }
      replaceProjectInState(data.project);
      setNotice({ type: 'success', text: `Captions updated to ${targetLanguage}.` });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to translate captions.',
      });
    } finally {
      setIsTranslating(false);
    }
  };

  const handleExportClip = async () => {
    if (!activeProject || !activeClip) return;
    setIsExporting(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/projects/${activeProject.id}/clips/${activeClip.id}/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: activeClip.settings }),
      });
      const data = (await res.json()) as {
        exportRecord?: ExportRecord;
        project?: VideoProject;
        error?: string;
      };
      if (!res.ok || !data.exportRecord || !data.project) {
        throw new Error(data.error || 'FFmpeg export failed.');
      }

      replaceProjectInState(data.project);
      setExportsList((prev) => [data.exportRecord!, ...prev]);
      setNotice({
        type: 'success',
        text: `Rendered "${activeClip.title}" (${data.exportRecord.settings.aspectRatio}). Starting download.`,
      });

      const a = document.createElement('a');
      a.href = `/api/exports/${data.exportRecord.id}/download`;
      a.download = data.exportRecord.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to render MP4 clip.',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleBatchExport = async () => {
    if (!activeProject || selectedBatchIds.length === 0) return;
    setIsBatchExporting(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/projects/${activeProject.id}/batch-export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clipIds: selectedBatchIds }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'Batch export failed.');
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activeProject.title.replace(/[^a-zA-Z0-9_-]+/g, '_')}_clips.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      // Refresh exports list & project state
      const [projRes, expRes] = await Promise.all([
        fetch(`/api/projects/${activeProject.id}`),
        fetch('/api/exports'),
      ]);
      const pData = (await projRes.json()) as { project?: VideoProject };
      const eData = (await expRes.json()) as { exports?: ExportRecord[] };
      if (pData.project) replaceProjectInState(pData.project);
      if (eData.exports) setExportsList(eData.exports);

      setNotice({
        type: 'success',
        text: `Batch exported ${selectedBatchIds.length} clips into ZIP archive.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Batch export failed.',
      });
    } finally {
      setIsBatchExporting(false);
    }
  };

  const toggleBatchClip = (clipId: string) => {
    setSelectedBatchIds((prev) =>
      prev.includes(clipId) ? prev.filter((id) => id !== clipId) : [...prev, clipId]
    );
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#0B0D11] text-[#F4F5F7]">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-8 border-b border-white/8 bg-[#0E1117] px-6">
        <button
          type="button"
          onClick={() => setView(activeProject ? 'studio' : 'upload')}
          className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#2563EB]"
        >
          ClipGenius
        </button>

        <nav className="flex items-center gap-6 text-sm font-medium">
          <button
            type="button"
            onClick={() => setView(activeProject ? 'studio' : 'upload')}
            className={`whitespace-nowrap shrink-0 border-b-2 py-4 transition-colors ${
              view === 'studio'
                ? 'border-[#2563EB] text-white'
                : 'border-transparent text-[#9CA3AF] hover:text-white'
            }`}
          >
            Studio
          </button>
          <button
            type="button"
            onClick={() => setView('projects')}
            className={`whitespace-nowrap shrink-0 border-b-2 py-4 transition-colors ${
              view === 'projects'
                ? 'border-[#2563EB] text-white'
                : 'border-transparent text-[#9CA3AF] hover:text-white'
            }`}
          >
            Projects
          </button>
          <button
            type="button"
            onClick={() => setView('exports')}
            className={`whitespace-nowrap shrink-0 border-b-2 py-4 transition-colors ${
              view === 'exports'
                ? 'border-[#2563EB] text-white'
                : 'border-transparent text-[#9CA3AF] hover:text-white'
            }`}
          >
            Exports
          </button>
          <button
            type="button"
            onClick={() => setView('upload')}
            className={`whitespace-nowrap shrink-0 border-b-2 py-4 transition-colors ${
              view === 'upload'
                ? 'border-[#2563EB] text-white'
                : 'border-transparent text-[#9CA3AF] hover:text-white'
            }`}
          >
            Upload
          </button>
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={() => setView('upload')}
            className="whitespace-nowrap shrink-0 rounded-lg bg-[#2563EB] px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1D4ED8]"
          >
            New Video
          </button>
        </div>
      </header>

      {/* Non-blocking status notification */}
      {notice && (
        <div
          role="status"
          className={`flex items-center justify-between border-b px-6 py-2 text-xs font-medium ${
            notice.type === 'error'
              ? 'border-[#DC2626]/30 bg-[#DC2626]/10 text-[#FCA5A5]'
              : 'border-[#16A34A]/30 bg-[#16A34A]/10 text-[#86EFAC]'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="ml-4 text-current underline opacity-80 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Viewport */}
      <main className="flex-1">
        {isLoading ? (
          <div className="mx-auto max-w-[1200px] px-6 py-12">
            <div className="h-64 animate-pulse rounded-xl border border-white/8 bg-[#12151C]" />
          </div>
        ) : view === 'upload' ? (
          <UploadWorkspace
            onProjectCreated={handleProjectCreated}
            hasExistingProjects={projects.length > 0}
            onBrowseProjects={() => setView('projects')}
          />
        ) : view === 'projects' ? (
          <ProjectsView
            projects={projects}
            onOpenProject={handleOpenProject}
            onDeleteProject={handleDeleteProject}
            onUploadNew={() => setView('upload')}
          />
        ) : view === 'exports' ? (
          <ExportsView
            exports={exportsList}
            onGoToStudio={() => setView(activeProject ? 'studio' : 'upload')}
          />
        ) : activeProject && activeClip ? (
          <div className="grid h-[calc(100vh-3.5rem)] grid-cols-1 lg:grid-cols-[296px_minmax(0,1fr)_340px]">
            {/* Left Sidebar: AI Clip Ranking Queue */}
            <aside className="flex h-full flex-col border-r border-white/8 bg-[#12151C]">
              <div className="border-b border-white/8 px-4 py-3">
                <p className="truncate font-display text-sm font-semibold text-white">
                  {activeProject.title}
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-[#9CA3AF] tabular-nums">
                  {activeProject.width}x{activeProject.height} ·{' '}
                  {formatDuration(activeProject.durationSec)} · {activeProject.clips.length} clips
                </p>

                <div className="relative mt-3">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7280]" />
                  <input
                    type="search"
                    placeholder="Search clips..."
                    value={clipSearch}
                    onChange={(e) => setClipSearch(e.target.value)}
                    className="w-full rounded-md border border-white/10 bg-[#0B0D11] py-1.5 pr-2.5 pl-8 text-xs text-white placeholder:text-[#6B7280] focus:border-[#2563EB] focus:outline-none"
                  />
                </div>

                <div className="mt-2.5 grid grid-cols-3 gap-1 rounded-md bg-[#0B0D11] p-1">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'top', label: 'Score 85+' },
                      { id: 'exported', label: 'Exported' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setClipFilter(tab.id)}
                      className={`rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                        clipFilter === tab.id
                          ? 'bg-[#1D2330] text-white'
                          : 'text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 divide-y divide-white/8 overflow-y-auto">
                {filteredClips.length === 0 ? (
                  <p className="px-4 py-8 text-center text-xs text-[#6B7280]">
                    No clips match the current filter.
                  </p>
                ) : (
                  filteredClips.map((clip) => {
                    const isSelected = clip.id === activeClip.id;
                    const isChecked = selectedBatchIds.includes(clip.id);
                    const duration = Math.max(1, clip.endSec - clip.startSec);

                    return (
                      <div
                        key={clip.id}
                        onClick={() => setActiveClipId(clip.id)}
                        className={`flex cursor-pointer items-start gap-3 px-4 py-3 transition-colors ${
                          isSelected ? 'bg-[#1A202E]' : 'hover:bg-white/[0.03]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleBatchClip(clip.id)}
                          onClick={(e) => e.stopPropagation()}
                          aria-label={`Select ${clip.title} for batch export`}
                          className="mt-1 h-3.5 w-3.5 shrink-0 rounded accent-[#2563EB]"
                        />

                        <div className="h-14 w-10 shrink-0 overflow-hidden rounded border border-white/10 bg-[#0B0D11]">
                          {clip.thumbnailFilename && (
                            <img
                              src={`/api/media/thumb/${activeProject.id}/${clip.thumbnailFilename}`}
                              alt={clip.title}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="truncate text-xs font-semibold text-white">
                              {String(clip.rank).padStart(2, '0')}. {clip.title}
                            </span>
                            <span className="shrink-0 font-mono text-xs font-semibold text-[#60A5FA] tabular-nums">
                              {clip.viralScore}
                            </span>
                          </div>
                          <p className="mt-1 font-mono text-[11px] text-[#9CA3AF] tabular-nums">
                            {duration.toFixed(0)}s · {clip.settings.aspectRatio}
                            {clip.exportedAt ? ' · Exported' : ''}
                          </p>
                          <p className="mt-1 truncate text-[11px] text-[#6B7280]">
                            {clip.hookText}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="border-t border-white/8 bg-[#0E1117] p-3">
                <button
                  type="button"
                  disabled={isBatchExporting || selectedBatchIds.length === 0}
                  onClick={handleBatchExport}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/12 bg-[#171B24] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1F2532] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <FolderArchive className="h-3.5 w-3.5" />
                  <span>
                    {isBatchExporting
                      ? 'Rendering Batch ZIP...'
                      : `Batch Export ZIP (${selectedBatchIds.length})`}
                  </span>
                </button>
              </div>
            </aside>

            {/* Center Viewport: Live Preview Player */}
            <section className="min-w-0 overflow-hidden">
              <StudioPlayer
                projectId={activeProject.id}
                projectDuration={activeProject.durationSec}
                sourceLanguage={activeProject.sourceLanguage}
                transcript={activeProject.transcript}
                silences={activeProject.silences}
                clip={activeClip}
                seekRequestSec={seekRequestSec}
                onTrimChange={(startSec, endSec) =>
                  void handleUpdateClip({ startSec, endSec })
                }
              />
            </section>

            {/* Right Sidebar: Transcript, Customize, Insights & Export */}
            <ClipInspector
              projectId={activeProject.id}
              sourceLanguage={activeProject.sourceLanguage}
              transcript={activeProject.transcript}
              clip={activeClip}
              onSeekTo={(sec) => setSeekRequestSec(sec)}
              onUpdateClip={handleUpdateClip}
              onTranslateClip={handleTranslateClip}
              onExportClip={handleExportClip}
              isExporting={isExporting}
              isTranslating={isTranslating}
            />
          </div>
        ) : (
          <UploadWorkspace
            onProjectCreated={handleProjectCreated}
            hasExistingProjects={projects.length > 0}
            onBrowseProjects={() => setView('projects')}
          />
        )}
      </main>
    </div>
  );
}
