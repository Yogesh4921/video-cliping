import React from 'react';
import { Download, Film } from 'lucide-react';
import type { ExportRecord } from '../types';
import { formatBytes, formatDuration, formatRelativeDate } from '../utils/format';

interface ExportsViewProps {
  exports: ExportRecord[];
  onGoToStudio: () => void;
}

export const ExportsView: React.FC<ExportsViewProps> = ({ exports, onGoToStudio }) => {
  return (
    <div className="mx-auto max-w-[1200px] px-6 py-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Rendered Exports</h1>
          <p className="mt-1 text-sm text-[#9CA3AF]">
            MP4 clips processed by FFmpeg with your reframing, silence removal, and caption settings
          </p>
        </div>
      </div>

      {exports.length === 0 ? (
        <div className="mt-8 rounded-xl border border-white/10 bg-[#12151C] p-12 text-center">
          <Film className="mx-auto h-8 w-8 text-[#6B7280]" />
          <h2 className="mt-3 font-display text-lg font-semibold text-white">No exports rendered yet</h2>
          <p className="mt-1 text-sm text-[#9CA3AF]">
            Select any AI-ranked clip in Studio and click Render &amp; Download MP4 to export it.
          </p>
          <button
            type="button"
            onClick={onGoToStudio}
            className="mt-5 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8]"
          >
            Return to Studio
          </button>
        </div>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-xl border border-white/10 bg-[#12151C]">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-white/10 text-xs font-medium text-[#9CA3AF]">
                <th className="px-4 py-3">Clip Title</th>
                <th className="px-4 py-3">Format &amp; Options</th>
                <th className="px-4 py-3 text-right">Duration</th>
                <th className="px-4 py-3 text-right">Size</th>
                <th className="px-4 py-3 text-right">Rendered</th>
                <th className="px-4 py-3 text-right">Download</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8">
              {exports.map((exp) => (
                <tr key={exp.id} className="hover:bg-white/[0.03]">
                  <td className="px-4 py-3">
                    <p className="font-medium text-white">{exp.clipTitle}</p>
                    <p className="text-xs text-[#6B7280]">{exp.projectTitle}</p>
                  </td>
                  <td className="px-4 py-3 text-xs text-[#D1D5DB]">
                    {exp.settings.aspectRatio} · {exp.settings.framingMode.replace('_', ' ')} ·{' '}
                    {exp.settings.language}
                    {exp.settings.removeSilences ? ' · Silence Cut' : ''}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-[#D1D5DB] tabular-nums">
                    {formatDuration(exp.durationSec)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-[#9CA3AF] tabular-nums">
                    {formatBytes(exp.fileSizeBytes)}
                  </td>
                  <td className="px-4 py-3 text-right text-xs text-[#9CA3AF] whitespace-nowrap">
                    {formatRelativeDate(exp.createdAt)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <a
                      href={`/api/exports/${exp.id}/download`}
                      className="inline-flex items-center gap-1.5 rounded-md border border-white/12 bg-[#171B24] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1F2532]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>MP4</span>
                    </a>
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
