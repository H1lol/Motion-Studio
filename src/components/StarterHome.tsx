import React, { useRef, useState } from 'react';
import {
  Copy,
  Download,
  Film,
  FolderOpen,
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

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{
        backgroundColor: 'var(--ms-bg)',
        color: 'var(--ms-text)',
        minHeight: '100dvh',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      {/* Top Bar Contract: Brand wordmark — clean spacing — Settings action */}
      <header
        className="flex items-center justify-between gap-8 px-4 min-h-11 border-b shrink-0"
        style={{
          backgroundColor: 'var(--ms-panel)',
          borderColor: 'var(--ms-border)',
          paddingTop: 'env(safe-area-inset-top)',
        }}
      >
        <div className="flex items-center gap-3 shrink-0">
          <img
            src="/branding/ic_motion_studio_logo.png"
            alt="MotionStudio logo"
            className="w-6 h-6 rounded-[2px] object-cover shrink-0"
          />
          <span className="font-display text-[13px] font-bold tracking-tight whitespace-nowrap">
            MotionStudio
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Open Settings"
          className="ms-btn"
        >
          <Settings className="w-3.5 h-3.5" />
          <span>Settings</span>
        </button>
      </header>

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 py-5 flex flex-col gap-4">
        {/* Primary Hero Actions */}
        <section className="flex flex-col gap-3 pb-4 border-b" style={{ borderColor: 'var(--ms-border)' }}>
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="max-w-xl">
              <h1 className="font-display text-[20px] md:text-[24px] font-bold tracking-tight text-balance">
                Create and composite frame by frame
              </h1>
              <p className="mt-1 text-[11px] md:text-[12px] leading-relaxed" style={{ color: 'var(--ms-text-muted)' }}>
                Multi-layer keyframe timelines, node compositing, color grading scopes, 3D stage transforms, scripting, and direct export in one workspace.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onNewProject}
                className="ms-btn ms-btn--accent h-7 px-2.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Project</span>
              </button>

              <button
                type="button"
                onClick={() => projectFileRef.current?.click()}
                className="ms-btn h-7 px-2.5"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>Open Project</span>
              </button>

              <button
                type="button"
                onClick={() => mediaFileRef.current?.click()}
                className="ms-btn h-7 px-2.5"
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
            <div className="flex flex-col gap-1.5">
              <span className="ms-label">Starter Compositions</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-1.5">
                {STARTER_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => onCreateTemplate(tpl.id)}
                    aria-label={`Create ${tpl.name} composition`}
                    className="flex items-center gap-2.5 p-2 rounded-[2px] border text-left cursor-pointer transition-colors hover:bg-white/5"
                    style={{
                      backgroundColor: 'var(--ms-panel)',
                      borderColor: 'var(--ms-border)',
                    }}
                  >
                    <span
                      className="shrink-0 rounded-[2px] border flex items-center justify-center font-mono text-[9px]"
                      style={{
                        width: 34,
                        height: 34,
                        borderColor: 'var(--ms-border-strong)',
                        backgroundColor: 'var(--ms-panel-alt)',
                        color: 'var(--ms-text-muted)',
                      }}
                    >
                      {tpl.width > tpl.height ? '16:9' : tpl.width === tpl.height ? '1:1' : '9:16'}
                    </span>
                    <span className="min-w-0 flex flex-col">
                      <span className="text-[11px] font-medium truncate">{tpl.name}</span>
                      <span className="text-[10px] truncate" style={{ color: 'var(--ms-text-muted)' }}>
                        {tpl.description}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Recent Projects */}
        <section className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-[13px] font-semibold tracking-tight">
                Recent Projects
              </h2>
              <span className="text-[11px] font-mono tabular-nums" style={{ color: 'var(--ms-text-muted)' }}>
                {projects.length} {projects.length === 1 ? 'project' : 'projects'}
              </span>
            </div>

            <div className="relative w-full sm:w-56">
              <Search className="w-3 h-3 absolute left-2 top-1/2 -translate-y-1/2" style={{ color: 'var(--ms-text-dim)' }} />
              <input
                type="text"
                aria-label="Filter recent projects"
                placeholder="Search projects..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-7 pr-2 h-6 rounded-[2px] border text-[11px] outline-none"
                style={{
                  backgroundColor: 'var(--ms-panel)',
                  borderColor: 'var(--ms-border)',
                }}
              />
            </div>
          </div>

          {projects.length === 0 ? (
            <div
              className="rounded-[3px] border p-12 text-center flex flex-col items-center gap-4"
              style={{
                backgroundColor: 'var(--ms-panel)',
                borderColor: 'var(--ms-border)',
              }}
            >
              <Film className="w-8 h-8" style={{ color: 'var(--ms-text-dim)' }} />
              <div className="max-w-sm">
                <p className="text-[13px] font-medium">No recent projects yet</p>
                <p className="mt-1 text-[12px]" style={{ color: 'var(--ms-text-muted)' }}>
                  Create a blank composition or import media to begin editing.
                </p>
              </div>
              <button
                type="button"
                onClick={onNewProject}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-[3px] text-[12px] font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--ms-accent)',
                  color: 'var(--ms-accent-fg)',
                }}
              >
                <Plus className="w-4 h-4" />
                <span>Create First Project</span>
              </button>
            </div>
          ) : projects.filter(
              (proj) =>
                !searchQuery.trim() ||
                proj.name.toLowerCase().includes(searchQuery.trim().toLowerCase()),
            ).length === 0 ? (
            <div
              className="rounded-[3px] border p-12 text-center flex flex-col items-center gap-3"
              style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
            >
              <Search className="w-7 h-7" style={{ color: 'var(--ms-text-dim)' }} />
              <p className="text-[12px] font-medium">No projects match “{searchQuery.trim()}”</p>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-[11px] font-medium underline cursor-pointer"
                style={{ color: 'var(--ms-accent)' }}
              >
                Clear search
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
              {projects
                .filter((proj) =>
                  !searchQuery.trim() ||
                  proj.name.toLowerCase().includes(searchQuery.trim().toLowerCase()),
                )
                .map((proj) => {
                const isRenaming = renamingId === proj.id;
                const aspectRatio = proj.width / proj.height;
                const previewTitle = proj.layers.find((l) => l.type === 'text')?.text || proj.name;
                return (
                  <article
                    key={proj.id}
                    className="rounded-[3px] border overflow-visible flex flex-col transition-colors"
                    style={{
                      backgroundColor: 'var(--ms-panel)',
                      borderColor: 'var(--ms-border)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => onOpenProject(proj.id)}
                      aria-label={`Open project ${proj.name}`}
                      className="relative h-32 w-full rounded-t-[3px] overflow-hidden flex items-center justify-center p-4 cursor-pointer border-b text-center group"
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
                        <span className="font-display text-[11px] sm:text-[12px] font-semibold tracking-wide text-white truncate">
                          {previewTitle}
                        </span>
                      </div>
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
                          className="mt-1 text-[10px] font-mono tabular-nums leading-tight"
                          style={{ color: 'var(--ms-text-muted)' }}
                        >
                          {proj.width}×{proj.height} · {proj.fps} fps · {formatTimecode(proj.duration, proj.fps)}
                          <br />
                          {proj.layers.length} {proj.layers.length === 1 ? 'layer' : 'layers'} · edited {proj.updatedAt}
                        </p>
                      </div>

                      <div className="relative shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setMenuOpenId(menuOpenId === proj.id ? null : proj.id)
                          }
                          aria-label={`Project options for ${proj.name}`}
                          className="p-1.5 rounded-[2px] border transition-colors cursor-pointer"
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
                            className="absolute right-0 mt-1.5 w-40 rounded-[3px] border shadow-xl py-1 z-20"
                            style={{
                              backgroundColor: 'var(--ms-panel-alt)',
                              borderColor: 'var(--ms-border-strong)',
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => startRename(proj)}
                              className="w-full px-3 py-2 text-left text-[11px] flex items-center gap-2 hover:bg-white/5 cursor-pointer"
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
                              className="w-full px-3 py-2 text-left text-[11px] flex items-center gap-2 hover:bg-white/5 cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>Duplicate</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadProject(proj)}
                              className="w-full px-3 py-2 text-left text-[11px] flex items-center gap-2 hover:bg-white/5 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Download</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteProject(proj.id);
                                setMenuOpenId(null);
                              }}
                              className="w-full px-3 py-2 text-left text-[11px] text-rose-400 flex items-center gap-2 hover:bg-white/5 cursor-pointer"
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
