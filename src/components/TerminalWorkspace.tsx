import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, CornerDownLeft, Trash2 } from 'lucide-react';
import { executeNativeCommand } from '../engine/nativeClient';

type EntryKind = 'command' | 'output' | 'error' | 'system';
interface TerminalEntry {
  id: number;
  kind: EntryKind;
  text: string;
}

export const TerminalWorkspace: React.FC = () => {
  const [command, setCommand] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [entries, setEntries] = useState<TerminalEntry[]>([
    { id: 1, kind: 'system', text: 'Motion Studio editor console' },
    { id: 2, kind: 'system', text: 'This console edits the open project. It is not an Android or Linux shell.' },
    { id: 3, kind: 'system', text: "Type 'help' to see available commands." },
  ]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const sequence = useRef(4);
  const outputRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const pane = outputRef.current;
    if (pane) pane.scrollTop = pane.scrollHeight;
  }, [entries, busy]);

  const append = (kind: EntryKind, text: string) => {
    const lines = text.split('\n');
    setEntries((current) => [
      ...current,
      ...lines.map((line) => ({ id: sequence.current++, kind, text: line })),
    ]);
  };

  const run = async (raw: string) => {
    const value = raw.trim();
    if (!value || busy) return;
    setNotice(null);
    setCommand('');
    setHistory((current) => [...current.filter((item) => item !== value), value].slice(-60));
    setHistoryIndex(-1);
    append('command', value);

    if (value.toLowerCase() === 'clear') {
      setEntries([]);
      return;
    }

    setBusy(true);
    try {
      const result = await executeNativeCommand(value);
      if (result.ok) append('output', result.output || 'Command completed.');
      else append('error', result.error || result.output || 'Command failed.');
    } catch (error) {
      append('error', error instanceof Error ? error.message : 'Terminal request failed.');
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run(command);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowUp') {
      if (history.length === 0) return;
      event.preventDefault();
      const next = historyIndex < 0 ? history.length - 1 : Math.max(0, historyIndex - 1);
      setHistoryIndex(next);
      setCommand(history[next]);
    } else if (event.key === 'ArrowDown') {
      if (historyIndex < 0) return;
      event.preventDefault();
      const next = historyIndex + 1;
      if (next >= history.length) {
        setHistoryIndex(-1);
        setCommand('');
      } else {
        setHistoryIndex(next);
        setCommand(history[next]);
      }
    } else if (event.key === 'Escape') {
      setCommand('');
      setHistoryIndex(-1);
    }
  };

  return (
    <section
      className="flex-1 min-h-0 flex flex-col p-2 sm:p-3 gap-2"
      style={{ backgroundColor: 'var(--ms-viewer-bg)', color: 'var(--ms-text)' }}
      aria-label="Motion Studio command terminal"
    >
      <div className="flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold tracking-wide">COMMAND CONSOLE</div>
          <div className="text-[10px] font-mono" style={{ color: 'var(--ms-text-dim)' }}>
            EDITOR COMMANDS · PROJECT-SCOPED · NO SYSTEM SHELL
          </div>
        </div>
        <button
          type="button"
          onClick={() => setEntries([])}
          aria-label="Clear terminal output"
          className="ms-btn h-7 px-2 shrink-0"
        >
          <Trash2 className="w-3 h-3" />
          <span className="text-[10px]">Clear</span>
        </button>
      </div>

      <div
        ref={outputRef}
        role="log"
        aria-live="polite"
        aria-label="Terminal output"
        className="flex-1 min-h-0 overflow-auto rounded-[4px] border p-3 font-mono text-[11px] leading-relaxed"
        style={{
          backgroundColor: 'var(--ms-bg)',
          borderColor: 'var(--ms-border)',
          color: 'var(--ms-text-muted)',
        }}
      >
        {entries.map((entry) => (
          <div key={entry.id} className="flex gap-2 min-h-[18px] break-words whitespace-pre-wrap">
            <span
              className="shrink-0 select-none"
              style={{
                color: entry.kind === 'command'
                  ? 'var(--ms-accent)'
                  : entry.kind === 'error'
                    ? '#fb7185'
                    : entry.kind === 'system'
                      ? 'var(--ms-text-dim)'
                      : '#86efac',
              }}
            >
              {entry.kind === 'command' ? 'MS ›' : entry.kind === 'error' ? 'ERR' : '·'}
            </span>
            <span className="min-w-0">{entry.text || ' '}</span>
          </div>
        ))}
        {busy && (
          <div className="mt-1 flex items-center gap-2" style={{ color: 'var(--ms-accent)' }}>
            <span className="animate-pulse">●</span>
            <span>Executing editor command…</span>
          </div>
        )}
      </div>

      {notice && (
        <div role="status" className="text-[10px]" style={{ color: '#fbbf24' }}>{notice}</div>
      )}

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 rounded-[4px] border p-2 shrink-0"
        style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
      >
        <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--ms-accent)' }} />
        <input
          ref={inputRef}
          aria-label="Enter Motion Studio command"
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={4096}
          value={command}
          onChange={(event) => setCommand(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="help  ·  project info  ·  timeline list"
          className="min-w-0 flex-1 bg-transparent outline-none font-mono text-[12px]"
          style={{ color: 'var(--ms-text)' }}
          disabled={busy}
        />
        <button
          type="submit"
          disabled={busy || !command.trim()}
          aria-label="Run command"
          className="ms-btn ms-btn--accent h-8 px-2 disabled:opacity-40"
        >
          <CornerDownLeft className="w-3.5 h-3.5" />
          <span className="text-[10px]">Run</span>
        </button>
      </form>
      <div className="text-[9px] font-mono shrink-0" style={{ color: 'var(--ms-text-dim)' }}>
        ↑ / ↓ command history · Enter to execute · clear output with the Clear button
      </div>
    </section>
  );
};
