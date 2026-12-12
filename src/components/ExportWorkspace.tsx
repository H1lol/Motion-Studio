import React, { useEffect, useState } from 'react';
import {
  Box,
  Download,
  FileCode2,
  FileJson,
  FileText,
  Film,
  ImageDown,
  Pause,
  Play,
  RotateCw,
  Subtitles,
  X,
} from 'lucide-react';
import type { MotionProject, RenderJob } from '../engine/types';
import {
  exportCaptionsToSrt,
  exportProjectToEdl,
  exportProjectToLottie,
  exportProjectToObj,
} from '../engine/interchange';
import { fetchNativeEngineHealth } from '../engine/nativeClient';
import type { WebmExportState } from '../engine/webmExport';

interface ExportWorkspaceProps {
  project: MotionProject;
  renderQueue: RenderJob[];
  onQueueRender: (job: RenderJob) => void;
  onJobAction: (id: string, action: 'pause' | 'resume' | 'cancel' | 'retry') => void;
  onExportFramePng: () => void;
  onExportWebM: () => void;
  webmExport: WebmExportState;
  onDownloadProjectJson: () => void;
}

const PRESETS: Record<
  RenderJob['preset'],
  { width: number; height: number; fps: number; codec: RenderJob['codec']; bitrateMbps: number }
> = {
  Social: { width: 1080, height: 1920, fps: 30, codec: 'H.264', bitrateMbps: 14 },
  YouTube: { width: 1920, height: 1080, fps: 30, codec: 'H.264', bitrateMbps: 24 },
  Broadcast: { width: 1920, height: 1080, fps: 60, codec: 'H.265', bitrateMbps: 35 },
  Master: { width: 3840, height: 2160, fps: 30, codec: 'ProRes 422', bitrateMbps: 120 },
  Custom: { width: 1920, height: 1080, fps: 30, codec: 'WebM VP9', bitrateMbps: 18 },
};

