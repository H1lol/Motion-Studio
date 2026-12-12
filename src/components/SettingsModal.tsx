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

const THEMES: { id: StudioTheme; label: string; desc: string }[] = [
  { id: 'motion-dark', label: 'Motion Dark', desc: 'Deep charcoal with violet accent' },
  { id: 'dark', label: 'Dark Slate', desc: 'Neutral cool graphite surfaces' },
  { id: 'light', label: 'Studio Light', desc: 'High-clarity daylight workspace' },
  { id: 'high-contrast', label: 'High Contrast', desc: 'Pure black with crisp borders' },
];

const ACCENTS = [
  { label: 'Motion Violet', value: '#a78bfa' },
  { label: 'Cobalt Blue', value: '#60a5fa' },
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
      className="fixed inset-0 z-50 flex items-center justify-center ms-scrim p-4"
    >
      <div
        className="w-full max-w-2xl rounded-[3px] border shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
        style={{
          backgroundColor: 'var(--ms-panel)',
          borderColor: 'var(--ms-border-strong)',
          color: 'var(--ms-text)',
        }}
      >
        <div
          className="flex items-center justify-between px-5 py-4 border-b"
          style={{ borderColor: 'var(--ms-border)' }}
        >
          <h2 id="settings-title" className="font-display text-[13px] font-semibold">
            Studio Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-1.5 rounded-[2px] hover:bg-white/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-1 min-h-0 flex-col sm:flex-row">
          <nav
            className="sm:w-44 border-b sm:border-b-0 sm:border-r p-2 flex sm:flex-col gap-1 shrink-0 overflow-x-auto"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
          >
            {(
              [
                ['appearance', 'Appearance'],
                ['editor', 'Timeline & Snap'],
                ['plugins', 'Effect Packs'],
                ['about', 'About'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className="px-3 py-2 rounded-[3px] text-left text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                style={{
                  backgroundColor: tab === id ? 'var(--ms-surface)' : 'transparent',
                  color: tab === id ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
                }}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="flex-1 p-3.5 overflow-y-auto flex flex-col gap-5">
            {tab === 'appearance' && (
              <>
                <div>
                  <h3 className="ms-label mb-3" style={{ color: 'var(--ms-text-muted)' }}>
                    Theme Preset
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {THEMES.map((t) => {
                      const active = settings.theme === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => onUpdate({ ...settings, theme: t.id })}
                          className="p-3 rounded-[3px] border text-left cursor-pointer transition-colors"
                          style={{
                            backgroundColor: active ? 'var(--ms-surface)' : 'var(--ms-panel-alt)',
                            borderColor: active ? 'var(--ms-accent)' : 'var(--ms-border)',
                          }}
                        >
                          <div className="text-[12px] font-medium">{t.label}</div>
                          <div className="text-[11px] mt-0.5" style={{ color: 'var(--ms-text-muted)' }}>
                            {t.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <h3 className="ms-label mb-3" style={{ color: 'var(--ms-text-muted)' }}>
                    Accent Color
                  </h3>
                  <div className="flex flex-wrap gap-2.5">
                    {ACCENTS.map((a) => {
                      const active = settings.accentColor === a.value;
                      return (
                        <button
                          key={a.value}
                          type="button"
                          onClick={() => onUpdate({ ...settings, accentColor: a.value })}
                          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[3px] border text-[11px] font-medium cursor-pointer"
                          style={{
                            borderColor: active ? a.value : 'var(--ms-border)',
                            backgroundColor: 'var(--ms-panel-alt)',
                          }}
                        >
                          <span
                            className="w-3 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: a.value }}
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
              <div className="flex flex-col gap-3">
                <label className="flex items-center justify-between p-3 rounded-[3px] border cursor-pointer" style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}>
                  <div>
                    <div className="text-[12px] font-medium">Default Timeline Snapping</div>
                    <div className="text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
                      Snap playhead and clips to markers and frame boundaries
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.defaultSnap}
                    onChange={(e) => onUpdate({ ...settings, defaultSnap: e.target.checked })}
                    className="w-4 h-4 accent-violet-500"
                  />
                </label>

                <label className="flex items-center justify-between p-3 rounded-[3px] border cursor-pointer" style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}>
                  <div>
                    <div className="text-[12px] font-medium">Show Broadcast Safe Areas</div>
                    <div className="text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
                      Overlay 90% action and 80% title safe guides in viewer
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.showSafeAreas}
                    onChange={(e) => onUpdate({ ...settings, showSafeAreas: e.target.checked })}
                    className="w-4 h-4 accent-violet-500"
                  />
                </label>

                <label className="flex items-center justify-between p-3 rounded-[3px] border cursor-pointer" style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}>
                  <div>
                    <div className="text-[12px] font-medium">Local Browser Autosave</div>
                    <div className="text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
                      Persist project edits and layer keyframes automatically
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.autosaveEnabled}
                    onChange={(e) => onUpdate({ ...settings, autosaveEnabled: e.target.checked })}
                    className="w-4 h-4 accent-violet-500"
                  />
                </label>

                <div className="p-3 rounded-[3px] border flex flex-col gap-2" style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[12px] font-medium">Hotkey Keymap Preset</div>
                      <div className="text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
                        Switch between Studio, After Effects, Nuke, or Blender navigation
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
                      className="px-2.5 py-1.5 rounded-[2px] border text-[11px]"
                      style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
                    >
                      <option value="default">MotionStudio Default</option>
                      <option value="after-effects">After Effects</option>
                      <option value="nuke">Nuke Node</option>
                      <option value="blender">Blender 3D</option>
                    </select>
                  </div>
                  <div className="text-[11px] font-mono pt-1" style={{ color: 'var(--ms-text-dim)' }}>
                    Space Play/Pause · Ctrl/Cmd+K Command Palette · S Split Clip · M Marker · Ctrl/Cmd+Z Undo · ? All Shortcuts
                  </div>
                </div>
              </div>
            )}

            {tab === 'plugins' && (
              <div className="flex flex-col gap-2.5">
                <p className="text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
                  Built-in offline effects and community packs from H1lol/ms-effects catalog.
                </p>
                {EFFECTS_CATALOG.filter((fx) => !fx.builtin).map((fx) => {
                  const installed = settings.installedPackIds.includes(fx.id);
                  return (
                    <div
                      key={fx.id}
                      className="flex items-center justify-between p-3 rounded-[3px] border"
                      style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
                    >
                      <div>
                        <div className="text-[12px] font-medium">{fx.name}</div>
                        <div className="text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
                          {fx.category} · {fx.packName}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => togglePack(fx.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] text-[11px] font-medium border cursor-pointer"
                        style={{
                          borderColor: installed ? 'var(--ms-accent)' : 'var(--ms-border)',
                          color: installed ? 'var(--ms-accent)' : 'var(--ms-text)',
                        }}
                      >
                        {installed ? <Check className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                        <span>{installed ? 'Installed' : 'Install Pack'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {tab === 'about' && (
              <div className="flex items-start gap-4">
                <img
                  src="/branding/ic_motion_studio_logo.png"
                  alt="MotionStudio mark"
                  className="w-14 h-14 rounded-[3px] shrink-0"
                />
                <div className="text-[12px] leading-relaxed">
                  <div className="font-display font-bold text-[13px]">MotionStudio 2026.0.0-alpha</div>
                  <p className="mt-1" style={{ color: 'var(--ms-text-muted)' }}>
                    Open-source non-linear video editing, keyframe motion graphics, node compositing, and 3D stage workspace.
                  </p>
                  <p className="mt-2 text-[11px] font-mono" style={{ color: 'var(--ms-text-dim)' }}>
                    License: GPL-3.0 · Web Studio Runtime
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
