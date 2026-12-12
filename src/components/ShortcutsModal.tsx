import React, { useEffect } from 'react';
import { Keyboard, X } from 'lucide-react';

interface Shortcut {
  keys: string[];
  label: string;
}

interface ShortcutGroup {
  title: string;
  items: Shortcut[];
}

const GROUPS: ShortcutGroup[] = [
  {
    title: 'Playback',
    items: [
      { keys: ['Space'], label: 'Play or pause' },
      { keys: ['J'], label: 'Play in reverse' },
      { keys: ['K'], label: 'Pause' },
      { keys: ['L'], label: 'Play forward at 2x' },
      { keys: ['Home'], label: 'Go to start' },
      { keys: ['End'], label: 'Go to end' },
      { keys: ['←', '→'], label: 'Step one frame' },
      { keys: ['Shift', '←', '→'], label: 'Step ten frames' },
    ],
  },
  {
    title: 'Editing',
    items: [
      { keys: ['S'], label: 'Split selected layer at playhead' },
      { keys: ['M'], label: 'Add marker at playhead' },
      { keys: ['I'], label: 'Set the work area in point' },
      { keys: ['O'], label: 'Set the work area out point' },
      { keys: ['X'], label: 'Clear the work area' },
      { keys: ['Ctrl', 'D'], label: 'Duplicate selected layer' },
      { keys: ['Ctrl', 'C'], label: 'Copy selected layer' },
      { keys: ['Ctrl', 'V'], label: 'Paste layer at playhead' },
      { keys: ['Del'], label: 'Delete selected layer' },
      { keys: ['Ctrl', 'Z'], label: 'Undo' },
      { keys: ['Ctrl', 'Shift', 'Z'], label: 'Redo' },
      { keys: ['Ctrl', 'S'], label: 'Save project' },
      { keys: ['Ctrl', 'K'], label: 'Command palette' },
    ],
  },
  {
    title: 'Workspaces',
    items: [
      { keys: ['1', '…', '9'], label: 'Switch workspace' },
      { keys: ['?'], label: 'Show this help' },
      { keys: ['Esc'], label: 'Close menu or dialog' },
    ],
  },
  {
    title: 'Timeline',
    items: [
      { keys: ['Ctrl', 'Wheel'], label: 'Zoom around the pointer' },
      { keys: ['Drag'], label: 'Move a clip, or trim at its edge' },
      { keys: ['Alt', '←', '→'], label: 'Nudge the selected clip by one frame' },
      { keys: ['N'], label: 'Toggle snapping' },
      { keys: ['Right-click'], label: 'Open clip actions' },
      { keys: ['↑', '↓'], label: 'Adjust audio gain on a focused clip' },
    ],
  },
];

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ open, onClose }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 ms-scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl max-h-[86vh] rounded-[3px] border shadow-2xl flex flex-col overflow-hidden"
        style={{
          backgroundColor: 'var(--ms-panel)',
          borderColor: 'var(--ms-border-strong)',
          color: 'var(--ms-text)',
        }}
      >
        <div
          className="flex items-center justify-between gap-3 px-4 h-11 border-b shrink-0"
          style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
        >
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4" style={{ color: 'var(--ms-accent)' }} />
            <h2 className="text-[13px] font-semibold">Keyboard Shortcuts</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="p-1 rounded-[2px] hover:bg-white/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-5">
          {GROUPS.map((group) => (
            <section key={group.title} className="flex flex-col gap-1.5">
              <h3
                className="text-[10px] font-semibold uppercase tracking-wider"
                style={{ color: 'var(--ms-text-dim)' }}
              >
                {group.title}
              </h3>
              {group.items.map((item) => (
                <div
                  key={`${group.title}_${item.label}`}
                  className="flex items-center justify-between gap-3 py-1 border-b last:border-b-0"
                  style={{ borderColor: 'var(--ms-border)' }}
                >
                  <span className="text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
                    {item.label}
                  </span>
                  <span className="flex items-center gap-1 shrink-0">
                    {item.keys.map((k, idx) => (
                      <kbd
                        key={`${item.label}_${k}_${idx}`}
                        className="px-1.5 py-0.5 rounded-[2px] border text-[10px] font-mono tabular-nums whitespace-nowrap"
                        style={{
                          borderColor: 'var(--ms-border)',
                          backgroundColor: 'var(--ms-panel-alt)',
                          color: 'var(--ms-text)',
                        }}
                      >
                        {k}
                      </kbd>
                    ))}
                  </span>
                </div>
              ))}
            </section>
          ))}
        </div>

        <div
          className="px-4 py-2 border-t text-[10px] shrink-0"
          style={{ borderColor: 'var(--ms-border)', color: 'var(--ms-text-dim)' }}
        >
          On macOS use Command in place of Ctrl. Shortcuts are inactive while you type in a field.
        </div>
      </div>
    </div>
  );
};
