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
import { createUniqueId } from '../engine/uniqueId';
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
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.hidden = true;
  document.body.appendChild(anchor);
  anchor.click();

  // Android WebView and some mobile browsers consume the download request
  // asynchronously. Revoking in the same task can invalidate the URL before
  // the browser has opened it, producing a zero-byte or missing download.
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
    anchor.remove();
  }, 1000);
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
      id: createUniqueId('job'),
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
      className="flex-1 min-h-0 overflow-y-auto p-2.5 flex flex-col gap-3"
      style={{ backgroundColor: 'var(--ms-bg)' }}
    >
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 max-w-6xl w-full mx-auto">
        <div
          className="rounded-[2px] border p-3 flex flex-col gap-3"
          style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-[12px] font-semibold">Export</h2>
            <span className="text-[10px] font-mono tabular-nums" style={{ color: 'var(--ms-text-muted)' }}>
              ~{estSizeMb} MB
            </span>
          </div>

          <div className="flex flex-wrap gap-1">
            {(['Social', 'YouTube', 'Broadcast', 'Master', 'Custom'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => selectPreset(p)}
                className="px-2 py-1 rounded-[2px] border text-[11px] font-medium cursor-pointer"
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
              className="p-2 rounded-[2px] border text-[10px] leading-relaxed"
              style={{
                borderColor: '#f59e0b',
                backgroundColor: 'rgba(245, 158, 11, 0.08)',
                color: '#fcd34d',
              }}
            >
              FFmpeg unavailable — use WebM preview or PNG. Install FFmpeg for H.264/H.265/ProRes.
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="ms-label block mb-0.5">Codec</label>
              <select
                aria-label="Export codec"
                value={codec}
                onChange={(e) => setCodec(e.target.value as RenderJob['codec'])}
                className="w-full px-2 py-1 rounded-[2px] border text-[11px]"
                style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
              >
                <option value="H.264" disabled={videoCodecsDisabled}>
                  H.264
                </option>
                <option value="H.265" disabled={videoCodecsDisabled}>
                  H.265
                </option>
                <option value="ProRes 422" disabled={videoCodecsDisabled}>
                  ProRes 422
                </option>
                <option value="WebM VP9" disabled={videoCodecsDisabled}>
                  WebM VP9
                </option>
                <option value="PNG Sequence">PNG Sequence</option>
              </select>
            </div>
            <div>
              <label className="ms-label block mb-0.5">FPS</label>
              <input
                type="number"
                aria-label="Export frame rate"
                min={12}
                max={120}
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
                className="w-full px-2 py-1 rounded-[2px] border text-[11px] font-mono"
                style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
              />
            </div>
            <div>
              <label className="ms-label block mb-0.5">Mbps</label>
              <input
                type="number"
                aria-label="Export bitrate"
                min={2}
                max={300}
                value={bitrateMbps}
                onChange={(e) => setBitrateMbps(Number(e.target.value))}
                className="w-full px-2 py-1 rounded-[2px] border text-[11px] font-mono"
                style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={handleAddJob} className="ms-btn ms-btn--accent h-7 px-2.5">
              <Download className="w-3.5 h-3.5" />
              <span>{videoCodecsDisabled ? 'Queue PNG' : 'Queue Render'}</span>
            </button>
            <button type="button" onClick={onExportFramePng} className="ms-btn h-7 px-2">
              <ImageDown className="w-3.5 h-3.5" />
              <span>Frame PNG</span>
            </button>
            <button
              type="button"
              onClick={onExportWebM}
              title="Records viewer + mixed audio in real time"
              className="ms-btn h-7 px-2"
              style={{
                borderColor: webmExport.status === 'recording' ? '#f43f5e' : undefined,
                color: webmExport.status === 'recording' ? '#fb7185' : undefined,
              }}
            >
              <Film className="w-3.5 h-3.5" />
              <span>
                {webmExport.status === 'recording'
                  ? `Stop (${webmExport.progress}%)`
                  : 'WebM'}
              </span>
            </button>
            <button type="button" onClick={onDownloadProjectJson} className="ms-btn h-7 px-2">
              <FileJson className="w-3.5 h-3.5" />
              <span>.msproj</span>
            </button>
          </div>

          {webmExport.message && (
            <div
              className="text-[10px] leading-relaxed"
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

          <div className="pt-2 border-t flex flex-col gap-1.5" style={{ borderColor: 'var(--ms-border)' }}>
            <span className="ms-label">Interchange</span>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    `${safeSlug}.lottie.json`,
                    exportProjectToLottie(project),
                    'application/json',
                  )
                }
                className="ms-btn h-7 justify-start px-2"
              >
                <FileCode2 className="w-3.5 h-3.5" style={{ color: 'var(--ms-accent)' }} />
                <span>Lottie</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(`${safeSlug}.edl`, exportProjectToEdl(project), 'text/plain')
                }
                className="ms-btn h-7 justify-start px-2"
              >
                <FileText className="w-3.5 h-3.5" style={{ color: 'var(--ms-accent)' }} />
                <span>EDL</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    `${safeSlug}.srt`,
                    exportCaptionsToSrt(project.captions ?? []),
                    'text/plain',
                  )
                }
                className="ms-btn h-7 justify-start px-2"
              >
                <Subtitles className="w-3.5 h-3.5" style={{ color: 'var(--ms-accent)' }} />
                <span>SRT</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(`${safeSlug}.obj`, exportProjectToObj(project), 'text/plain')
                }
                className="ms-btn h-7 justify-start px-2"
              >
                <Box className="w-3.5 h-3.5" style={{ color: 'var(--ms-accent)' }} />
                <span>OBJ</span>
              </button>
            </div>
          </div>
        </div>

        <div
          className="rounded-[2px] border p-3 flex flex-col gap-2"
          style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-[12px] font-semibold">Queue</h2>
            <span className="text-[10px] font-mono tabular-nums" style={{ color: 'var(--ms-text-muted)' }}>
              {renderQueue.length}
            </span>
          </div>

          {renderQueue.length === 0 ? (
            <div className="py-8 text-center text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
              Queue a preset to render.
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {renderQueue.map((job) => (
                <div
                  key={job.id}
                  className="p-2 rounded-[2px] border flex flex-col gap-1.5"
                  style={{
                    borderColor: 'var(--ms-border)',
                    backgroundColor: 'var(--ms-panel-alt)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold truncate">{job.outputName}</div>
                      <div
                        className="text-[10px] font-mono tabular-nums"
                        style={{ color: 'var(--ms-text-muted)' }}
                      >
                        {job.width}×{job.height} · {job.fps}fps · {job.codec}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <span
                        className="text-[10px] font-mono tabular-nums"
                        style={{
                          color: job.status === 'failed' ? '#fb7185' : 'var(--ms-accent)',
                        }}
                      >
                        {job.status === 'completed'
                          ? 'Done'
                          : job.status === 'failed'
                            ? 'Fail'
                            : `${Math.round(job.progress)}%`}
                      </span>
                      {job.status === 'completed' && job.downloadUrl && (
                        <a
                          href={job.downloadUrl}
                          download={job.outputName}
                          aria-label={`Download ${job.outputName}`}
                          className="ms-btn h-6 px-1.5"
                          style={{ borderColor: 'var(--ms-accent)', color: 'var(--ms-accent)' }}
                        >
                          <Download className="w-3 h-3" />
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
                  {job.status === 'rendering' || job.status === 'paused' ? (
                    <div
                      className="h-1 rounded-full overflow-hidden"
                      style={{ backgroundColor: 'var(--ms-border)' }}
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, job.progress)}%`,
                          backgroundColor: 'var(--ms-accent)',
                        }}
                      />
                    </div>
                  ) : null}
                  {job.errorMessage && (
                    <div className="text-[10px] text-rose-400">{job.errorMessage}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
