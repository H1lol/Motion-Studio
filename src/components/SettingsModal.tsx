import React, { useEffect, useState } from 'react';
import { Check, Download, X } from 'lucide-react';
import type { StudioSettings, StudioTheme } from '../engine/types';
import { EFFECTS_CATALOG } from '../engine/effectsCatalog';

interface SettingsModalProps {
  open: boolean;
  settings: StudioSettings;
  onUpdate: (next: StudioSettings) => void;
  onClose: () => void;
}

const THEMES: {
  id: StudioTheme;
  label: string;
  desc: string;
  preview: { bg: string; panel: string; accent: string };
}[] = [
  {
    id: 'motion-dark',
    label: 'Motion Dark',
    desc: 'Graphite NLE chrome',
    preview: { bg: '#090c14', panel: '#1d2940', accent: '#a99aff' },
  },
  {
    id: 'dark',
    label: 'Dark Slate',
    desc: 'Cool neutral panels',
    preview: { bg: '#0f0f12', panel: '#25252b', accent: '#8b7cf6' },
  },
  {
    id: 'light',
    label: 'Studio Light',
    desc: 'Daylight clarity',
    preview: { bg: '#eceef1', panel: '#e3e5eb', accent: '#5b46d6' },
  },
  {
    id: 'high-contrast',
    label: 'High Contrast',
    desc: 'Pure black / crisp',
    preview: { bg: '#000000', panel: '#22222a', accent: '#b9a9ff' },
  },
];

