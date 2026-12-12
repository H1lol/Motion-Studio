import React, { useRef, useState } from 'react';
import {
  Copy,
  Eye,
  EyeOff,
  LayoutGrid,
  Plus,
  Trash2,
  Unlink,
} from 'lucide-react';
import type { GraphEdge, GraphNode, MotionProject } from '../engine/types';
import {
  autoLayoutNodes,
  evaluateNodeGraphEffects,
  wouldCreateEdgeCycle,
} from '../engine/interpolator';

interface NodesWorkspaceProps {
  project: MotionProject;
  onUpdateNodes: (nodes: GraphNode[], edges: GraphEdge[]) => void;
}

export const NodesWorkspace: React.FC<NodesWorkspaceProps> = ({
  project,
  onUpdateNodes,
}) => {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(project.nodes[0]?.id ?? null);
  const [linkingFrom, setLinkingFrom] = useState<{ nodeId: string; port: string } | null>(null);
  const [linkNotice, setLinkNotice] = useState<string | null>(null);

  const dragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const selectedNode = project.nodes.find((n) => n.id === selectedNodeId) ?? null;
  const graphSummary = evaluateNodeGraphEffects(project.nodes, project.edges);

  const addNode = (category: GraphNode['category']) => {
    const id = `node_${Date.now().toString(36)}`;
    const defaultParams: Record<string, number | string> =
      category === 'Blur'
        ? { radius: 8 }
        : category === 'Color'
          ? { contrast: 110, saturation: 105, gain: 1.0 }
          : category === 'Transform'
            ? { rotation: 0, scale: 100 }
            : { blend: 'Screen' };

    const newNode: GraphNode = {
      id,
      title: `${category} Node`,
      category,
      x: 260 + Math.round(Math.random() * 140),
      y: 110 + Math.round(Math.random() * 120),
      bypassed: false,
      inputs: category === 'Merge' ? ['bg', 'fg'] : ['rgba'],
      outputs: ['rgba'],
      params: defaultParams,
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

  const connectPorts = (toNodeId: string, toPort: string) => {
    if (!linkingFrom) return;
    if (wouldCreateEdgeCycle(project.nodes, project.edges, linkingFrom.nodeId, toNodeId)) {
      setLinkNotice('Cycle prevented: graph must remain acyclic.');
      setLinkingFrom(null);
      return;
    }
    const filtered = project.edges.filter(
      (e) => !(e.toNodeId === toNodeId && e.toPort === toPort),
    );
    const nextEdge: GraphEdge = {
      id: `ed_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      fromNodeId: linkingFrom.nodeId,
      fromPort: linkingFrom.port,
      toNodeId,
      toPort,
    };
    onUpdateNodes(project.nodes, [...filtered, nextEdge]);
    setLinkingFrom(null);
    setLinkNotice(null);
  };

  const removeEdge = (edgeId: string) => {
    onUpdateNodes(
      project.nodes,
      project.edges.filter((e) => e.id !== edgeId),
    );
  };

  const updateNodeParam = (id: string, key: string, val: number | string) => {
    onUpdateNodes(
      project.nodes.map((n) =>
        n.id === id ? { ...n, params: { ...n.params, [key]: val } } : n,
      ),
      project.edges,
    );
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
    <div className="flex-1 min-h-0 min-w-0 flex flex-col md:flex-row" style={{ backgroundColor: 'var(--ms-viewer-bg)' }}>
      <div className="flex-1 min-h-0 min-w-0 flex flex-col">
        <div
          className="flex items-center justify-between gap-3 px-2.5 h-8 border-b shrink-0 overflow-x-auto"
          style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
        >
          <div className="flex items-center gap-2 text-[11px] font-semibold whitespace-nowrap">
            <span>Node Compositor</span>
            <span className="font-mono tabular-nums" style={{ color: 'var(--ms-text-muted)' }}>
              {project.nodes.length} nodes · {project.edges.length} links
            </span>
            {linkingFrom && (
              <span className="text-[11px] font-normal" style={{ color: 'var(--ms-accent)' }}>
                · Click an input port to connect
              </span>
            )}
            {linkNotice && (
              <span className="text-[11px] text-rose-400">· {linkNotice}</span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {(['Color', 'Blur', 'Transform', 'Merge'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => addNode(cat)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border text-[11px] cursor-pointer whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--ms-panel-alt)',
                  borderColor: 'var(--ms-border)',
                }}
              >
                <Plus className="w-3 h-3" />
                <span>{cat}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => onUpdateNodes(autoLayoutNodes(project.nodes, project.edges), project.edges)}
              aria-label="Auto-layout node graph"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border text-[11px] cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: 'var(--ms-panel-alt)',
                borderColor: 'var(--ms-border)',
              }}
            >
              <LayoutGrid className="w-3 h-3" />
              <span>Auto-Layout</span>
            </button>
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
              const toPortIdx = Math.max(0, to.inputs.indexOf(edge.toPort));
              const x1 = from.x + 184;
              const y1 = from.y + 44;
              const x2 = to.x;
              const y2 = to.y + 42 + toPortIdx * 18;
              const cx = (x1 + x2) / 2;
              return (
                <path
                  key={edge.id}
                  d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  stroke={from.bypassed ? '#525266' : '#a78bfa'}
                  strokeWidth="2.2"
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
                    width: 184,
                    backgroundColor: 'var(--ms-panel)',
                    borderColor: selected ? 'var(--ms-accent)' : 'var(--ms-border-strong)',
                    opacity: node.bypassed ? 0.55 : 1,
                  }}
                  className="absolute rounded-[3px] border shadow-lg select-none cursor-grab active:cursor-grabbing"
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
                      <span className="text-[11px] font-semibold truncate">{node.title}</span>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleBypass(node.id);
                        }}
                        aria-label={`Bypass ${node.title}`}
                        className="p-0.5 rounded-[2px] hover:bg-white/10 cursor-pointer"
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
                          className="p-0.5 rounded-[2px] text-rose-400 hover:bg-white/10 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="px-2.5 py-2 text-[11px] flex items-start justify-between gap-2" style={{ color: 'var(--ms-text-muted)' }}>
                    <div className="flex flex-col gap-1">
                      {node.inputs.length === 0 ? (
                        <span style={{ color: 'var(--ms-text-dim)' }}>Source</span>
                      ) : (
                        node.inputs.map((port) => {
                          const connected = project.edges.find(
                            (ed) => ed.toNodeId === node.id && ed.toPort === port,
                          );
                          return (
                            <button
                              key={port}
                              type="button"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (linkingFrom) connectPorts(node.id, port);
                                else if (connected) removeEdge(connected.id);
                              }}
                              title={
                                linkingFrom
                                  ? `Connect to ${port}`
                                  : connected
                                    ? `Click to disconnect ${port}`
                                    : `${port} input`
                              }
                              className="inline-flex items-center gap-1.5 text-left cursor-pointer hover:text-white"
                            >
                              <span
                                className="w-2.5 h-2.5 rounded-full border shrink-0"
                                style={{
                                  borderColor: connected || linkingFrom ? 'var(--ms-accent)' : 'var(--ms-border-strong)',
                                  backgroundColor: connected ? 'var(--ms-accent)' : 'transparent',
                                }}
                              />
                              <span>{port}</span>
                            </button>
                          );
                        })
                      )}
                    </div>

                    <div className="flex flex-col gap-1 items-end">
                      {node.outputs.length === 0 ? (
                        <span style={{ color: 'var(--ms-text-dim)' }}>Sink</span>
                      ) : (
                        node.outputs.map((port) => {
                          const activeStart =
                            linkingFrom?.nodeId === node.id && linkingFrom?.port === port;
                          return (
                            <button
                              key={port}
                              type="button"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                setLinkNotice(null);
                                setLinkingFrom(activeStart ? null : { nodeId: node.id, port });
                              }}
                              title={`Link from ${node.title}.${port}`}
                              className="inline-flex items-center gap-1.5 cursor-pointer hover:text-white"
                            >
                              <span>{port}</span>
                              <span
                                className="w-2.5 h-2.5 rounded-full border shrink-0"
                                style={{
                                  borderColor: activeStart ? '#f59e0b' : 'var(--ms-accent)',
                                  backgroundColor: activeStart ? '#f59e0b' : 'var(--ms-panel-alt)',
                                }}
                              />
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Node Parameters Inspector Sidebar */}
      <div
        className="w-full md:w-64 border-t md:border-t-0 md:border-l p-3.5 flex flex-col gap-3 overflow-y-auto shrink-0"
        style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
      >
        <div className="flex items-center justify-between">
          <span className="ms-label" style={{ color: 'var(--ms-text-muted)' }}>
            Node Inspector
          </span>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(
                JSON.stringify({ nodes: project.nodes, edges: project.edges }, null, 2),
              );
            }}
            aria-label="Copy node graph JSON"
            className="p-1 rounded-[2px] border cursor-pointer"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
          >
            <Copy className="w-3 h-3" />
          </button>
        </div>

        {selectedNode ? (
          <div className="flex flex-col gap-2.5 text-[11px]">
            <input
              aria-label="Selected node title"
              value={selectedNode.title}
              onChange={(e) =>
                onUpdateNodes(
                  project.nodes.map((n) =>
                    n.id === selectedNode.id ? { ...n, title: e.target.value } : n,
                  ),
                  project.edges,
                )
              }
              className="w-full px-2.5 py-1.5 rounded-[2px] border text-[11px] font-semibold"
              style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
            />

            {selectedNode.category === 'Color' && (
              <>
                <label className="flex flex-col gap-1">
                  <div className="flex justify-between">
                    <span style={{ color: 'var(--ms-text-muted)' }}>Contrast</span>
                    <span className="font-mono">{Number(selectedNode.params.contrast ?? 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={180}
                    value={Number(selectedNode.params.contrast ?? 100)}
                    onChange={(e) => updateNodeParam(selectedNode.id, 'contrast', Number(e.target.value))}
                    className="accent-violet-500"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <div className="flex justify-between">
                    <span style={{ color: 'var(--ms-text-muted)' }}>Saturation</span>
                    <span className="font-mono">{Number(selectedNode.params.saturation ?? 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={200}
                    value={Number(selectedNode.params.saturation ?? 100)}
                    onChange={(e) => updateNodeParam(selectedNode.id, 'saturation', Number(e.target.value))}
                    className="accent-violet-500"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <div className="flex justify-between">
                    <span style={{ color: 'var(--ms-text-muted)' }}>Gain</span>
                    <span className="font-mono">{Number(selectedNode.params.gain ?? 1).toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.3}
                    max={2}
                    step={0.05}
                    value={Number(selectedNode.params.gain ?? 1)}
                    onChange={(e) => updateNodeParam(selectedNode.id, 'gain', Number(e.target.value))}
                    className="accent-violet-500"
                  />
                </label>
              </>
            )}

            {selectedNode.category === 'Blur' && (
              <label className="flex flex-col gap-1">
                <div className="flex justify-between">
                  <span style={{ color: 'var(--ms-text-muted)' }}>Radius</span>
                  <span className="font-mono">{Number(selectedNode.params.radius ?? 8)} px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={32}
                  value={Number(selectedNode.params.radius ?? 8)}
                  onChange={(e) => updateNodeParam(selectedNode.id, 'radius', Number(e.target.value))}
                  className="accent-violet-500"
                />
              </label>
            )}

            {selectedNode.category === 'Transform' && (
              <>
                <label className="flex flex-col gap-1">
                  <div className="flex justify-between">
                    <span style={{ color: 'var(--ms-text-muted)' }}>Rotation</span>
                    <span className="font-mono">{Number(selectedNode.params.rotation ?? 0)}°</span>
                  </div>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    value={Number(selectedNode.params.rotation ?? 0)}
                    onChange={(e) => updateNodeParam(selectedNode.id, 'rotation', Number(e.target.value))}
                    className="accent-violet-500"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <div className="flex justify-between">
                    <span style={{ color: 'var(--ms-text-muted)' }}>Scale</span>
                    <span className="font-mono">{Number(selectedNode.params.scale ?? 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={25}
                    max={200}
                    value={Number(selectedNode.params.scale ?? 100)}
                    onChange={(e) => updateNodeParam(selectedNode.id, 'scale', Number(e.target.value))}
                    className="accent-violet-500"
                  />
                </label>
              </>
            )}

            {selectedNode.category === 'Merge' && (
              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--ms-text-muted)' }}>Operation</span>
                <select
                  value={String(selectedNode.params.blend ?? 'Screen')}
                  onChange={(e) => updateNodeParam(selectedNode.id, 'blend', e.target.value)}
                  className="px-2 py-1 rounded-[2px] border text-[11px]"
                  style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
                >
                  <option value="Screen">Screen Over</option>
                  <option value="Plus">Additive Plus</option>
                  <option value="Multiply">Multiply</option>
                </select>
              </label>
            )}

            {/* Incoming Edges list */}
            <div className="pt-2 border-t flex flex-col gap-1" style={{ borderColor: 'var(--ms-border)' }}>
              <span className="text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
                Connected Links
              </span>
              {project.edges
                .filter((e) => e.fromNodeId === selectedNode.id || e.toNodeId === selectedNode.id)
                .map((e) => {
                  const otherId = e.fromNodeId === selectedNode.id ? e.toNodeId : e.fromNodeId;
                  const other = project.nodes.find((n) => n.id === otherId);
                  return (
                    <div
                      key={e.id}
                      className="flex items-center justify-between px-2 py-1 rounded-[2px] border text-[11px]"
                      style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
                    >
                      <span className="truncate">
                        {e.fromNodeId === selectedNode.id ? `Out -> ${other?.title}` : `${other?.title} -> ${e.toPort}`}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeEdge(e.id)}
                        aria-label="Remove edge"
                        className="text-rose-400 cursor-pointer"
                      >
                        <Unlink className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
            </div>
          </div>
        ) : (
          <div className="text-[11px]" style={{ color: 'var(--ms-text-dim)' }}>
            Select a node to inspect parameters.
          </div>
        )}

        <div className="mt-auto pt-2 border-t text-[11px] font-mono tabular-nums" style={{ borderColor: 'var(--ms-border)', color: 'var(--ms-text-dim)' }}>
          Chain: {graphSummary.connectedToOutput ? 'Active to Out' : 'Unconnected'} · Contrast {(graphSummary.contrastMul * 100).toFixed(0)}% · Blur {graphSummary.blurPx.toFixed(0)}px
        </div>
      </div>
    </div>
  );
};
