import React, { useState } from 'react';
import { Code2, Play, RotateCcw, Terminal } from 'lucide-react';
import type { MotionProject } from '../engine/types';
import { runStudioScript, SAMPLE_SCRIPTS } from '../engine/scriptingApi';

interface ScriptWorkspaceProps {
  project: MotionProject;
  onApplyProject: (next: MotionProject) => void;
}

export const ScriptWorkspace: React.FC<ScriptWorkspaceProps> = ({
  project,
  onApplyProject,
}) => {
  const [selectedPresetId, setSelectedPresetId] = useState(SAMPLE_SCRIPTS[0].id);
  const [code, setCode] = useState(SAMPLE_SCRIPTS[0].code);
  const [logs, setLogs] = useState<string[]>([
    'Studio Script runtime ready. Use ms.addLayer(), ms.setExpression(), ms.setGrade(), ms.addCaption().',
  ]);
  const [lastError, setLastError] = useState<string | null>(null);

  const handleRun = () => {
    const res = runStudioScript(project, code);
    if (res.ok) {
      setLastError(null);
      setLogs(res.logs.length > 0 ? res.logs : ['Script completed with 0 log entries.']);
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
        className="flex items-center justify-between gap-3 px-2.5 h-8 border-b shrink-0 overflow-x-auto"
        style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
      >
        <div className="flex items-center gap-2 text-[11px] font-semibold whitespace-nowrap">
          <Code2 className="w-4 h-4" style={{ color: 'var(--ms-accent)' }} />
          <span>Procedural Scripting Console</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <select
            aria-label="Script preset"
            value={selectedPresetId}
            onChange={(e) => {
              const preset = SAMPLE_SCRIPTS.find((s) => s.id === e.target.value);
              setSelectedPresetId(e.target.value);
              if (preset) setCode(preset.code);
            }}
            className="px-2.5 py-1 rounded-[2px] border text-[11px]"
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
              const preset = SAMPLE_SCRIPTS.find((s) => s.id === selectedPresetId) ?? SAMPLE_SCRIPTS[0];
              setCode(preset.code);
              setLastError(null);
            }}
            aria-label="Reset script template"
            className="p-1.5 rounded-[2px] border cursor-pointer"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleRun}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[2px] text-[11px] font-semibold cursor-pointer whitespace-nowrap"
            style={{ backgroundColor: 'var(--ms-accent)', color: 'var(--ms-accent-fg)' }}
          >
            <Play className="w-3.5 h-3.5" />
            <span>Run Script</span>
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-3">
        <div className="lg:col-span-2 flex flex-col min-h-0 border-b lg:border-b-0 lg:border-r" style={{ borderColor: 'var(--ms-border)' }}>
          <textarea
            aria-label="Studio script editor"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            spellCheck={false}
            className="flex-1 w-full p-4 resize-none font-mono text-[11px] leading-relaxed outline-none"
            style={{ backgroundColor: 'var(--ms-bg)', color: 'var(--ms-text)' }}
          />
        </div>

        <div
          className="flex flex-col min-h-0 p-3 gap-2.5 overflow-y-auto"
          style={{ backgroundColor: 'var(--ms-panel)' }}
        >
          <div className="flex items-center gap-1.5 ms-label" style={{ color: 'var(--ms-text-muted)' }}>
            <Terminal className="w-3.5 h-3.5" />
            <span>Console Output</span>
          </div>

          {lastError && (
            <div
              className="p-2.5 rounded-[2px] border text-[11px] font-mono"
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
            className="flex-1 rounded-[2px] border p-2.5 font-mono text-[11px] leading-relaxed overflow-y-auto flex flex-col gap-1"
            style={{
              backgroundColor: 'var(--ms-bg)',
              borderColor: 'var(--ms-border)',
              color: 'var(--ms-text-muted)',
            }}
          >
            {logs.map((line, i) => (
              <div key={i} className="break-words">
                <span style={{ color: 'var(--ms-accent)' }}>&gt;</span> {line}
              </div>
            ))}
          </div>

          <div className="text-[11px] leading-relaxed pt-2 border-t" style={{ borderColor: 'var(--ms-border)', color: 'var(--ms-text-dim)' }}>
            API: <span className="font-mono">ms.listLayers()</span>,{' '}
            <span className="font-mono">ms.addLayer(type, opts)</span>,{' '}
            <span className="font-mono">ms.setExpression(id, prop, expr)</span>,{' '}
            <span className="font-mono">ms.addEffect(id, defId)</span>,{' '}
            <span className="font-mono">ms.setGrade(patch)</span>
          </div>
        </div>
      </div>
    </div>
  );
};