const ACCENTS = [
  { label: 'Violet', value: '#a78bfa' },
  { label: 'Cobalt', value: '#60a5fa' },
  { label: 'Emerald', value: '#34d399' },
  { label: 'Amber', value: '#fbbf24' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  onUpdate,
  onClose,
}) => {
  const [tab, setTab] = useState<'appearance' | 'editor' | 'plugins' | 'about'>('appearance');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const togglePack = (id: string) => {
    const exists = settings.installedPackIds.includes(id);
    const nextIds = exists
      ? settings.installedPackIds.filter((x) => x !== id)
      : [...settings.installedPackIds, id];
    onUpdate({ ...settings, installedPackIds: nextIds });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      className="fixed inset-0 z-50 flex items-center justify-center ms-scrim p-3"
    >
      <div
        className="ms-dialog w-full max-w-xl rounded-[2px] border shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
        style={{
          backgroundColor: 'var(--ms-panel)',
          borderColor: 'var(--ms-border-strong)',
          color: 'var(--ms-text)',
        }}
      >
        <div
          className="ms-dialog-head flex items-center justify-between px-3.5 h-9 border-b shrink-0"
          style={{ borderColor: 'var(--ms-border)' }}
        >
          <h2 id="settings-title" className="font-display text-[12px] font-semibold">
            Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-1 rounded-[2px] hover:bg-white/5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex flex-1 min-h-0 flex-col sm:flex-row">
          <nav
            className="sm:w-36 border-b sm:border-b-0 sm:border-r p-1.5 flex sm:flex-col gap-0.5 shrink-0 overflow-x-auto"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
          >
            {(
              [
                ['appearance', 'Appearance'],
                ['editor', 'Editor'],
                ['plugins', 'Effect Packs'],
                ['about', 'About'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`ms-settings-tab px-2.5 py-1.5 rounded-[2px] text-left text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${tab === id ? 'is-active' : ''}`}
                style={{
                  backgroundColor: tab === id ? 'var(--ms-surface)' : 'transparent',
                  color: tab === id ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
                }}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="flex-1 p-3 overflow-y-auto flex flex-col gap-4">
            {tab === 'appearance' && (
              <>
                <div>
                  <h3 className="ms-label mb-2">Theme</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {THEMES.map((t) => {
                      const active = settings.theme === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => onUpdate({ ...settings, theme: t.id })}
                          className="p-2 rounded-[2px] border text-left cursor-pointer"
                          style={{
                            backgroundColor: active ? 'var(--ms-surface)' : 'var(--ms-panel-alt)',
                            borderColor: active ? 'var(--ms-accent)' : 'var(--ms-border)',
                          }}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[11px] font-medium">{t.label}</div>
                              <div className="text-[10px]" style={{ color: 'var(--ms-text-muted)' }}>
                                {t.desc}
                              </div>
                            </div>
                            <span
                              aria-hidden="true"
                              className="shrink-0 inline-flex items-center gap-1 rounded-[5px] border p-1"
                              style={{
                                backgroundColor: t.preview.bg,
                                borderColor: 'color-mix(in srgb, var(--ms-border-strong) 60%, transparent)',
                              }}
                            >
                              <span
                                className="block rounded-[3px]"
                                style={{
                                  width: 6,
                                  height: 14,
                                  backgroundColor: t.preview.panel,
                                  boxShadow: 'inset 0 0 0 1px rgba(128,128,128,.25)',
                                }}
                              />
                              <span
                                className="block rounded-full"
                                style={{ width: 7, height: 7, backgroundColor: t.preview.accent }}
                              />
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <h3 className="ms-label mb-2">Accent</h3>
                  <div className="flex flex-wrap gap-1.5">
                    {ACCENTS.map((a) => {
                      const active = settings.accentColor === a.value;
                      return (
                        <button
                          key={a.value}
                          type="button"
                          onClick={() => onUpdate({ ...settings, accentColor: a.value })}
                          aria-pressed={active}
                          className={`ms-accent-chip inline-flex items-center gap-1.5 px-2 py-1 rounded-[2px] border text-[11px] font-medium cursor-pointer ${active ? 'is-active' : ''}`}
                          style={{
                            borderColor: active ? a.value : 'var(--ms-border)',
                            backgroundColor: active
                              ? 'color-mix(in srgb, ' + a.value + ' 16%, var(--ms-panel-alt))'
                              : 'var(--ms-panel-alt)',
                          }}
                        >
                          <span
                            className="w-3 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: a.value, boxShadow: 'inset 0 0 0 1px rgba(0,0,0,.18)' }}
                          />
                          <span>{a.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {tab === 'editor' && (
              <div className="flex flex-col gap-2">
                {(
                  [
                    [
                      'defaultSnap',
                      'Timeline Snap',
                      'Snap playhead and clips to markers / frames',
                    ],
                    [
                      'showSafeAreas',
                      'Broadcast Safe Areas',
                      '90% action / 80% title guides in viewer',
                    ],
                    [
                      'autosaveEnabled',
                      'Autosave',
                      'Persist edits to local storage',
                    ],
                  ] as const
                ).map(([key, title, desc]) => (
                  <label
                    key={key}
                    className="flex items-center justify-between p-2.5 rounded-[2px] border cursor-pointer gap-3"
                    style={{
                      borderColor: 'var(--ms-border)',
                      backgroundColor: 'var(--ms-panel-alt)',
                    }}
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium">{title}</div>
                      <div className="text-[10px]" style={{ color: 'var(--ms-text-muted)' }}>
                        {desc}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings[key]}
                      onChange={(e) => onUpdate({ ...settings, [key]: e.target.checked })}
                      className="w-3.5 h-3.5 accent-violet-500 shrink-0"
                    />
                  </label>
                ))}

                <div
                  className="p-2.5 rounded-[2px] border flex flex-col gap-1.5"
                  style={{
                    borderColor: 'var(--ms-border)',
                    backgroundColor: 'var(--ms-panel-alt)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-medium">Hotkey Preset</div>
                      <div className="text-[10px]" style={{ color: 'var(--ms-text-muted)' }}>
                        AE / Nuke / Blender navigation maps
                      </div>
                    </div>
                    <select
                      aria-label="Hotkey preset"
                      value={settings.hotkeyPreset ?? 'default'}
                      onChange={(e) =>
                        onUpdate({
                          ...settings,
                          hotkeyPreset: e.target.value as StudioSettings['hotkeyPreset'],
                        })
                      }
                      className="px-2 py-1 rounded-[2px] border text-[11px]"
                      style={{
                        backgroundColor: 'var(--ms-panel)',
                        borderColor: 'var(--ms-border)',
                      }}
                    >
                      <option value="default">MotionStudio</option>
                      <option value="after-effects">After Effects</option>
                      <option value="nuke">Nuke</option>
                      <option value="blender">Blender</option>
                    </select>
                  </div>
                  <div
                    className="text-[10px] font-mono pt-1 border-t"
                    style={{ borderColor: 'var(--ms-border)', color: 'var(--ms-text-dim)' }}
                  >
                    Space · ⌘K · S split · M marker · ⌘Z · ? shortcuts
                  </div>
                </div>
              </div>
            )}

            {tab === 'plugins' && (
              <div className="flex flex-col gap-1.5">
                <p className="text-[10px]" style={{ color: 'var(--ms-text-muted)' }}>
                  Built-in offline effects + community packs.
                </p>
                {EFFECTS_CATALOG.filter((fx) => !fx.builtin).map((fx) => {
                  const installed = settings.installedPackIds.includes(fx.id);
                  return (
                    <div
                      key={fx.id}
                      className="flex items-center justify-between p-2 rounded-[2px] border gap-2"
                      style={{
                        borderColor: 'var(--ms-border)',
                        backgroundColor: 'var(--ms-panel-alt)',
                      }}
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium truncate">{fx.name}</div>
                        <div className="text-[10px]" style={{ color: 'var(--ms-text-muted)' }}>
                          {fx.category} · {fx.packName}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => togglePack(fx.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-[2px] text-[10px] font-medium border cursor-pointer shrink-0"
                        style={{
                          borderColor: installed ? 'var(--ms-accent)' : 'var(--ms-border)',
                          color: installed ? 'var(--ms-accent)' : 'var(--ms-text)',
                        }}
                      >
                        {installed ? (
                          <Check className="w-3 h-3" />
                        ) : (
                          <Download className="w-3 h-3" />
                        )}
                        <span>{installed ? 'On' : 'Install'}</span>
                      </button>
                    </div>
                  );
                })}
                {EFFECTS_CATALOG.filter((fx) => !fx.builtin).length === 0 && (
                  <p className="text-[11px]" style={{ color: 'var(--ms-text-dim)' }}>
                    All effects are built-in. Community packs appear here when available.
                  </p>
                )}
              </div>
            )}

            {tab === 'about' && (
              <div className="flex items-start gap-3">
                <img
                  src="/branding/ic_motion_studio_logo.png"
                  alt="MotionStudio mark"
                  className="w-12 h-12 rounded-[2px] shrink-0"
                />
                <div className="text-[11px] leading-relaxed">
                  <div className="font-display font-bold text-[12px]">MotionStudio</div>
                  <p className="mt-1" style={{ color: 'var(--ms-text-muted)' }}>
                    Frame-accurate NLE · node compositor · keyframe motion · color · 3D stage ·
                    procedural script — built to compete with desktop compositing stacks.
                  </p>
                  <p
                    className="mt-2 text-[10px] font-mono"
                    style={{ color: 'var(--ms-text-dim)' }}
                  >
                    2026.0 · GPL-3.0 · C++ engine + Web UI
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
