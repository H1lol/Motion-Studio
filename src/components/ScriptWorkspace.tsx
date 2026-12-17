import React, { useState } from 'react';
import { Code2, Play, RotateCcw, Terminal } from 'lucide-react';
import type { MotionProject } from '../engine/types';
import { runStudioScript, SAMPLE_SCRIPTS } from '../engine/scriptingApi';
import { TerminalWorkspace } from './TerminalWorkspace';

interface ScriptWorkspaceProps {
  project: MotionProject;
  onApplyProject: (next: MotionProject) => void;
}

export const ScriptWorkspace: React.FC<ScriptWorkspaceProps> = ({
  project,
  onApplyProject,
}) => {
  const [activeSurface, setActiveSurface] = useState<'script' | 'terminal'>('script');
  const [selectedPresetId, setSelectedPresetId] = useState(SAMPLE_SCRIPTS[0].id);
  const [code, setCode] = useState(SAMPLE_SCRIPTS[0].code);
  const [logs, setLogs] = useState<string[]>([
    'ms runtime ready — ms.addLayer / setExpression / setGrade / addCaption / addEffect',
  ]);
  const [lastError, setLastError] = useState<string | null>(null);

  const handleRun = () => {
    const res = runStudioScript(project, code);
    if (res.ok) {
      setLastError(null);
      setLogs(res.logs.length > 0 ? res.logs : ['ok — 0 log lines']);
      onApplyProject(res.nextProject);
    } else {
      setLastError(res.error || 'Script error');
      setLogs(res.logs);
    }
  };

  return (
    <div
      className="flex-1 min-h-0 flex flex-col"
      style={{ backgroundColor: 'var(--ms-viewer-bg)' }}
    >
      <div
        className="ms-script-head flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-2 py-1 border-b shrink-0"
        style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
      >
        <div className="ms-script-title flex items-center gap-1.5 text-[11px] font-semibold whitespace-nowrap">
          {activeSurface === 'script' ? (
            <Code2 className="w-3.5 h-3.5" style={{ color: 'var(--ms-accent)' }} />
          ) : (
            <Terminal className="w-3.5 h-3.5" style={{ color: 'var(--ms-accent)' }} />
          )}
          <span>{activeSurface === 'script' ? 'Script' : 'Terminal'}</span>
          <span className="font-mono font-normal" style={{ color: 'var(--ms-text-dim)' }}>
            {activeSurface === 'script' ? 'procedural' : 'editor commands'}
          </span>
        </div>

        <div className="ms-script-tools flex items-center gap-1 shrink-0">
          <div role="tablist" aria-label="Script tools" className="flex items-center gap-1 mr-1">
            <button
              type="button"
              role="tab"
              aria-selected={activeSurface === 'script'}
              onClick={() => setActiveSurface('script')}
              className={`ms-btn h-6 px-2 ${activeSurface === 'script' ? 'ms-btn--accent' : ''}`}
            >
              <Code2 className="w-3 h-3" />
              <span>Script</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSurface === 'terminal'}
              onClick={() => setActiveSurface('terminal')}
              className={`ms-btn h-6 px-2 ${activeSurface === 'terminal' ? 'ms-btn--accent' : ''}`}
            >
              <Terminal className="w-3 h-3" />
              <span>Terminal</span>
            </button>
          </div>
          {activeSurface === 'script' && (
            <>
          <select
            aria-label="Script preset"
            value={selectedPresetId}
            onChange={(e) => {
              const preset = SAMPLE_SCRIPTS.find((s) => s.id === e.target.value);
              setSelectedPresetId(e.target.value);
              if (preset) setCode(preset.code);
            }}
            className="px-2 h-6 rounded-[2px] border text-[11px]"
            style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
          >
            {SAMPLE_SCRIPTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              const preset =
                SAMPLE_SCRIPTS.find((s) => s.id === selectedPresetId) ?? SAMPLE_SCRIPTS[0];
              setCode(preset.code);
              setLastError(null);
            }}
            aria-label="Reset script template"
            className="ms-btn h-6 px-1.5"
          >
            <RotateCcw className="w-3 h-3" />
          </button>

          <button
            type="button"
            onClick={handleRun}
            className="ms-btn ms-btn--accent h-6 px-2"
          >
            <Play className="w-3 h-3" />
            <span>Run</span>
          </button>
            </>
          )}
        </div>
      </div>

      {activeSurface === 'terminal' ? (
        <TerminalWorkspace />
      ) : (
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-3">
        <div
          className="lg:col-span-2 flex flex-col min-h-0 border-b lg:border-b-0 lg:border-r"
          style={{ borderColor: 'var(--ms-border)' }}
        >
          <textarea
            aria-label="Studio script editor"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            spellCheck={false}
            className="flex-1 w-full p-3 resize-none font-mono text-[11px] leading-relaxed outline-none"
            style={{ backgroundColor: 'var(--ms-bg)', color: 'var(--ms-text)' }}
          />
        </div>

        <div
          className="flex flex-col min-h-0 p-2.5 gap-2 overflow-y-auto"
          style={{ backgroundColor: 'var(--ms-panel)' }}
        >
          <div className="flex items-center gap-1.5 ms-label">
            <Terminal className="w-3 h-3" />
            <span>Console</span>
          </div>

          {lastError && (
            <div
              className="p-2 rounded-[2px] border text-[11px] font-mono"
              style={{
                borderColor: '#f43f5e',
                backgroundColor: 'rgba(244, 63, 94, 0.1)',
                color: '#fda4af',
              }}
            >
              {lastError}
            </div>
          )}

          <div
            className="flex-1 rounded-[2px] border p-2 font-mono text-[10px] leading-relaxed overflow-y-auto flex flex-col gap-0.5"
            style={{
              backgroundColor: 'var(--ms-bg)',
              borderColor: 'var(--ms-border)',
              color: 'var(--ms-text-muted)',
            }}
          >
            {logs.map((line, i) => (
              <div key={i} className="break-words">
                <span style={{ color: 'var(--ms-accent)' }}>{'>'}</span> {line}
              </div>
            ))}
          </div>

          <div
            className="text-[10px] leading-relaxed pt-1.5 border-t font-mono"
            style={{ borderColor: 'var(--ms-border)', color: 'var(--ms-text-dim)' }}
          >
            ms.listLayers() · addLayer · setExpression · addEffect · setGrade · addCaption
          </div>
        </div>
      </div>
      )}
    </div>
  );
};