function downloadTextFile(filename: string, content: string, mime = 'text/plain') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const ExportWorkspace: React.FC<ExportWorkspaceProps> = ({
  project,
  renderQueue,
  onQueueRender,
  onJobAction,
  onExportFramePng,
  onExportWebM,
  webmExport,
  onDownloadProjectJson,
}) => {
  const [preset, setPreset] = useState<RenderJob['preset']>('YouTube');
  const [codec, setCodec] = useState<RenderJob['codec']>('H.264');
  const [bitrateMbps, setBitrateMbps] = useState(24);
  const [fps, setFps] = useState(project.fps);
  const [ffmpegAvailable, setFfmpegAvailable] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchNativeEngineHealth()
      .then((health) => {
        if (cancelled) return;
        setFfmpegAvailable(health.ffmpeg !== false);
        if (health.ffmpeg === false) setCodec('PNG Sequence');
      })
      .catch(() => {
        if (!cancelled) setFfmpegAvailable(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const videoCodecsDisabled = ffmpegAvailable === false;

  const selectPreset = (p: RenderJob['preset']) => {
    setPreset(p);
    const cfg = PRESETS[p];
    setCodec(videoCodecsDisabled && cfg.codec !== 'PNG Sequence' ? 'PNG Sequence' : cfg.codec);
    setBitrateMbps(cfg.bitrateMbps);
    setFps(cfg.fps);
  };

  const estSizeMb = ((bitrateMbps * project.duration) / 8).toFixed(1);
  const safeSlug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'composition';

  const handleAddJob = () => {
    const cfg = PRESETS[preset];
    const ext =
      codec === 'ProRes 422'
        ? 'mov'
        : codec === 'WebM VP9'
          ? 'webm'
          : codec === 'PNG Sequence'
            ? 'png'
            : 'mp4';
    onQueueRender({
      id: `job_${Date.now().toString(36)}`,
      projectId: project.id,
      projectName: project.name,
      preset,
      width: preset === 'Custom' ? project.width : cfg.width,
      height: preset === 'Custom' ? project.height : cfg.height,
      fps,
      codec,
      bitrateMbps,
      status: 'rendering',
      progress: 8,
      createdAt: 'Just now',
      outputName: `${safeSlug}_${preset.toLowerCase()}.${ext}`,
    });
  };

  return (
    <div
      className="flex-1 min-h-0 overflow-y-auto p-3.5 flex flex-col gap-4"
      style={{ backgroundColor: 'var(--ms-bg)' }}
    >
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 max-w-6xl w-full mx-auto">
        {/* Export Settings */}
        <div
          className="rounded-[3px] border p-3.5 flex flex-col gap-4"
          style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-[13px] font-semibold">Export Composition</h2>
            <span className="text-[11px] font-mono tabular-nums" style={{ color: 'var(--ms-text-muted)' }}>
              Est. {estSizeMb} MB
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(['Social', 'YouTube', 'Broadcast', 'Master', 'Custom'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => selectPreset(p)}
                className="px-3 py-1.5 rounded-[2px] border text-[11px] font-medium cursor-pointer"
                style={{
                  backgroundColor: preset === p ? 'var(--ms-surface)' : 'var(--ms-panel-alt)',
                  borderColor: preset === p ? 'var(--ms-accent)' : 'var(--ms-border)',
                  color: preset === p ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
                }}
              >
                {p}
              </button>
            ))}
          </div>

          {videoCodecsDisabled && (
            <div
              className="p-2.5 rounded-[2px] border text-[11px] leading-relaxed"
              style={{
                borderColor: '#f59e0b',
                backgroundColor: 'rgba(245, 158, 11, 0.08)',
                color: '#fcd34d',
              }}
            >
              FFmpeg was not found on the server, so H.264, H.265 and ProRes encodes are unavailable.
              Use Export WebM Preview below for a browser-made video, export a PNG frame, or install
              FFmpeg on the host for the full codec list.
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="ms-label block mb-0.5" style={{ color: 'var(--ms-text-muted)' }}>
                Codec
              </label>
              <select
                aria-label="Export codec"
                value={codec}
                onChange={(e) => setCodec(e.target.value as RenderJob['codec'])}
                className="w-full px-2.5 py-1.5 rounded-[2px] border text-[11px]"
                style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
              >
                <option value="H.264" disabled={videoCodecsDisabled}>H.264</option>
                <option value="H.265" disabled={videoCodecsDisabled}>H.265</option>
                <option value="ProRes 422" disabled={videoCodecsDisabled}>ProRes 422</option>
                <option value="WebM VP9" disabled={videoCodecsDisabled}>WebM VP9</option>
                <option value="PNG Sequence">PNG Sequence</option>
              </select>
            </div>
            <div>
              <label className="ms-label block mb-0.5" style={{ color: 'var(--ms-text-muted)' }}>
                Frame Rate
              </label>
              <input
                type="number"
                aria-label="Export frame rate"
                min={12}
                max={120}
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 rounded-[2px] border text-[11px] font-mono"
                style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
              />
            </div>
            <div>
              <label className="ms-label block mb-0.5" style={{ color: 'var(--ms-text-muted)' }}>
                Bitrate (Mbps)
              </label>
              <input
                type="number"
                aria-label="Export bitrate"
                min={2}
                max={300}
                value={bitrateMbps}
                onChange={(e) => setBitrateMbps(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 rounded-[2px] border text-[11px] font-mono"
                style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={handleAddJob}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-[3px] text-[11px] font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--ms-accent)', color: 'var(--ms-accent-fg)' }}
            >
              <Download className="w-3.5 h-3.5" />
              <span>{videoCodecsDisabled ? 'Queue PNG Frame' : 'Add to Render Queue'}</span>
            </button>

            <button
              type="button"
              onClick={onExportFramePng}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[3px] border text-[11px] font-medium cursor-pointer"
              style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
            >
              <ImageDown className="w-3.5 h-3.5" />
              <span>Export Current Frame (PNG)</span>
            </button>

            <button
              type="button"
              onClick={onExportWebM}
              title="Records the viewer and the mixed audio in real time, at the viewer size."
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[3px] border text-[11px] font-medium cursor-pointer"
              style={{
                borderColor: webmExport.status === 'recording' ? '#f43f5e' : 'var(--ms-border)',
                backgroundColor: 'var(--ms-panel-alt)',
                color: webmExport.status === 'recording' ? '#fb7185' : undefined,
              }}
            >
              <Film className="w-3.5 h-3.5" />
              <span>
                {webmExport.status === 'recording'
                  ? `Stop Recording (${webmExport.progress}%)`
                  : 'Export WebM Preview'}
              </span>
            </button>

            <button
              type="button"
              onClick={onDownloadProjectJson}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[3px] border text-[11px] font-medium cursor-pointer"
              style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
            >
              <FileJson className="w-3.5 h-3.5" />
              <span>Save .msproj</span>
            </button>
          </div>

          {webmExport.message && (
            <div
              className="text-[11px] leading-relaxed"
              style={{
                color:
                  webmExport.status === 'failed' || webmExport.status === 'canceled'
                    ? '#fb7185'
                    : 'var(--ms-text-muted)',
              }}
            >
              {webmExport.message}
            </div>
          )}

          {/* Pipeline & Interchange Formats */}
          <div className="pt-4 border-t flex flex-col gap-2" style={{ borderColor: 'var(--ms-border)' }}>
            <div className="ms-label" style={{ color: 'var(--ms-text-muted)' }}>
              Pipeline Interchange & Subtitles
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(`${safeSlug}.lottie.json`, exportProjectToLottie(project), 'application/json')
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[3px] border text-[11px] font-medium cursor-pointer"
                style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
              >
                <FileCode2 className="w-3.5 h-3.5" style={{ color: 'var(--ms-accent)' }} />
                <span>Lottie JSON</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(`${safeSlug}.edl`, exportProjectToEdl(project), 'text/plain')
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[3px] border text-[11px] font-medium cursor-pointer"
                style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
              >
                <FileText className="w-3.5 h-3.5" style={{ color: 'var(--ms-accent)' }} />
                <span>CMX 3600 EDL</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(`${safeSlug}.srt`, exportCaptionsToSrt(project.captions ?? []), 'text/plain')
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[3px] border text-[11px] font-medium cursor-pointer"
                style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
              >
                <Subtitles className="w-3.5 h-3.5" style={{ color: 'var(--ms-accent)' }} />
                <span>Subtitles (.srt)</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(`${safeSlug}.obj`, exportProjectToObj(project), 'text/plain')
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[3px] border text-[11px] font-medium cursor-pointer"
                style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
              >
                <Box className="w-3.5 h-3.5" style={{ color: 'var(--ms-accent)' }} />
                <span>3D Scene (.obj)</span>
              </button>
            </div>
          </div>
        </div>

        {/* Render Queue */}
        <div
          className="rounded-[3px] border p-3.5 flex flex-col gap-3"
          style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-[13px] font-semibold">Render Queue</h2>
            <span className="text-[11px] font-mono tabular-nums" style={{ color: 'var(--ms-text-muted)' }}>
              {renderQueue.length} {renderQueue.length === 1 ? 'job' : 'jobs'}
            </span>
          </div>

          {renderQueue.length === 0 ? (
            <div className="py-10 text-center text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
              Queue an export preset on the left to start rendering.
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {renderQueue.map((job) => (
                <div
                  key={job.id}
                  className="p-3 rounded-[3px] border flex flex-col gap-2"
                  style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold truncate">{job.outputName}</div>
                      <div className="text-[11px] font-mono tabular-nums" style={{ color: 'var(--ms-text-muted)' }}>
                        {job.width}×{job.height} · {job.fps}fps · {job.codec}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className="text-[11px] font-mono tabular-nums mr-1"
                        style={{
                          color: job.status === 'failed' ? '#fb7185' : 'var(--ms-accent)',
                        }}
                      >
                        {job.status === 'completed'
                          ? 'Done'
                          : job.status === 'failed'
                            ? 'Failed'
                            : `${Math.round(job.progress)}%`}
                      </span>
                      {job.status === 'completed' && job.downloadUrl && (
                        <a
                          href={job.downloadUrl}
                          download={job.outputName}
                          aria-label={`Download ${job.outputName}`}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-[2px] border text-[11px] font-medium cursor-pointer"
                          style={{
                            borderColor: 'var(--ms-accent)',
                            color: 'var(--ms-accent)',
                            backgroundColor: 'var(--ms-surface)',
                          }}
                        >
                          <Download className="w-3 h-3" />
                          <span>Download</span>
                        </a>
                      )}
                      {job.status === 'rendering' && (
                        <button
                          type="button"
                          onClick={() => onJobAction(job.id, 'pause')}
                          aria-label={`Pause ${job.outputName}`}
                          className="p-1 rounded-[2px] border cursor-pointer"
                          style={{ borderColor: 'var(--ms-border)' }}
                        >
                          <Pause className="w-3 h-3" />
                        </button>
                      )}
                      {job.status === 'paused' && (
                        <button
                          type="button"
                          onClick={() => onJobAction(job.id, 'resume')}
                          aria-label={`Resume ${job.outputName}`}
                          className="p-1 rounded-[2px] border cursor-pointer"
                          style={{ borderColor: 'var(--ms-border)' }}
                        >
                          <Play className="w-3 h-3" />
                        </button>
                      )}
                      {(job.status === 'canceled' || job.status === 'failed') && (
                        <button
                          type="button"
                          onClick={() => onJobAction(job.id, 'retry')}
                          aria-label={`Retry ${job.outputName}`}
                          className="p-1 rounded-[2px] border cursor-pointer"
                          style={{ borderColor: 'var(--ms-border)' }}
                        >
                          <RotateCw className="w-3 h-3" />
                        </button>
                      )}
                      {job.status !== 'completed' &&
                        job.status !== 'canceled' &&
                        job.status !== 'failed' && (
                          <button
                            type="button"
                            onClick={() => onJobAction(job.id, 'cancel')}
                            aria-label={`Cancel ${job.outputName}`}
                            className="p-1 rounded-[2px] border text-rose-400 cursor-pointer"
                            style={{ borderColor: 'var(--ms-border)' }}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                    </div>
                  </div>
                  {job.errorMessage && (
                    <div className="text-[11px] text-rose-400">{job.errorMessage}</div>
                  )}
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--ms-bg)' }}>
                    <div
                      className="h-full transition-all duration-200"
                      style={{
                        width: `${job.progress}%`,
                        backgroundColor:
                          job.status === 'canceled' || job.status === 'failed'
                            ? '#f43f5e'
                            : 'var(--ms-accent)',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
