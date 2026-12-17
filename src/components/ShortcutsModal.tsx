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
      { keys: ['Space'], label: 'Play / pause' },
      { keys: ['J'], label: 'Reverse' },
      { keys: ['K'], label: 'Pause' },
      { keys: ['L'], label: 'Play 2×' },
      { keys: ['Home'], label: 'Start' },
      { keys: ['End'], label: 'End' },
      { keys: ['←', '→'], label: '±1 frame' },
      { keys: ['⇧', '←', '→'], label: '±10 frames' },
    ],
  },
  {
    title: 'Edit',
    items: [
      { keys: ['S'], label: 'Split at playhead' },
      { keys: ['M'], label: 'Add marker' },
      { keys: ['I'], label: 'In point' },
      { keys: ['O'], label: 'Out point' },
      { keys: ['X'], label: 'Clear work area' },
      { keys: ['⌘', 'D'], label: 'Duplicate layer' },
      { keys: ['⌘', 'C'], label: 'Copy layer' },
      { keys: ['⌘', 'V'], label: 'Paste at playhead' },
      { keys: ['Del'], label: 'Delete layer' },
      { keys: ['⌘', 'Z'], label: 'Undo' },
      { keys: ['⌘', '⇧', 'Z'], label: 'Redo' },
      { keys: ['⌘', 'S'], label: 'Save' },
      { keys: ['⌘', 'K'], label: 'Command palette' },
    ],
  },
  {
    title: 'Workspace',
    items: [
      { keys: ['1–9'], label: 'Switch workspace' },
      { keys: ['?'], label: 'This help' },
      { keys: ['Esc'], label: 'Close dialog' },
    ],
  },
  {
    title: 'Timeline',
    items: [
      { keys: ['⌘', 'Wheel'], label: 'Zoom under pointer' },
      { keys: ['Drag'], label: 'Move / trim clip' },
      { keys: ['⌥', '←', '→'], label: 'Nudge 1 frame' },
      { keys: ['N'], label: 'Toggle snap' },
      { keys: ['R-click'], label: 'Clip actions' },
      { keys: ['↑', '↓'], label: 'Audio gain' },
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
      className="fixed inset-0 z-50 flex items-center justify-center p-3 ms-scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="ms-dialog w-full max-w-xl max-h-[86vh] rounded-[2px] border shadow-2xl flex flex-col overflow-hidden"
        style={{
          backgroundColor: 'var(--ms-panel)',
          borderColor: 'var(--ms-border-strong)',
          color: 'var(--ms-text)',
        }}
      >
        <div
          className="ms-dialog-head flex items-center justify-between gap-2 px-3 h-8 border-b shrink-0"
          style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
        >
          <div className="flex items-center gap-1.5">
            <Keyboard className="w-3.5 h-3.5" style={{ color: 'var(--ms-accent)' }} />
            <h2 className="text-[12px] font-semibold">Shortcuts</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="p-0.5 rounded-[2px] hover:bg-white/5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-y-auto p-3 grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3">
          {GROUPS.map((group) => (
            <section key={group.title} className="flex flex-col gap-0.5">
              <h3 className="ms-label mb-0.5">{group.title}</h3>
              {group.items.map((item) => (
                <div
                  key={`${group.title}_${item.label}`}
                  className="flex items-center justify-between gap-2 py-0.5 border-b last:border-b-0"
                  style={{ borderColor: 'var(--ms-border)' }}
                >
                  <span className="text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
                    {item.label}
                  </span>
                  <span className="flex items-center gap-0.5 shrink-0">
                    {item.keys.map((k, idx) => (
                      <kbd
                        key={`${item.label}_${k}_${idx}`}
                        className="px-1 py-0.5 rounded-[2px] border text-[9px] font-mono tabular-nums whitespace-nowrap"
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
          className="px-3 py-1.5 border-t text-[10px] shrink-0"
          style={{ borderColor: 'var(--ms-border)', color: 'var(--ms-text-dim)' }}
        >
          macOS: ⌘ = Command. Shortcuts off while typing in fields.
        </div>
      </div>
    </div>
  );
};
