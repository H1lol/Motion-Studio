import React, { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Download,
  Film,
  FolderOpen,
  Layers,
  MoreVertical,
  Pencil,
  Plus,
  Search,
  Settings,
  Trash2,
  Upload,
} from 'lucide-react';
import type { MotionProject } from '../engine/types';
import { formatTimecode } from '../engine/interpolator';
import { STARTER_TEMPLATES } from '../engine/projectTemplates';

interface StarterHomeProps {
  projects: MotionProject[];
  onOpenProject: (id: string) => void;
  onNewProject: () => void;
  onCreateTemplate?: (templateId: string) => void;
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
  onCreateTemplate,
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
  const [searchQuery, setSearchQuery] = useState('');

  // Close overflow menu on outside click / Escape
  useEffect(() => {
    if (!menuOpenId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpenId(null);
    };
    const onPointer = () => setMenuOpenId(null);
    window.addEventListener('keydown', onKey);
    // Defer so the opening click does not immediately close
    const t = window.setTimeout(() => window.addEventListener('pointerdown', onPointer), 0);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, [menuOpenId]);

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

  const downloadProject = (proj: MotionProject) => {
    const slug = proj.name.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'project';
    const blob = new Blob([JSON.stringify(proj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}.motionproj.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMenuOpenId(null);
  };

  const filtered = projects.filter(
    (proj) =>
      !searchQuery.trim() ||
      proj.name.toLowerCase().includes(searchQuery.trim().toLowerCase()),
  );

  return (
    <div
      className="ms-home-shell ms-studio-v3 ms-studio-home min-h-screen flex flex-col"
      style={{
        backgroundColor: 'var(--ms-bg)',
        color: 'var(--ms-text)',
        minHeight: '100dvh',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      {/* Top chrome — brand + settings */}
      <header
        className="flex items-center justify-between gap-6 px-4 min-h-11 border-b shrink-0"
        style={{
          backgroundColor: 'var(--ms-panel)',
          borderColor: 'var(--ms-border)',
          paddingTop: 'env(safe-area-inset-top)',
        }}
      >
        <div className="flex items-center gap-2.5 shrink-0">
          <img
            src="/branding/ic_motion_studio_logo.png"
            alt=""
            className="w-6 h-6 rounded-[2px] object-cover shrink-0"
          />
          <span className="font-display text-[13px] font-bold tracking-tight whitespace-nowrap">
            MotionStudio
          </span>
          <span
            className="hidden sm:inline text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded-[2px] border"
            style={{
              color: 'var(--ms-text-dim)',
              borderColor: 'var(--ms-border)',
              backgroundColor: 'var(--ms-panel-alt)',
            }}
          >
            NLE
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Open Settings"
          className="ms-btn"
        >
          <Settings className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Settings</span>
        </button>
      </header>

      <main className="ms-home-main flex-1 w-full max-w-[1440px] mx-auto px-4 py-5 flex flex-col gap-5">
        {/* Hero + primary actions */}
        <section
          className="ms-home-hero flex flex-col gap-4 pb-5 border-b"
          style={{ borderColor: 'var(--ms-border)' }}
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="max-w-xl">
              <h1 className="font-display text-[22px] md:text-[26px] font-bold tracking-tight text-balance leading-tight">
                Frame-accurate motion graphics
              </h1>
              <p
                className="mt-1.5 text-[12px] leading-relaxed max-w-md"
                style={{ color: 'var(--ms-text-muted)' }}
              >
                Multi-layer keyframes, node compositing, color scopes, 3D stage,
                scripting, and hardware-accelerated export — one workspace.
              </p>
            </div>

            <div className="ms-home-actions flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onNewProject}
                className="ms-btn ms-btn--accent h-8 px-3"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Project</span>
              </button>

              <button
                type="button"
                onClick={() => projectFileRef.current?.click()}
                className="ms-btn h-8 px-3"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>Open</span>
              </button>

              <button
                type="button"
                onClick={() => mediaFileRef.current?.click()}
                className="ms-btn h-8 px-3"
              >
                <Upload className="w-3.5 h-3.5" />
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
          </div>

          {onCreateTemplate && (
            <div className="flex flex-col gap-2">
              <span className="ms-label">Starter compositions</span>
              <div className="ms-template-grid grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2">
                {STARTER_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => onCreateTemplate(tpl.id)}
                    aria-label={`Create ${tpl.name} composition`}
                    className="group flex items-center gap-2.5 p-2.5 rounded-[3px] border text-left cursor-pointer transition-colors"
                    style={{
                      backgroundColor: 'var(--ms-panel)',
                      borderColor: 'var(--ms-border)',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.borderColor = 'var(--ms-border-strong)';
                      e.currentTarget.style.backgroundColor = 'var(--ms-panel-alt)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.borderColor = 'var(--ms-border)';
                      e.currentTarget.style.backgroundColor = 'var(--ms-panel)';
                    }}
                  >
                    <span
                      className="shrink-0 rounded-[2px] border flex items-center justify-center font-mono text-[9px] tabular-nums"
                      style={{
                        width: 36,
                        height: 36,
                        borderColor: 'var(--ms-border-strong)',
                        backgroundColor: 'var(--ms-surface)',
                        color: 'var(--ms-text-muted)',
                      }}
                    >
                      {tpl.width > tpl.height ? '16:9' : tpl.width === tpl.height ? '1:1' : '9:16'}
                    </span>
                    <span className="min-w-0 flex flex-col gap-0.5">
                      <span className="text-[12px] font-medium truncate">{tpl.name}</span>
                      <span
                        className="text-[10px] truncate leading-snug"
                        style={{ color: 'var(--ms-text-muted)' }}
                      >
                        {tpl.description}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Recent projects */}
        <section className="ms-recent-projects flex flex-col gap-3 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <h2 className="font-display text-[13px] font-semibold tracking-tight">
                Recent Projects
              </h2>
              <span
                className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-[2px]"
                style={{
                  color: 'var(--ms-text-muted)',
                  backgroundColor: 'var(--ms-panel-alt)',
                }}
              >
                {projects.length}
              </span>
            </div>

            <div className="relative w-full sm:w-60">
              <Search
                className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: 'var(--ms-text-dim)' }}
              />
              <input
                type="text"
                aria-label="Filter recent projects"
                placeholder="Search projects…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-2.5 h-7 rounded-[3px] border text-[12px] outline-none transition-colors"
                style={{
                  backgroundColor: 'var(--ms-panel)',
                  borderColor: 'var(--ms-border)',
                  color: 'var(--ms-text)',
                }}
                onFocus={(e) => {
                  e.currentTarget.style.borderColor = 'var(--ms-accent)';
                }}
                onBlur={(e) => {
                  e.currentTarget.style.borderColor = 'var(--ms-border)';
                }}
              />
            </div>
          </div>

          {projects.length === 0 ? (
            <div
              className="rounded-[4px] border flex-1 flex flex-col items-center justify-center gap-5 py-16 px-6 text-center"
              style={{
                backgroundColor: 'var(--ms-panel)',
                borderColor: 'var(--ms-border)',
                minHeight: 280,
              }}
            >
              <div
                className="w-14 h-14 rounded-[4px] border flex items-center justify-center"
                style={{
                  borderColor: 'var(--ms-border-strong)',
                  backgroundColor: 'var(--ms-panel-alt)',
                }}
              >
                <Film className="w-7 h-7" style={{ color: 'var(--ms-text-dim)' }} />
              </div>
              <div className="max-w-sm">
                <p className="text-[14px] font-semibold tracking-tight">No projects yet</p>
                <p className="mt-1.5 text-[12px] leading-relaxed" style={{ color: 'var(--ms-text-muted)' }}>
                  Create a blank composition, pick a starter template, or import media to begin.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={onNewProject}
                  className="ms-btn ms-btn--accent h-8 px-4"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create Project</span>
                </button>
                <button
                  type="button"
                  onClick={() => mediaFileRef.current?.click()}
                  className="ms-btn h-8 px-4"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import Media</span>
                </button>
              </div>
            </div>
          ) : filtered.length === 0 ? (
            <div
              className="rounded-[4px] border py-14 px-6 text-center flex flex-col items-center gap-3"
              style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
            >
              <Search className="w-6 h-6" style={{ color: 'var(--ms-text-dim)' }} />
              <p className="text-[13px] font-medium">
                No projects match “{searchQuery.trim()}”
              </p>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-[12px] font-medium cursor-pointer"
                style={{ color: 'var(--ms-accent)' }}
              >
                Clear search
              </button>
            </div>
          ) : (
            <div className="ms-project-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {filtered.map((proj) => {
                const isRenaming = renamingId === proj.id;
                const aspectRatio = proj.width / proj.height;
                const previewTitle =
                  proj.layers.find((l) => l.type === 'text')?.text || proj.name;
                return (
                  <article
                    key={proj.id}
                    className="ms-project-card rounded-[4px] border overflow-visible flex flex-col transition-colors group/card"
                    style={{
                      backgroundColor: 'var(--ms-panel)',
                      borderColor: 'var(--ms-border)',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.borderColor = 'var(--ms-border-strong)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.borderColor = 'var(--ms-border)';
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => onOpenProject(proj.id)}
                      aria-label={`Open project ${proj.name}`}
                      className="ms-project-art relative h-36 w-full rounded-t-[3px] overflow-hidden flex items-center justify-center p-4 cursor-pointer border-b text-center"
                      style={{
                        backgroundColor: proj.backgroundColor || '#0c0c12',
                        borderColor: 'var(--ms-border)',
                      }}
                    >
                      {/* Subtle grid / depth */}
                      <div
                        className="absolute inset-0 opacity-30 pointer-events-none"
                        style={{
                          backgroundImage:
                            'linear-gradient(rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.03) 1px, transparent 1px)',
                          backgroundSize: '24px 24px',
                        }}
                      />
                      <div
                        className="relative border flex items-center justify-center px-3 py-2.5 transition-transform duration-200 group-hover/card:scale-[1.03]"
                        style={{
                          width: aspectRatio >= 1 ? '88%' : '64%',
                          height: aspectRatio >= 1 ? '72%' : '88%',
                          borderColor: 'rgba(139, 124, 246, 0.4)',
                          background:
                            'linear-gradient(145deg, rgba(139,124,246,0.18), rgba(10,10,16,0.78))',
                          boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
                        }}
                      >
                        <span className="font-display text-[11px] sm:text-[12px] font-semibold tracking-wide text-white truncate max-w-full">
                          {previewTitle}
                        </span>
                      </div>
                      <span
                        className="absolute bottom-2 right-2 text-[9px] font-mono tabular-nums px-1.5 py-0.5 rounded-[2px]"
                        style={{
                          backgroundColor: 'rgba(0,0,0,0.55)',
                          color: 'rgba(255,255,255,0.75)',
                        }}
                      >
                        {proj.width}×{proj.height}
                      </span>
                    </button>

                    <div className="p-2.5 flex items-start justify-between gap-2">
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
                              className="w-full px-2 py-1 text-[12px] font-semibold rounded-[2px] border outline-none"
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
                            className="text-left text-[12px] font-semibold truncate block w-full hover:underline cursor-pointer"
                          >
                            {proj.name}
                          </button>
                        )}
                        <p
                          className="mt-1 text-[10px] font-mono tabular-nums leading-tight flex items-center gap-1.5 flex-wrap"
                          style={{ color: 'var(--ms-text-muted)' }}
                        >
                          <span>
                            {proj.fps} fps · {formatTimecode(proj.duration, proj.fps)}
                          </span>
                          <span style={{ color: 'var(--ms-text-dim)' }}>·</span>
                          <span className="inline-flex items-center gap-0.5">
                            <Layers className="w-2.5 h-2.5" />
                            {proj.layers.length}
                          </span>
                        </p>
                        <p
                          className="mt-0.5 text-[10px]"
                          style={{ color: 'var(--ms-text-dim)' }}
                        >
                          Edited {proj.updatedAt}
                        </p>
                      </div>

                      <div className="relative shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setMenuOpenId(menuOpenId === proj.id ? null : proj.id);
                          }}
                          aria-label={`Project options for ${proj.name}`}
                          aria-expanded={menuOpenId === proj.id}
                          className="ms-card-menu p-1.5 rounded-[2px] border transition-colors cursor-pointer"
                          style={{
                            borderColor: 'var(--ms-border)',
                            color: 'var(--ms-text-muted)',
                            backgroundColor: 'var(--ms-panel-alt)',
                          }}
                        >
                          <MoreVertical className="w-3.5 h-3.5" />
                        </button>

                        {menuOpenId === proj.id && (
                          <div
                            role="menu"
                            className="ms-add-menu absolute right-0 mt-1.5 w-40 rounded-[3px] border shadow-xl py-1 z-30"
                            style={{
                              backgroundColor: 'var(--ms-panel-alt)',
                              borderColor: 'var(--ms-border-strong)',
                              boxShadow: '0 12px 32px rgba(0,0,0,0.45)',
                            }}
                            onPointerDown={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => startRename(proj)}
                              className="ms-add-menu-item w-full px-3 py-2 text-left text-[11px] flex items-center gap-2 hover:bg-white/5 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>Rename</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                onDuplicateProject(proj.id);
                                setMenuOpenId(null);
                              }}
                              className="ms-add-menu-item w-full px-3 py-2 text-left text-[11px] flex items-center gap-2 hover:bg-white/5 cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>Duplicate</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => downloadProject(proj)}
                              className="ms-add-menu-item w-full px-3 py-2 text-left text-[11px] flex items-center gap-2 hover:bg-white/5 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Download</span>
                            </button>
                            <div
                              className="my-1 border-t"
                              style={{ borderColor: 'var(--ms-border)' }}
                            />
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                onDeleteProject(proj.id);
                                setMenuOpenId(null);
                              }}
                              className="ms-add-menu-item w-full px-3 py-2 text-left text-[11px] text-rose-400 flex items-center gap-2 hover:bg-white/5 cursor-pointer"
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
