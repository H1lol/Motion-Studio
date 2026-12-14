import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronRight,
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

type HomeSection = 'projects' | 'templates';

function getProjectRatioLabel(project: MotionProject): string {
  if (!Number.isFinite(project.width) || !Number.isFinite(project.height) || project.height <= 0) {
    return 'Custom';
  }
  const ratio = project.width / project.height;
  if (Math.abs(ratio - 16 / 9) < 0.04) return '16:9';
  if (Math.abs(ratio - 9 / 16) < 0.04) return '9:16';
  if (Math.abs(ratio - 1) < 0.04) return '1:1';
  if (Math.abs(ratio - 4 / 5) < 0.04) return '4:5';
  return 'Custom';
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
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const [section, setSection] = useState<HomeSection>('projects');
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<MotionProject | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (!menuOpenId && !deleteCandidate) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMenuOpenId(null);
      setDeleteCandidate(null);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (menuContainerRef.current?.contains(event.target as Node)) return;
      setMenuOpenId(null);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [menuOpenId, deleteCandidate]);

  const startRename = (project: MotionProject) => {
    setRenamingId(project.id);
    setRenameValue(project.name);
    setMenuOpenId(null);
  };

  const commitRename = (id: string) => {
    const nextName = renameValue.trim();
    if (nextName) onRenameProject(id, nextName);
    setRenamingId(null);
  };

  const downloadProject = (project: MotionProject) => {
    const slug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'project';
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${slug}.motionproj.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    // Let the browser finish consuming the blob URL before releasing it.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMenuOpenId(null);
  };

  const filteredProjects = projects.filter((project) =>
    !searchQuery.trim() ||
    project.name.toLowerCase().includes(searchQuery.trim().toLowerCase()),
  );

  const confirmDelete = () => {
    if (!deleteCandidate) return;
    onDeleteProject(deleteCandidate.id);
    setDeleteCandidate(null);
  };

  return (
    <div className="ms-home-shell ms-hub-shell flex min-h-screen flex-col">
      <header className="ms-hub-header flex shrink-0 items-center justify-between gap-3 border-b px-4">
        <div className="ms-hub-brand flex min-w-0 items-center gap-3">
          <img
            src="/branding/ic_motion_studio_logo.png"
            alt="Motion Studio"
            className="h-8 w-8 shrink-0 rounded-lg object-cover"
          />
          <div className="min-w-0">
            <div className="font-display text-[13px] font-bold tracking-[0.12em]">MOTION STUDIO</div>
            <div className="text-[10px] tracking-wide" style={{ color: 'var(--ms-text-dim)' }}>
              MOBILE CREATIVE WORKSPACE
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Open settings"
          className="ms-hub-icon-button"
        >
          <Settings className="h-5 w-5" />
        </button>
      </header>

      <main className="ms-hub-main mx-auto flex w-full flex-1 flex-col">
        <section className="ms-hub-intro">
          <div className="min-w-0">
            <p className="ms-hub-eyebrow">YOUR CREATIVE SPACE</p>
            <h1 className="font-display">What are we making?</h1>
            <p className="ms-hub-subtitle">Pick up where you left off or start something new.</p>
          </div>

          <div className="ms-hub-primary-actions">
            <button type="button" onClick={onNewProject} className="ms-hub-action ms-hub-action-primary">
              <Plus className="h-5 w-5" />
              <span>New project</span>
            </button>
            <button
              type="button"
              onClick={() => projectFileRef.current?.click()}
              className="ms-hub-action"
            >
              <FolderOpen className="h-4 w-4" />
              <span>Open project</span>
            </button>
            <button
              type="button"
              onClick={() => mediaFileRef.current?.click()}
              className="ms-hub-action"
            >
              <Upload className="h-4 w-4" />
              <span>Import media</span>
            </button>
            <input
              ref={projectFileRef}
              type="file"
              accept=".json,.msproj"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) onImportProjectFile(file);
                event.target.value = '';
              }}
            />
            <input
              ref={mediaFileRef}
              type="file"
              accept="image/*,video/*,audio/*"
              multiple
              className="hidden"
              onChange={(event) => {
                if (event.target.files && event.target.files.length > 0) {
                  onImportMediaDirect(event.target.files);
                }
                event.target.value = '';
              }}
            />
          </div>
        </section>

        <nav className="ms-hub-section-nav" aria-label="Project hub sections" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={section === 'projects'}
            className={section === 'projects' ? 'is-active' : ''}
            onClick={() => setSection('projects')}
          >
            Projects <span>{projects.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === 'templates'}
            className={section === 'templates' ? 'is-active' : ''}
            onClick={() => setSection('templates')}
          >
            Templates <span>{STARTER_TEMPLATES.length}</span>
          </button>
        </nav>

        {section === 'projects' ? (
          <section className="ms-hub-content" aria-label="Recent projects">
            <div className="ms-hub-list-heading">
              <div>
                <h2>Recent projects</h2>
                <p>Continue editing your latest work.</p>
              </div>
              <label className="ms-hub-search">
                <Search className="h-4 w-4 shrink-0" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Search projects"
                  aria-label="Search projects"
                />
              </label>
            </div>

            {filteredProjects.length === 0 ? (
              <div className="ms-hub-empty">
                <div className="ms-hub-empty-icon">
                  {projects.length === 0 ? <Film className="h-7 w-7" /> : <Search className="h-7 w-7" />}
                </div>
                <h3>{projects.length === 0 ? 'Your next edit starts here' : 'No matching projects'}</h3>
                <p>
                  {projects.length === 0
                    ? 'Create a project, open an existing one, or import footage to get started.'
                    : 'Try another project name or clear your search.'}
                </p>
                {projects.length === 0 ? (
                  <button type="button" onClick={onNewProject} className="ms-hub-action ms-hub-action-primary">
                    <Plus className="h-4 w-4" />
                    <span>Create project</span>
                  </button>
                ) : (
                  <button type="button" onClick={() => setSearchQuery('')} className="ms-hub-action">
                    Clear search
                  </button>
                )}
              </div>
            ) : (
              <div className="ms-hub-project-grid">
                {filteredProjects.map((project) => {
                  const isRenaming = renamingId === project.id;
                  const ratio = project.width > 0 && project.height > 0
                    ? `${project.width} / ${project.height}`
                    : '16 / 9';

                  return (
                    <article key={project.id} className="ms-hub-project-card">
                      <button
                        type="button"
                        onClick={() => onOpenProject(project.id)}
                        className="ms-hub-project-preview"
                        aria-label={`Open project ${project.name}`}
                      >
                        <div className="ms-hub-preview-frame" style={{ aspectRatio: ratio }}>
                          {(() => {
                            const cover = project.media.find((asset) => asset.kind === 'image');
                            return cover ? (
                              <img
                                src={cover.dataUrl}
                                alt=""
                                loading="lazy"
                                decoding="async"
                                className="ms-hub-project-cover"
                              />
                            ) : (
                              <Film className="h-5 w-5" />
                            );
                          })()}
                          <span>{getProjectRatioLabel(project)}</span>
                        </div>
                        <span className="ms-hub-preview-resolution">
                          {project.width}×{project.height}
                        </span>
                      </button>

                      <div className="ms-hub-project-info">
                        <div className="flex min-w-0 items-center gap-2">
                          {isRenaming ? (
                            <form
                              className="min-w-0 flex-1"
                              onSubmit={(event) => {
                                event.preventDefault();
                                commitRename(project.id);
                              }}
                            >
                              <input
                                autoFocus
                                value={renameValue}
                                onChange={(event) => setRenameValue(event.target.value)}
                                onBlur={() => commitRename(project.id)}
                                onKeyDown={(event) => {
                                  if (event.key === 'Escape') {
                                    event.preventDefault();
                                    setRenamingId(null);
                                  }
                                }}
                                aria-label="Project name"
                                className="ms-hub-rename-input"
                              />
                            </form>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onOpenProject(project.id)}
                              className="ms-hub-project-name min-w-0 flex-1 text-left"
                              title={project.name}
                            >
                              {project.name}
                            </button>
                          )}

                          <div
                            ref={menuOpenId === project.id ? menuContainerRef : null}
                            className="ms-hub-project-menu"
                          >
                            <button
                              type="button"
                              onClick={() => setMenuOpenId(menuOpenId === project.id ? null : project.id)}
                              aria-label={`Project options for ${project.name}`}
                              aria-expanded={menuOpenId === project.id}
                              className="ms-hub-icon-button ms-hub-more-button"
                            >
                              <MoreVertical className="h-4 w-4" />
                            </button>

                            {menuOpenId === project.id && (
                              <div role="menu" className="ms-hub-menu">
                                <button type="button" role="menuitem" onClick={() => startRename(project)}>
                                  <Pencil className="h-4 w-4" />
                                  <span>Rename</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    onDuplicateProject(project.id);
                                    setMenuOpenId(null);
                                  }}
                                >
                                  <Copy className="h-4 w-4" />
                                  <span>Duplicate</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => downloadProject(project)}
                                >
                                  <Download className="h-4 w-4" />
                                  <span>Download project</span>
                                </button>
                                <div className="ms-hub-menu-divider" />
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="is-destructive"
                                  onClick={() => {
                                    setDeleteCandidate(project);
                                    setMenuOpenId(null);
                                  }}
                                >
                                  <Trash2 className="h-4 w-4" />
                                  <span>Delete project</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        <p className="ms-hub-project-meta">
                          <span>{project.fps} fps</span>
                          <span>·</span>
                          <span>{formatTimecode(project.duration, project.fps)}</span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1">
                            <Layers className="h-3 w-3" />
                            {project.layers.length}
                          </span>
                        </p>
                        <p className="ms-hub-project-updated">Edited {project.updatedAt}</p>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        ) : (
          <section className="ms-hub-content" aria-label="Starter templates">
            <div className="ms-hub-list-heading">
              <div>
                <h2>Start with a template</h2>
                <p>Choose a format, then make it yours.</p>
              </div>
            </div>
            <div className="ms-hub-template-grid">
              {STARTER_TEMPLATES.map((template) => {
                const ratio = template.width > 0 && template.height > 0
                  ? `${template.width} / ${template.height}`
                  : '16 / 9';
                const ratioLabel = template.width > template.height
                  ? 'LANDSCAPE'
                  : template.width === template.height
                    ? 'SQUARE'
                    : 'PORTRAIT';
                return (
                  <button
                    key={template.id}
                    type="button"
                    onClick={() => onCreateTemplate?.(template.id)}
                    className="ms-hub-template-card"
                  >
                    <span className="ms-hub-template-art">
                      <span className="ms-hub-template-frame" style={{ aspectRatio: ratio }}>
                        <span>{ratioLabel}</span>
                      </span>
                    </span>
                    <span className="ms-hub-template-info">
                      <span className="ms-hub-template-name">{template.name}</span>
                      <span className="ms-hub-template-description">{template.description}</span>
                      <span className="ms-hub-template-spec">
                        {template.width}×{template.height}
                        <ChevronRight className="h-3.5 w-3.5" />
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </main>

      {deleteCandidate && (
        <div
          className="ms-hub-dialog-scrim"
          role="presentation"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) setDeleteCandidate(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="ms-delete-project-title"
            className="ms-hub-delete-dialog"
          >
            <div className="ms-hub-delete-symbol">
              <Trash2 className="h-5 w-5" />
            </div>
            <h2 id="ms-delete-project-title">Delete this project?</h2>
            <p>
              “{deleteCandidate.name}” will be removed from this device. Download a copy first if you may need it later.
            </p>
            <div className="ms-hub-dialog-actions">
              <button type="button" onClick={() => setDeleteCandidate(null)} className="ms-hub-action">
                Keep project
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                className="ms-hub-action ms-hub-action-danger"
              >
                Delete project
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
