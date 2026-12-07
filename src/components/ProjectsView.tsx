import React, { useMemo, useState } from 'react';
import { Clapperboard, Search, Trash2 } from 'lucide-react';
import type { VideoProject } from '../types';
import { formatBytes, formatDuration, formatRelativeDate } from '../utils/format';

interface ProjectsViewProps {
  projects: VideoProject[];
  onOpenProject: (project: VideoProject) => void;
  onDeleteProject: (projectId: string) => Promise<void>;
  onUploadNew: () => void;
}

export const ProjectsView: React.FC<ProjectsViewProps> = ({
  projects,
  onOpenProject,
  onDeleteProject,
  onUploadNew,
}) => {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.originalFilename.toLowerCase().includes(q) ||
        p.summary.toLowerCase().includes(q)
    );
  }, [projects, query]);

  return (
    <div className="mx-auto max-w-[1200px] px-6 py-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Video Projects</h1>
          <p className="mt-1 text-sm text-[#9CA3AF]">
            {projects.length} analyzed {projects.length === 1 ? 'project' : 'projects'} ready for
            clipping and export
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6B7280]" />
            <input
              type="search"
              placeholder="Filter projects..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-60 rounded-lg border border-white/10 bg-[#12151C] py-2 pr-3 pl-9 text-sm text-white placeholder:text-[#6B7280] focus:border-[#2563EB] focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={onUploadNew}
            className="whitespace-nowrap rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8]"
          >
            New Video
          </button>
        </div>
      </div>

      {projects.length === 0 ? (
        <div className="mt-8 rounded-xl border border-white/10 bg-[#12151C] p-12 text-center">
          <Clapperboard className="mx-auto h-8 w-8 text-[#6B7280]" />
          <h2 className="mt-3 font-display text-lg font-semibold text-white">No video projects yet</h2>
          <p className="mt-1 text-sm text-[#9CA3AF]">
            Upload a long-form video or try the sample podcast to generate ranked short clips.
          </p>
          <button
            type="button"
            onClick={onUploadNew}
            className="mt-5 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8]"
          >
            Upload First Video
          </button>
        </div>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-xl border border-white/10 bg-[#12151C]">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-white/10 text-xs font-medium text-[#9CA3AF]">
                <th className="px-4 py-3">Project</th>
                <th className="px-4 py-3 text-right">Duration</th>
                <th className="px-4 py-3 text-right">Source</th>
                <th className="px-4 py-3 text-right">Clips</th>
                <th className="px-4 py-3 text-right">Size</th>
                <th className="px-4 py-3 text-right">Created</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8">
              {filtered.map((proj) => (
                <tr
                  key={proj.id}
                  onClick={() => onOpenProject(proj)}
                  className="cursor-pointer transition-colors hover:bg-white/[0.03]"
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-16 shrink-0 overflow-hidden rounded border border-white/10 bg-[#0B0D11]">
                        {proj.thumbnailFilename ? (
                          <img
                            src={`/api/media/thumb/${proj.id}/${proj.thumbnailFilename}`}
                            alt={proj.title}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : null}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate font-medium text-white">{proj.title}</p>
                        <p className="truncate text-xs text-[#6B7280]">{proj.originalFilename}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-[#D1D5DB] tabular-nums">
                    {formatDuration(proj.durationSec)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-[#9CA3AF] tabular-nums">
                    {proj.width}x{proj.height}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-white tabular-nums">
                    {proj.clips.length}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-[#9CA3AF] tabular-nums">
                    {formatBytes(proj.fileSizeBytes)}
                  </td>
                  <td className="px-4 py-3 text-right text-xs text-[#9CA3AF] whitespace-nowrap">
                    {formatRelativeDate(proj.createdAt)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div
                      className="inline-flex items-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => onOpenProject(proj)}
                        className="rounded-md border border-white/12 bg-[#171B24] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#1F2532]"
                      >
                        Open
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteProject(proj.id)}
                        aria-label={`Delete ${proj.title}`}
                        className="rounded-md p-1.5 text-[#9CA3AF] hover:bg-[#DC2626]/15 hover:text-[#FCA5A5]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
