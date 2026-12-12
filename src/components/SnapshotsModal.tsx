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
      className="fixed inset-0 z-50 flex items-center justify-center ms-scrim p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-lg rounded-[3px] border shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
        style={{
          backgroundColor: 'var(--ms-panel)',
          borderColor: 'var(--ms-border-strong)',
          color: 'var(--ms-text)',
        }}
      >
        <div
          className="flex items-center justify-between px-5 py-3.5 border-b"
          style={{ borderColor: 'var(--ms-border)' }}
        >
          <div className="flex items-center gap-2">
            <History className="w-4 h-4" style={{ color: 'var(--ms-accent)' }} />
            <h2 className="font-display text-[12px] font-semibold">Version Snapshots & Recovery</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close snapshots"
            className="p-1.5 rounded-[2px] hover:bg-white/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onCreateSnapshot(label.trim() || `Checkpoint ${snapshots.length + 1}`);
            setLabel('');
          }}
          className="p-4 border-b flex items-center gap-2"
          style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
        >
          <input
            type="text"
            aria-label="Snapshot label"
            placeholder="Snapshot note (e.g. Before grade tweak)"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="flex-1 px-3 py-1.5 rounded-[2px] border text-[11px] outline-none"
            style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] text-[11px] font-semibold cursor-pointer whitespace-nowrap"
            style={{ backgroundColor: 'var(--ms-accent)', color: 'var(--ms-accent-fg)' }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Save Snapshot</span>
          </button>
        </form>

        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-2">
          {snapshots.length === 0 ? (
            <div className="py-8 text-center text-[11px]" style={{ color: 'var(--ms-text-dim)' }}>
              No saved snapshots for this project yet. Save a checkpoint before major edits.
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
                  className="p-3 rounded-[3px] border flex items-center justify-between gap-3"
                  style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold truncate">{snap.label}</div>
                    <div className="text-[11px] font-mono tabular-nums mt-0.5" style={{ color: 'var(--ms-text-muted)' }}>
                      {snap.createdAt} · {layerCount} layers
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onRestoreSnapshot(snap);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border text-[11px] font-medium cursor-pointer"
                      style={{ borderColor: 'var(--ms-accent)', color: 'var(--ms-accent)' }}
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Restore</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSnapshot(snap.id)}
                      aria-label={`Delete snapshot ${snap.label}`}
                      className="p-1.5 rounded-[2px] border text-rose-400 cursor-pointer"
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
