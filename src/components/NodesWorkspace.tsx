import React, { useRef, useState } from 'react';
import { Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import type { GraphEdge, GraphNode, MotionProject } from '../engine/types';

interface NodesWorkspaceProps {
  project: MotionProject;
  onUpdateNodes: (nodes: GraphNode[], edges: GraphEdge[]) => void;
}

export const NodesWorkspace: React.FC<NodesWorkspaceProps> = ({
  project,
  onUpdateNodes,
}) => {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(project.nodes[0]?.id ?? null);
  const dragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const addNode = (category: GraphNode['category']) => {
    const id = `node_${Date.now().toString(36)}`;
    const newNode: GraphNode = {
      id,
      title: `${category} Node`,
      category,
      x: 260 + Math.round(Math.random() * 140),
      y: 110 + Math.round(Math.random() * 120),
      bypassed: false,
      inputs: ['rgba'],
      outputs: ['rgba'],
      params: category === 'Blur' ? { radius: 8 } : { gain: 1.0 },
    };
    onUpdateNodes([...project.nodes, newNode], project.edges);
    setSelectedNodeId(id);
  };

  const toggleBypass = (id: string) => {
    onUpdateNodes(
      project.nodes.map((n) => (n.id === id ? { ...n, bypassed: !n.bypassed } : n)),
      project.edges,
    );
  };

  const deleteNode = (id: string) => {
    const target = project.nodes.find((n) => n.id === id);
    if (!target || target.category === 'Input' || target.category === 'Output') return;
    onUpdateNodes(
      project.nodes.filter((n) => n.id !== id),
      project.edges.filter((e) => e.fromNodeId !== id && e.toNodeId !== id),
    );
    setSelectedNodeId(null);
  };

  const nodeColor = (cat: GraphNode['category']) => {
    switch (cat) {
      case 'Input':
        return '#38bdf8';
      case 'Color':
        return '#f59e0b';
      case 'Blur':
        return '#a78bfa';
      case 'Merge':
        return '#10b981';
      case 'Output':
        return '#f43f5e';
      default:
        return '#818cf8';
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col" style={{ backgroundColor: 'var(--ms-viewer-bg)' }}>
      <div
        className="flex items-center justify-between gap-3 px-4 h-10 border-b shrink-0 overflow-x-auto"
        style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
      >
        <div className="flex items-center gap-2 text-xs font-semibold whitespace-nowrap">
          <span>Node Compositor</span>
          <span className="font-mono tabular-nums" style={{ color: 'var(--ms-text-muted)' }}>
            {project.nodes.length} nodes · {project.edges.length} links
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {(['Color', 'Blur', 'Transform', 'Merge'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => addNode(cat)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: 'var(--ms-panel-alt)',
                borderColor: 'var(--ms-border)',
              }}
            >
              <Plus className="w-3 h-3" />
              <span>{cat}</span>
            </button>
          ))}
        </div>
      </div>

      <div
        className="relative flex-1 min-h-0 overflow-auto"
        data-testid="node-graph-canvas"
        onPointerMove={(e) => {
          const d = dragRef.current;
          if (!d) return;
          const dx = e.clientX - d.startX;
          const dy = e.clientY - d.startY;
          onUpdateNodes(
            project.nodes.map((n) =>
              n.id === d.id ? { ...n, x: Math.max(16, d.origX + dx), y: Math.max(16, d.origY + dy) } : n,
            ),
            project.edges,
          );
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
      >
        <svg className="absolute inset-0 w-full h-full min-w-[960px] min-h-[380px] pointer-events-none">
          {project.edges.map((edge) => {
            const from = project.nodes.find((n) => n.id === edge.fromNodeId);
            const to = project.nodes.find((n) => n.id === edge.toNodeId);
            if (!from || !to) return null;
            const x1 = from.x + 176;
            const y1 = from.y + 42;
            const x2 = to.x;
            const y2 = to.y + 42;
            const cx = (x1 + x2) / 2;
            return (
              <path
                key={edge.id}
                d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`}
                fill="none"
                stroke={from.bypassed ? '#525266' : '#a78bfa'}
                strokeWidth="2"
                strokeDasharray={from.bypassed ? '4 4' : undefined}
              />
            );
          })}
        </svg>

        <div className="relative min-w-[960px] min-h-[380px] p-4">
          {project.nodes.map((node) => {
            const selected = node.id === selectedNodeId;
            return (
              <div
                key={node.id}
                onPointerDown={(e) => {
                  setSelectedNodeId(node.id);
                  dragRef.current = {
                    id: node.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: node.x,
                    origY: node.y,
                  };
                }}
                style={{
                  left: node.x,
                  top: node.y,
                  width: 176,
                  backgroundColor: 'var(--ms-panel)',
                  borderColor: selected ? 'var(--ms-accent)' : 'var(--ms-border-strong)',
                  opacity: node.bypassed ? 0.6 : 1,
                }}
                className="absolute rounded-lg border shadow-lg select-none cursor-grab active:cursor-grabbing"
              >
                <div
                  className="px-2.5 py-1.5 rounded-t-lg border-b flex items-center justify-between gap-1"
                  style={{
                    borderColor: 'var(--ms-border)',
                    backgroundColor: 'var(--ms-panel-alt)',
                  }}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: nodeColor(node.category) }}
                    />
                    <span className="text-xs font-semibold truncate">{node.title}</span>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleBypass(node.id);
                      }}
                      aria-label={`Bypass ${node.title}`}
                      className="p-0.5 rounded hover:bg-white/10 cursor-pointer"
                    >
                      {node.bypassed ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                    </button>
                    {node.category !== 'Input' && node.category !== 'Output' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteNode(node.id);
                        }}
                        aria-label={`Delete ${node.title}`}
                        className="p-0.5 rounded text-rose-400 hover:bg-white/10 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="px-2.5 py-2 text-[11px] flex items-center justify-between" style={{ color: 'var(--ms-text-muted)' }}>
                  <span>{node.inputs.join(', ') || 'Source'}</span>
                  <span>{node.outputs.join(', ') || 'Sink'}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
