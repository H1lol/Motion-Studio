import React, { useEffect, useState } from 'react';
import { History, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import type { MotionProject, ProjectSnapshot } from '../engine/types';

interface SnapshotsModalProps {
  open: boolean;
  snapshots: ProjectSnapshot[];
  onCreateSnapshot: (label: string) => void;
  onRestoreSnapshot: (snap: ProjectSnapshot) => void;
  onDeleteSnapshot: (id: string) => void;
  onClose: () => void;
}

export const SnapshotsModal: React.FC<SnapshotsModalProps> = ({
  open,
  snapshots,
  onCreateSnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
  onClose,
}) => {
  const [label, setLabel] = useState('');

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
      aria-label="Project Version Snapshots"
      className="fixed inset-0 z-50 flex items-center justify-center ms-scrim p-3"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="ms-dialog w-full max-w-md rounded-[2px] border shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
        style={{
          backgroundColor: 'var(--ms-panel)',
          borderColor: 'var(--ms-border-strong)',
          color: 'var(--ms-text)',
        }}
      >
        <div
          className="ms-dialog-head flex items-center justify-between px-3 h-8 border-b shrink-0"
          style={{ borderColor: 'var(--ms-border)' }}
        >
          <div className="flex items-center gap-1.5">
            <History className="w-3.5 h-3.5" style={{ color: 'var(--ms-accent)' }} />
            <h2 className="text-[12px] font-semibold">Snapshots</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close snapshots"
            className="p-0.5 rounded-[2px] hover:bg-white/5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onCreateSnapshot(label.trim() || `Checkpoint ${snapshots.length + 1}`);
            setLabel('');
          }}
          className="px-3 py-2 border-b flex items-center gap-1.5"
          style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
        >
          <input
            type="text"
            aria-label="Snapshot label"
            placeholder="Note (e.g. before grade)"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="flex-1 px-2 py-1 rounded-[2px] border text-[11px] outline-none"
            style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
          />
          <button type="submit" className="ms-btn ms-btn--accent h-6 px-2">
            <Plus className="w-3 h-3" />
            <span>Save</span>
          </button>
        </form>

        <div className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-1.5">
          {snapshots.length === 0 ? (
            <div className="py-6 text-center text-[11px]" style={{ color: 'var(--ms-text-dim)' }}>
              No snapshots yet. Checkpoint before major edits.
            </div>
          ) : (
            snapshots.map((snap) => {
              let layerCount = 0;
              try {
                const parsed = JSON.parse(snap.projectJson) as MotionProject;
                layerCount = parsed.layers?.length ?? 0;
              } catch {
                layerCount = 0;
              }
              return (
                <div
                  key={snap.id}
                  className="p-2 rounded-[2px] border flex items-center justify-between gap-2"
                  style={{
                    borderColor: 'var(--ms-border)',
                    backgroundColor: 'var(--ms-panel-alt)',
                  }}
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold truncate">{snap.label}</div>
                    <div
                      className="text-[10px] font-mono tabular-nums"
                      style={{ color: 'var(--ms-text-muted)' }}
                    >
                      {snap.createdAt} · {layerCount} layers
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onRestoreSnapshot(snap);
                        onClose();
                      }}
                      className="ms-btn h-6 px-1.5"
                      style={{ borderColor: 'var(--ms-accent)', color: 'var(--ms-accent)' }}
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Restore</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSnapshot(snap.id)}
                      aria-label={`Delete snapshot ${snap.label}`}
                      className="p-1 rounded-[2px] border text-rose-400 cursor-pointer"
                      style={{ borderColor: 'var(--ms-border)' }}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
