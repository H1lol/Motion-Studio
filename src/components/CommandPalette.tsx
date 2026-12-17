import React, { useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';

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

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (cmd) =>
        cmd.label.toLowerCase().includes(q) ||
        cmd.category.toLowerCase().includes(q) ||
        (cmd.shortcut ?? '').toLowerCase().includes(q),
    );
  }, [commands, query]);

  const grouped = useMemo(() => {
    const map = new Map<string, PaletteCommand[]>();
    for (const cmd of filtered) {
      const list = map.get(cmd.category) ?? [];
      list.push(cmd);
      map.set(cmd.category, list);
    }
    return Array.from(map.entries());
  }, [filtered]);

  if (!open) return null;

  const flat = filtered;
  const safeIdx = Math.min(activeIdx, Math.max(0, flat.length - 1));

  const execute = (cmd: PaletteCommand | undefined) => {
    if (!cmd) return;
    cmd.run();
    onClose();
  };

  let runningIdx = -1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 px-3 ms-scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="ms-dialog ms-dialog--palette w-full max-w-md rounded-[2px] border shadow-2xl overflow-hidden flex flex-col"
        style={{
          backgroundColor: 'var(--ms-panel)',
          borderColor: 'var(--ms-border-strong)',
          color: 'var(--ms-text)',
        }}
      >
        <div
          className="ms-dialog-head flex items-center gap-2 px-3 h-9 border-b"
          style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
        >
          <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ms-text-dim)' }} />
          <input
            autoFocus
            type="text"
            aria-label="Search commands"
            placeholder="Command, workspace, layer…"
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
                setActiveIdx((i) => Math.min(flat.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                execute(flat[safeIdx]);
              }
            }}
            className="flex-1 bg-transparent text-[12px] outline-none"
          />
          <kbd
            className="hidden sm:inline px-1 py-0.5 rounded-[2px] border text-[9px] font-mono"
            style={{
              borderColor: 'var(--ms-border)',
              color: 'var(--ms-text-dim)',
            }}
          >
            esc
          </kbd>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="p-0.5 rounded-[2px] hover:bg-white/5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="ms-palette-list max-h-72 overflow-y-auto py-1 flex flex-col">
          {flat.length === 0 ? (
            <div className="py-6 text-center text-[11px]" style={{ color: 'var(--ms-text-dim)' }}>
              No matches
            </div>
          ) : (
            grouped.map(([category, cmds]) => (
              <div key={category}>
                <div
                  className="ms-palette-cat px-3 pt-2 pb-0.5 ms-label"
                  style={{ color: 'var(--ms-text-dim)' }}
                >
                  {category}
                </div>
                {cmds.map((cmd) => {
                  runningIdx += 1;
                  const idx = runningIdx;
                  const active = idx === safeIdx;
                  return (
                    <button
                      key={cmd.id}
                      type="button"
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => execute(cmd)}
                      className="ms-palette-item w-full px-3 py-1.5 text-left flex items-center justify-between gap-2 text-[11px] cursor-pointer"
                      style={{
                        backgroundColor: active ? 'var(--ms-surface)' : 'transparent',
                        color: active ? 'var(--ms-text)' : 'var(--ms-text-muted)',
                      }}
                    >
                      <span
                        className="font-medium truncate"
                        style={{ color: active ? 'var(--ms-text)' : 'var(--ms-text)' }}
                      >
                        {cmd.label}
                      </span>
                      {cmd.shortcut && (
                        <kbd
                          className="px-1 py-0.5 rounded-[2px] border text-[9px] font-mono tabular-nums shrink-0"
                          style={{
                            borderColor: 'var(--ms-border)',
                            backgroundColor: 'var(--ms-panel-alt)',
                            color: 'var(--ms-text-dim)',
                          }}
                        >
                          {cmd.shortcut}
                        </kbd>
                      )}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
