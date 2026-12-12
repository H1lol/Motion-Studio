import React, { useEffect, useState } from 'react';
import { Command, Search, X } from 'lucide-react';

export interface PaletteCommand {
  id: string;
  label: string;
  category: string;
  shortcut?: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  commands: PaletteCommand[];
  onClose: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  commands,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
    }
  }, [open]);

  if (!open) return null;

  const filtered = commands.filter((cmd) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return cmd.label.toLowerCase().includes(q) || cmd.category.toLowerCase().includes(q);
  });

  const safeIdx = Math.min(activeIdx, Math.max(0, filtered.length - 1));

  const execute = (cmd: PaletteCommand | undefined) => {
    if (!cmd) return;
    cmd.run();
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
      className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4 ms-scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-lg rounded-[3px] border shadow-2xl overflow-hidden flex flex-col"
        style={{
          backgroundColor: 'var(--ms-panel)',
          borderColor: 'var(--ms-border-strong)',
          color: 'var(--ms-text)',
        }}
      >
        <div
          className="flex items-center gap-2.5 px-3.5 h-12 border-b"
          style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
        >
          <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--ms-accent)' }} />
          <input
            autoFocus
            type="text"
            aria-label="Search commands"
            placeholder="Type a command, workspace, or layer action..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                execute(filtered[safeIdx]);
              }
            }}
            className="flex-1 bg-transparent text-[12px] outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="p-1 rounded-[2px] hover:bg-white/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-1.5 flex flex-col gap-0.5">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-[11px]" style={{ color: 'var(--ms-text-dim)' }}>
              No matching commands found.
            </div>
          ) : (
            filtered.map((cmd, idx) => {
              const active = idx === safeIdx;
              return (
                <button
                  key={cmd.id}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => execute(cmd)}
                  className="w-full px-3 py-2 rounded-[3px] text-left flex items-center justify-between gap-3 text-[11px] cursor-pointer transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--ms-surface)' : 'transparent',
                    color: active ? 'var(--ms-text)' : 'var(--ms-text-muted)',
                  }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Command className="w-3.5 h-3.5 shrink-0" style={{ color: active ? 'var(--ms-accent)' : 'var(--ms-text-dim)' }} />
                    <span className="font-medium truncate" style={{ color: 'var(--ms-text)' }}>
                      {cmd.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px]" style={{ color: 'var(--ms-text-dim)' }}>
                      {cmd.category}
                    </span>
                    {cmd.shortcut && (
                      <kbd
                        className="px-1.5 py-0.5 rounded-[2px] border text-[10px] font-mono tabular-nums"
                        style={{
                          borderColor: 'var(--ms-border)',
                          backgroundColor: 'var(--ms-panel-alt)',
                          color: 'var(--ms-text-muted)',
                        }}
                      >
                        {cmd.shortcut}
                      </kbd>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
