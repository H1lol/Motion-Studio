import React, { useRef, useState } from 'react';
import {
  Copy,
  Film,
  FolderOpen,
  MoreVertical,
  Pencil,
  Plus,
  Settings,
  Trash2,
  Upload,
} from 'lucide-react';
import type { MotionProject } from '../engine/types';
import { formatTimecode } from '../engine/interpolator';

interface StarterHomeProps {
  projects: MotionProject[];
  onOpenProject: (id: string) => void;
  onNewProject: () => void;
  onImportProjectFile: (file: File) => void;
  onImportMediaDirect: (files: FileList) => void;
  onRenameProject: (id: string, name: string) => void;
  onDuplicateProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onOpenSettings: () => void;
}

export const StarterHome: React.FC<StarterHomeProps> = ({
  projects,
  onOpenProject,
  onNewProject,
  onImportProjectFile,
  onImportMediaDirect,
  onRenameProject,
  onDuplicateProject,
  onDeleteProject,
  onOpenSettings,
}) => {
  const projectFileRef = useRef<HTMLInputElement>(null);
  const mediaFileRef = useRef<HTMLInputElement>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const startRename = (proj: MotionProject) => {
    setRenamingId(proj.id);
    setRenameValue(proj.name);
    setMenuOpenId(null);
  };

  const commitRename = (id: string) => {
    if (renameValue.trim()) {
      onRenameProject(id, renameValue.trim());
    }
    setRenamingId(null);
  };

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ backgroundColor: 'var(--ms-bg)', color: 'var(--ms-text)' }}
    >
      {/* Top Bar Contract: Brand wordmark — clean spacing — Settings action */}
      <header
        className="flex items-center justify-between gap-8 px-6 h-16 border-b shrink-0"
        style={{
          backgroundColor: 'var(--ms-panel)',
          borderColor: 'var(--ms-border)',
        }}
      >
        <div className="flex items-center gap-3 shrink-0">
          <img
            src="/branding/ic_motion_studio_logo.png"
            alt="MotionStudio logo"
            className="w-9 h-9 rounded-lg object-cover shrink-0"
          />
          <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap">
            MotionStudio
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Open Settings"
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer hover:opacity-90"
          style={{
            backgroundColor: 'var(--ms-panel-alt)',
            borderColor: 'var(--ms-border)',
            color: 'var(--ms-text)',
          }}
        >
          <Settings className="w-4 h-4" />
          <span>Settings</span>
        </button>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-6 py-10 flex flex-col gap-10">
        {/* Primary Hero Actions */}
        <section className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-8 border-b" style={{ borderColor: 'var(--ms-border)' }}>
          <div className="max-w-xl">
            <h1 className="font-display text-3xl md:text-4xl font-bold tracking-tight text-balance">
              Create and composite frame by frame
            </h1>
            <p className="mt-2.5 text-sm md:text-base leading-relaxed" style={{ color: 'var(--ms-text-muted)' }}>
              Multi-layer keyframe timelines, node compositing, color grading scopes, 3D stage transforms, and direct export in one workspace.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onNewProject}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              style={{
                backgroundColor: 'var(--ms-accent)',
                color: 'var(--ms-accent-fg)',
              }}
            >
              <Plus className="w-4 h-4" />
              <span>New Project</span>
            </button>

            <button
              type="button"
              onClick={() => projectFileRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              style={{
                backgroundColor: 'var(--ms-panel)',
                borderColor: 'var(--ms-border)',
                color: 'var(--ms-text)',
              }}
            >
              <FolderOpen className="w-4 h-4" />
              <span>Open Project</span>
            </button>

            <button
              type="button"
              onClick={() => mediaFileRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              style={{
                backgroundColor: 'var(--ms-panel)',
                borderColor: 'var(--ms-border)',
                color: 'var(--ms-text)',
              }}
            >
              <Upload className="w-4 h-4" />
              <span>Import Media</span>
            </button>

            <input
              ref={projectFileRef}
              type="file"
              accept=".json,.msproj"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onImportProjectFile(file);
                e.target.value = '';
              }}
            />
            <input
              ref={mediaFileRef}
              type="file"
              accept="image/*,video/*,audio/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onImportMediaDirect(e.target.files);
                }
                e.target.value = '';
              }}
            />
          </div>
        </section>

        {/* Recent Projects */}
        <section className="flex flex-col gap-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold tracking-tight">
              Recent Projects
            </h2>
            <span className="text-xs font-mono tabular-nums" style={{ color: 'var(--ms-text-muted)' }}>
              {projects.length} {projects.length === 1 ? 'project' : 'projects'}
            </span>
          </div>

          {projects.length === 0 ? (
            <div
              className="rounded-xl border p-12 text-center flex flex-col items-center gap-4"
              style={{
                backgroundColor: 'var(--ms-panel)',
                borderColor: 'var(--ms-border)',
              }}
            >
              <Film className="w-8 h-8" style={{ color: 'var(--ms-text-dim)' }} />
              <div className="max-w-sm">
                <p className="text-base font-medium">No recent projects yet</p>
                <p className="mt-1 text-sm" style={{ color: 'var(--ms-text-muted)' }}>
                  Create a blank composition or import media to begin editing.
                </p>
              </div>
              <button
                type="button"
                onClick={onNewProject}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--ms-accent)',
                  color: 'var(--ms-accent-fg)',
                }}
              >
                <Plus className="w-4 h-4" />
                <span>Create First Project</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {projects.map((proj) => {
                const isRenaming = renamingId === proj.id;
                const aspectRatio = proj.width / proj.height;
                const previewTitle = proj.layers.find((l) => l.type === 'text')?.text || proj.name;
                return (
                  <article
                    key={proj.id}
                    className="rounded-xl border overflow-visible flex flex-col transition-colors"
                    style={{
                      backgroundColor: 'var(--ms-panel)',
                      borderColor: 'var(--ms-border)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => onOpenProject(proj.id)}
                      aria-label={`Open project ${proj.name}`}
                      className="relative h-44 w-full rounded-t-xl overflow-hidden flex items-center justify-center p-4 cursor-pointer border-b text-center group"
                      style={{
                        backgroundColor: proj.backgroundColor,
                        borderColor: 'var(--ms-border)',
                      }}
                    >
                      <div
                        className="border flex items-center justify-center px-3 py-2.5 transition-transform duration-200 group-hover:scale-[1.02]"
                        style={{
                          width: aspectRatio >= 1 ? '86%' : '62%',
                          height: aspectRatio >= 1 ? '76%' : '92%',
                          borderColor: 'rgba(167, 139, 250, 0.35)',
                          background: 'linear-gradient(135deg, rgba(139,92,246,0.16), rgba(15,15,22,0.72))',
                        }}
                      >
                        <span className="font-display text-xs sm:text-sm font-semibold tracking-wide text-white truncate">
                          {previewTitle}
                        </span>
                      </div>
                    </button>

                    <div className="p-4 flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        {isRenaming ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              commitRename(proj.id);
                            }}
                          >
                            <input
                              autoFocus
                              value={renameValue}
                              onChange={(e) => setRenameValue(e.target.value)}
                              onBlur={() => commitRename(proj.id)}
                              aria-label="Project name"
                              className="w-full px-2 py-1 text-sm font-semibold rounded border outline-none"
                              style={{
                                backgroundColor: 'var(--ms-surface)',
                                borderColor: 'var(--ms-accent)',
                                color: 'var(--ms-text)',
                              }}
                            />
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpenProject(proj.id)}
                            className="text-left text-base font-semibold truncate block w-full hover:underline cursor-pointer"
                          >
                            {proj.name}
                          </button>
                        )}
                        <p
                          className="mt-1.5 text-[11px] font-mono tabular-nums truncate"
                          style={{ color: 'var(--ms-text-muted)' }}
                        >
                          {proj.width}×{proj.height} · {proj.fps} fps · {formatTimecode(proj.duration, proj.fps)} · {proj.layers.length} layers
                        </p>
                        <p className="mt-1 text-xs" style={{ color: 'var(--ms-text-dim)' }}>
                          Edited {proj.updatedAt}
                        </p>
                      </div>

                      <div className="relative shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setMenuOpenId(menuOpenId === proj.id ? null : proj.id)
                          }
                          aria-label={`Project options for ${proj.name}`}
                          className="p-1.5 rounded-md border transition-colors cursor-pointer"
                          style={{
                            borderColor: 'var(--ms-border)',
                            color: 'var(--ms-text-muted)',
                            backgroundColor: 'var(--ms-panel-alt)',
                          }}
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>

                        {menuOpenId === proj.id && (
                          <div
                            className="absolute right-0 mt-1.5 w-40 rounded-lg border shadow-xl py-1 z-20"
                            style={{
                              backgroundColor: 'var(--ms-panel-alt)',
                              borderColor: 'var(--ms-border-strong)',
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => startRename(proj)}
                              className="w-full px-3 py-2 text-left text-xs flex items-center gap-2 hover:bg-white/5 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>Rename</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onDuplicateProject(proj.id);
                                setMenuOpenId(null);
                              }}
                              className="w-full px-3 py-2 text-left text-xs flex items-center gap-2 hover:bg-white/5 cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>Duplicate</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteProject(proj.id);
                                setMenuOpenId(null);
                              }}
                              className="w-full px-3 py-2 text-left text-xs text-rose-400 flex items-center gap-2 hover:bg-white/5 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
