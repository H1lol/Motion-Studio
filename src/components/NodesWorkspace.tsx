import React, { useEffect, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  Crosshair,
  LayoutGrid,
  Maximize2,
  Plus,
  Trash2,
  Unlink,
} from 'lucide-react';
import type { GraphEdge, GraphNode, GraphNodeCategory, MotionProject } from '../engine/types';
import { resolvePointerEndAction, type PointerEndEvent } from '../engine/pointerLifecycle';
import { clientPointToGraphSpace, getGraphCanvasSize, getGraphFitZoom } from '../engine/graphViewport';
import { reconcileSelectedId } from '../engine/selectionState';
import {
  autoLayoutNodes,
  evaluateNodeGraphEffects,
  wouldCreateEdgeCycle,
} from '../engine/interpolator';

interface NodesWorkspaceProps {
  project: MotionProject;
  onUpdateNodes: (nodes: GraphNode[], edges: GraphEdge[]) => void;
}

const ADDABLE: GraphNodeCategory[] = [
  'Color',
  'Blur',
  'Keying',
  'Stylize',
  'Glow',
  'Transform',
  'Merge',
  'Utility',
];

function defaultsFor(category: GraphNodeCategory): {
  title: string;
  inputs: string[];
  params: Record<string, number | string>;
} {
  switch (category) {
    case 'Color':
      return {
        title: 'Grade',
        inputs: ['rgba'],
        params: { contrast: 110, saturation: 105, gain: 1.0, exposure: 0 },
      };
    case 'Blur':
      return { title: 'Blur', inputs: ['rgba'], params: { radius: 8 } };
    case 'Keying':
      return {
        title: 'ChromaKey',
        inputs: ['rgba'],
        params: { tolerance: 0.18, softness: 0.08, spill: 0.55 },
      };
    case 'Stylize':
      return { title: 'Stylize', inputs: ['rgba'], params: { amount: 0.6, levels: 8 } };
    case 'Glow':
      return {
        title: 'Glow',
        inputs: ['rgba'],
        params: { amount: 0.5, radius: 12, threshold: 0.6 },
      };
    case 'Transform':
      return {
        title: 'Transform',
        inputs: ['rgba'],
        params: { rotation: 0, scale: 100, x: 0, y: 0 },
      };
    case 'Merge':
      return { title: 'Merge', inputs: ['bg', 'fg'], params: { blend: 'Over', mix: 1 } };
    case 'Utility':
      return { title: 'Premult', inputs: ['rgba'], params: { mode: 0 } };
    default:
      return { title: category, inputs: ['rgba'], params: {} };
  }
}

function nodeColor(cat: GraphNodeCategory): string {
  switch (cat) {
    case 'Input':
      return '#38bdf8';
    case 'Color':
      return '#f59e0b';
    case 'Blur':
      return '#a78bfa';
    case 'Keying':
      return '#22d3ee';
    case 'Stylize':
      return '#f472b6';
    case 'Glow':
      return '#fb923c';
    case 'Merge':
      return '#10b981';
    case 'Transform':
      return '#818cf8';
    case 'Utility':
      return '#94a3b8';
    case 'Output':
      return '#f43f5e';
    default:
      return '#818cf8';
  }
}

export const NodesWorkspace: React.FC<NodesWorkspaceProps> = ({
  project,
  onUpdateNodes,
}) => {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    project.nodes[0]?.id ?? null,
  );
  const previousProjectIdRef = useRef(project.id);
  const [linkingFrom, setLinkingFrom] = useState<{ nodeId: string; port: string } | null>(null);
  const [linkNotice, setLinkNotice] = useState<string | null>(null);
  const [linkPointer, setLinkPointer] = useState<{ x: number; y: number } | null>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [graphZoom, setGraphZoom] = useState(1);
  const [mobileNodePane, setMobileNodePane] = useState<'graph' | 'inspector'>('graph');
  const graphViewportRef = useRef<HTMLDivElement | null>(null);
  const latestProjectRef = useRef(project);
  latestProjectRef.current = project;
  const latestNodesUpdateRef = useRef(onUpdateNodes);
  latestNodesUpdateRef.current = onUpdateNodes;

  useEffect(() => {
    return () => {
      const drag = dragRef.current;
      dragRef.current = null;
      const latestProject = latestProjectRef.current;
      if (!drag || latestProject.id !== drag.projectId) return;
      // If the graph workspace disappears mid-drag, restore the node's
      // original position in the same document rather than keeping a partial move.
      latestNodesUpdateRef.current(
        latestProject.nodes.map((node) =>
          node.id === drag.id ? { ...node, x: drag.origX, y: drag.origY } : node,
        ),
        latestProject.edges,
      );
    };
  }, []);

  useEffect(() => {
    const projectChanged = previousProjectIdRef.current !== project.id;
    previousProjectIdRef.current = project.id;

    setSelectedNodeId((current) =>
      projectChanged
        ? project.nodes[0]?.id ?? null
        : reconcileSelectedId(current, project.nodes),
    );
    setLinkingFrom((current) =>
      current && project.nodes.some((node) => node.id === current.nodeId) ? current : null,
    );
    if (projectChanged) {
      setLinkPointer(null);
      setLinkNotice(null);
      setMobileNodePane('graph');
    }
  }, [project.id, project.nodes]);

  const dragRef = useRef<{
    projectId: string;
    id: string;
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const finishNodeGesture = (pointerId: number, endEvent: PointerEndEvent) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== pointerId) return;
    dragRef.current = null;
    if (resolvePointerEndAction(endEvent) === 'rollback') {
      onUpdateNodes(
        project.nodes.map((node) =>
          node.id === drag.id ? { ...node, x: drag.origX, y: drag.origY } : node,
        ),
        project.edges,
      );
    }
  };

  const selectedNode = project.nodes.find((n) => n.id === selectedNodeId) ?? null;
  const graphSummary = evaluateNodeGraphEffects(project.nodes, project.edges);
  const graphSize = getGraphCanvasSize(project.nodes);

  const fitGraph = () => {
    const viewport = graphViewportRef.current;
    if (!viewport) return;
    setGraphZoom(getGraphFitZoom(
      viewport.clientWidth,
      viewport.clientHeight,
      graphSize.width,
      graphSize.height,
    ));
    viewport.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
  };

  const frameSelectedNode = () => {
    const viewport = graphViewportRef.current;
    if (!viewport || !selectedNode) return;
    const centerX = (selectedNode.x + 84) * graphZoom;
    const centerY = (selectedNode.y + 60) * graphZoom;
    viewport.scrollTo({
      left: Math.max(0, centerX - viewport.clientWidth / 2),
      top: Math.max(0, centerY - viewport.clientHeight / 2),
      behavior: 'smooth',
    });
  };

  const addNode = (category: GraphNodeCategory) => {
    const id = `node_${Date.now().toString(36)}`;
    const def = defaultsFor(category);
    const newNode: GraphNode = {
      id,
      title: def.title,
      category,
      x: 220 + Math.round(Math.random() * 160),
      y: 90 + Math.round(Math.random() * 140),
      bypassed: false,
      inputs: def.inputs,
      outputs: ['rgba'],
      params: def.params,
    };
    onUpdateNodes([...project.nodes, newNode], project.edges);
    setSelectedNodeId(id);
    setMobileNodePane('graph');
    setAddMenuOpen(false);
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
    if (linkingFrom?.nodeId === id) {
      setLinkingFrom(null);
      setLinkPointer(null);
    }
    onUpdateNodes(
      project.nodes.filter((n) => n.id !== id),
      project.edges.filter((e) => e.fromNodeId !== id && e.toNodeId !== id),
    );
    setSelectedNodeId(null);
  };

  const connectPorts = (toNodeId: string, toPort: string) => {
    if (!linkingFrom) return;
    if (wouldCreateEdgeCycle(project.nodes, project.edges, linkingFrom.nodeId, toNodeId)) {
      setLinkNotice('Cycle blocked — graph must stay acyclic.');
      setLinkingFrom(null);
      setLinkPointer(null);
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
    setLinkPointer(null);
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

  return (
    <div
      className="ms-node-workspace flex-1 min-h-0 min-w-0 flex flex-col md:flex-row"
      style={{ backgroundColor: 'var(--ms-viewer-bg)' }}
    >
      <div className={`ms-node-graph-panel flex-1 min-h-0 min-w-0 flex flex-col ${mobileNodePane === "graph" ? "flex" : "hidden"} md:flex`}>
        <div
          className="flex items-center justify-between gap-2 px-2 h-7 border-b shrink-0 overflow-x-auto"
          style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
        >
          <div className="flex items-center gap-2 text-[11px] font-semibold whitespace-nowrap">
            <span>Node Graph</span>
            <span className="font-mono tabular-nums" style={{ color: 'var(--ms-text-muted)' }}>
              {project.nodes.length}n · {project.edges.length}e
            </span>
            {linkingFrom && (
              <span className="font-normal" style={{ color: 'var(--ms-accent)' }}>
                · click input to connect
              </span>
            )}
            {linkNotice && <span role="status" aria-live="polite" className="text-rose-400 font-normal">· {linkNotice}</span>}
            {linkingFrom && (
              <button
                type="button"
                onClick={() => { setLinkingFrom(null); setLinkPointer(null); }}
                aria-label="Cancel node connection"
                className="ms-btn min-h-[36px] px-2"
              >
                Cancel link
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <div className="relative">
              <button
                type="button"
                onClick={() => setAddMenuOpen((v) => !v)}
                className="ms-node-graph-action ms-btn h-6 px-2 min-h-[44px]"
              >
                <Plus className="w-3 h-3" />
                <span>Add</span>
              </button>
              {addMenuOpen && (
                <div
                  className="absolute right-0 top-full mt-1 w-36 rounded-[2px] border shadow-xl py-1 z-30"
                  style={{
                    backgroundColor: 'var(--ms-panel-alt)',
                    borderColor: 'var(--ms-border-strong)',
                  }}
                >
                  {ADDABLE.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => addNode(cat)}
                      className="w-full px-2.5 py-1.5 text-left text-[11px] flex items-center gap-2 hover:bg-white/5 cursor-pointer"
                    >
                      <span
                        className="ms-port shrink-0"
                        style={{ backgroundColor: nodeColor(cat) }}
                      />
                      <span>{cat}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() =>
                onUpdateNodes(autoLayoutNodes(project.nodes, project.edges), project.edges)
              }
              aria-label="Auto-layout node graph"
              className="ms-btn h-6 px-2"
            >
              <LayoutGrid className="w-3 h-3" />
              <span>Layout</span>
            </button>
            <select
              aria-label="Node graph zoom"
              value={graphZoom}
              onChange={(event) => setGraphZoom(Number(event.target.value))}
              className="ms-node-graph-action ms-btn h-6 px-1 text-[10px] min-h-[44px]"
              style={{ minWidth: 62, backgroundColor: 'var(--ms-panel-alt)', color: 'var(--ms-text)' }}
            >
              <option value={0.5}>50%</option>
              <option value={0.75}>75%</option>
              <option value={1}>100%</option>
              <option value={1.25}>125%</option>
              <option value={1.5}>150%</option>
            </select>
            <button
              type="button"
              onClick={fitGraph}
              aria-label="Fit node graph to viewport"
              title="Fit graph to viewport"
              className="ms-node-graph-action ms-btn h-6 px-2 min-h-[44px]"
            >
              <Maximize2 className="w-3 h-3" />
              <span className="hidden sm:inline">Fit</span>
            </button>
            <button
              type="button"
              onClick={frameSelectedNode}
              disabled={!selectedNode}
              aria-label="Frame selected node"
              title="Frame selected node"
              className="ms-node-graph-action ms-btn h-6 px-2 min-h-[44px]"
            >
              <Crosshair className="w-3 h-3" />
              <span className="hidden sm:inline">Frame</span>
            </button>
          </div>
        </div>

        <div className="ms-node-mobile-tabs md:hidden" role="group" aria-label="Node graph panels">
          <button type="button" onClick={() => setMobileNodePane('graph')} aria-pressed={mobileNodePane === 'graph'}>Graph</button>
          <button type="button" onClick={() => setMobileNodePane('inspector')} aria-pressed={mobileNodePane === 'inspector'}>Properties</button>
        </div>

        <div
          ref={graphViewportRef}
          className="relative flex-1 min-h-0 overflow-auto"
          data-testid="node-graph-canvas"
          onPointerMove={(e) => {
            const d = dragRef.current;
            if (d && d.pointerId === e.pointerId) {
              const dx = (e.clientX - d.startX) / graphZoom;
              const dy = (e.clientY - d.startY) / graphZoom;
              onUpdateNodes(
                project.nodes.map((n) =>
                  n.id === d.id
                    ? { ...n, x: Math.max(12, d.origX + dx), y: Math.max(12, d.origY + dy) }
                    : n,
                ),
                project.edges,
              );
            }
            if (linkingFrom) {
              const rect = e.currentTarget.getBoundingClientRect();
              setLinkPointer(clientPointToGraphSpace(
                e.clientX,
                e.clientY,
                rect.left,
                rect.top,
                e.currentTarget.scrollLeft,
                e.currentTarget.scrollTop,
                graphZoom,
              ));
            }
          }}
          onPointerUp={(e) => finishNodeGesture(e.pointerId, 'pointerup')}
          onPointerCancel={(e) => finishNodeGesture(e.pointerId, 'pointercancel')}
          onClick={() => {
            if (addMenuOpen) setAddMenuOpen(false);
          }}
        >
          <div
            className="relative shrink-0"
            style={{ width: graphSize.width * graphZoom, height: graphSize.height * graphZoom }}
          >
            <div
              className="relative"
              style={{
                width: graphSize.width,
                height: graphSize.height,
                transform: `scale(${graphZoom})`,
                transformOrigin: 'top left',
              }}
            >
          <svg className="absolute inset-0 pointer-events-none" style={{ width: graphSize.width, height: graphSize.height }}>
            {linkingFrom && linkPointer && (() => {
              const source = project.nodes.find((node) => node.id === linkingFrom.nodeId);
              if (!source) return null;
              const x1 = source.x + 168;
              const y1 = source.y + 40;
              const x2 = linkPointer.x;
              const y2 = linkPointer.y;
              const cx = (x1 + x2) / 2;
              return (
                <path
                  d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  stroke="var(--ms-accent)"
                  strokeWidth={2.5}
                  strokeDasharray="7 5"
                  opacity={0.95}
                />
              );
            })()}
            {project.edges.map((edge) => {
              const from = project.nodes.find((n) => n.id === edge.fromNodeId);
              const to = project.nodes.find((n) => n.id === edge.toNodeId);
              if (!from || !to) return null;
              const toPortIdx = Math.max(0, to.inputs.indexOf(edge.toPort));
              const x1 = from.x + 168;
              const y1 = from.y + 40;
              const x2 = to.x;
              const y2 = to.y + 38 + toPortIdx * 16;
              const cx = (x1 + x2) / 2;
              return (
                <path
                  key={edge.id}
                  d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  stroke="var(--ms-border-strong)"
                  strokeWidth={1.5}
                />
              );
            })}
          </svg>

          <div className="relative" style={{ width: graphSize.width, height: graphSize.height }}>
            {project.nodes.map((node) => {
              const accent = nodeColor(node.category);
              const selected = selectedNodeId === node.id;
              return (
                <div
                  key={node.id}
                  data-testid={`graph-node-${node.id}`}
                  onPointerDown={(e) => {
                    if ((e.target as HTMLElement).closest('button') || dragRef.current) return;
                    e.preventDefault();
                    dragRef.current = {
                      projectId: project.id,
                      id: node.id,
                      pointerId: e.pointerId,
                      startX: e.clientX,
                      startY: e.clientY,
                      origX: node.x,
                      origY: node.y,
                    };
                    setSelectedNodeId(node.id);
                    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                  }}
                  onLostPointerCapture={(e) =>
                    finishNodeGesture(e.pointerId, 'lostpointercapture')
                  }
                  className="ms-node-card absolute w-[168px] rounded-[2px] border text-[11px] select-none"
                  style={{
                    left: node.x,
                    top: node.y,
                    backgroundColor: 'var(--ms-panel)',
                    borderColor: selected ? accent : 'var(--ms-border-strong)',
                    opacity: node.bypassed ? 0.55 : 1,
                    boxShadow: selected ? `0 0 0 1px ${accent}` : undefined,
                  }}
                >
                  <div
                    className="flex items-center justify-between gap-1 px-2 h-6 border-b"
                    style={{
                      borderColor: 'var(--ms-border)',
                      backgroundColor: 'var(--ms-panel-alt)',
                    }}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: accent }}
                      />
                      <span className="font-medium truncate">{node.title}</span>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleBypass(node.id);
                        }}
                        aria-label={`Bypass ${node.title}`}
                        className="ms-node-control p-0.5 rounded-[1px] hover:bg-white/10 cursor-pointer"
                      >
                        {node.bypassed ? (
                          <EyeOff className="w-2.5 h-2.5" />
                        ) : (
                          <Eye className="w-2.5 h-2.5" />
                        )}
                      </button>
                      {node.category !== 'Input' && node.category !== 'Output' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteNode(node.id);
                          }}
                          aria-label={`Delete ${node.title}`}
                          className="ms-node-control p-0.5 rounded-[1px] text-rose-400 hover:bg-white/10 cursor-pointer"
                        >
                          <Trash2 className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div
                    className="px-2 py-1.5 text-[10px] flex items-start justify-between gap-2"
                    style={{ color: 'var(--ms-text-muted)' }}
                  >
                    <div className="flex flex-col gap-0.5">
                      {node.inputs.length === 0 ? (
                        <span style={{ color: 'var(--ms-text-dim)' }}>src</span>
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
                                  ? `Connect → ${port}`
                                  : connected
                                    ? `Disconnect ${port}`
                                    : `${port}`
                              }
                              className="ms-node-control inline-flex items-center gap-1 text-left cursor-pointer hover:text-white"
                            >
                              <span
                                className="ms-port shrink-0"
                                style={{
                                  borderColor:
                                    connected || linkingFrom
                                      ? 'var(--ms-accent)'
                                      : 'var(--ms-border-strong)',
                                  backgroundColor: connected ? 'var(--ms-accent)' : 'transparent',
                                }}
                              />
                              <span className="font-mono">{port}</span>
                            </button>
                          );
                        })
                      )}
                    </div>

                    <div className="flex flex-col gap-0.5 items-end">
                      {node.outputs.length === 0 ? (
                        <span style={{ color: 'var(--ms-text-dim)' }}>out</span>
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
                                setLinkPointer(null);
                                setLinkingFrom(activeStart ? null : { nodeId: node.id, port });
                              }}
                              title={`Link from ${node.title}.${port}`}
                              className="ms-node-control inline-flex items-center gap-1 cursor-pointer hover:text-white"
                            >
                              <span className="font-mono">{port}</span>
                              <span
                                className="ms-port shrink-0"
                                style={{
                                  backgroundColor: activeStart
                                    ? 'var(--ms-accent)'
                                    : 'var(--ms-port)',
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
        </div>
      </div>

      <div
        className={`ms-node-inspector-panel w-full md:w-56 flex-1 md:flex-none min-h-0 border-t md:border-t-0 md:border-l p-2.5 flex flex-col gap-2 overflow-y-auto shrink-0 ${mobileNodePane === "inspector" ? "flex" : "hidden"} md:flex`}
        style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
      >
        <div className="ms-label">Inspector</div>
        {selectedNode ? (
          <div className="flex flex-col gap-2 text-[11px]">
            <div className="font-medium">{selectedNode.title}</div>
            <div className="font-mono text-[10px]" style={{ color: 'var(--ms-text-dim)' }}>
              {selectedNode.category} · {selectedNode.id}
            </div>

            {selectedNode.category === 'Color' && (
              <>
                <ParamSlider
                  label="Contrast"
                  value={Number(selectedNode.params.contrast ?? 110)}
                  min={50}
                  max={150}
                  unit="%"
                  onChange={(v) => updateNodeParam(selectedNode.id, 'contrast', v)}
                />
                <ParamSlider
                  label="Saturation"
                  value={Number(selectedNode.params.saturation ?? 105)}
                  min={0}
                  max={200}
                  unit="%"
                  onChange={(v) => updateNodeParam(selectedNode.id, 'saturation', v)}
                />
                <ParamSlider
                  label="Exposure"
                  value={Number(selectedNode.params.exposure ?? 0)}
                  min={-2}
                  max={2}
                  step={0.05}
                  onChange={(v) => updateNodeParam(selectedNode.id, 'exposure', v)}
                />
              </>
            )}

            {selectedNode.category === 'Blur' && (
              <ParamSlider
                label="Radius"
                value={Number(selectedNode.params.radius ?? 8)}
                min={0}
                max={40}
                unit="px"
                onChange={(v) => updateNodeParam(selectedNode.id, 'radius', v)}
              />
            )}

            {selectedNode.category === 'Keying' && (
              <>
                <ParamSlider
                  label="Tolerance"
                  value={Number(selectedNode.params.tolerance ?? 0.18)}
                  min={0.01}
                  max={0.6}
                  step={0.01}
                  onChange={(v) => updateNodeParam(selectedNode.id, 'tolerance', v)}
                />
                <ParamSlider
                  label="Softness"
                  value={Number(selectedNode.params.softness ?? 0.08)}
                  min={0}
                  max={0.4}
                  step={0.01}
                  onChange={(v) => updateNodeParam(selectedNode.id, 'softness', v)}
                />
                <ParamSlider
                  label="Spill Kill"
                  value={Number(selectedNode.params.spill ?? 0.55)}
                  min={0}
                  max={1}
                  step={0.05}
                  onChange={(v) => updateNodeParam(selectedNode.id, 'spill', v)}
                />
              </>
            )}

            {selectedNode.category === 'Glow' && (
              <>
                <ParamSlider
                  label="Amount"
                  value={Number(selectedNode.params.amount ?? 0.5)}
                  min={0}
                  max={1}
                  step={0.05}
                  onChange={(v) => updateNodeParam(selectedNode.id, 'amount', v)}
                />
                <ParamSlider
                  label="Radius"
                  value={Number(selectedNode.params.radius ?? 12)}
                  min={1}
                  max={40}
                  unit="px"
                  onChange={(v) => updateNodeParam(selectedNode.id, 'radius', v)}
                />
                <ParamSlider
                  label="Threshold"
                  value={Number(selectedNode.params.threshold ?? 0.6)}
                  min={0}
                  max={1}
                  step={0.05}
                  onChange={(v) => updateNodeParam(selectedNode.id, 'threshold', v)}
                />
              </>
            )}

            {selectedNode.category === 'Stylize' && (
              <>
                <ParamSlider
                  label="Amount"
                  value={Number(selectedNode.params.amount ?? 0.6)}
                  min={0}
                  max={1}
                  step={0.05}
                  onChange={(v) => updateNodeParam(selectedNode.id, 'amount', v)}
                />
                <ParamSlider
                  label="Levels"
                  value={Number(selectedNode.params.levels ?? 8)}
                  min={2}
                  max={32}
                  onChange={(v) => updateNodeParam(selectedNode.id, 'levels', v)}
                />
              </>
            )}

            {selectedNode.category === 'Transform' && (
              <>
                <ParamSlider
                  label="Rotation"
                  value={Number(selectedNode.params.rotation ?? 0)}
                  min={-180}
                  max={180}
                  unit="°"
                  onChange={(v) => updateNodeParam(selectedNode.id, 'rotation', v)}
                />
                <ParamSlider
                  label="Scale"
                  value={Number(selectedNode.params.scale ?? 100)}
                  min={10}
                  max={300}
                  unit="%"
                  onChange={(v) => updateNodeParam(selectedNode.id, 'scale', v)}
                />
              </>
            )}

            {selectedNode.category === 'Merge' && (
              <>
                <label className="flex flex-col gap-1">
                  <span style={{ color: 'var(--ms-text-muted)' }}>Operation</span>
                  <select
                    value={String(selectedNode.params.blend ?? 'Over')}
                    onChange={(e) => updateNodeParam(selectedNode.id, 'blend', e.target.value)}
                    className="px-2 py-1 rounded-[2px] border text-[11px]"
                    style={{
                      backgroundColor: 'var(--ms-panel-alt)',
                      borderColor: 'var(--ms-border)',
                    }}
                  >
                    <option value="Over">Over</option>
                    <option value="Screen">Screen</option>
                    <option value="Multiply">Multiply</option>
                    <option value="Add">Add</option>
                  </select>
                </label>
                <ParamSlider
                  label="Mix"
                  value={Number(selectedNode.params.mix ?? 1)}
                  min={0}
                  max={1}
                  step={0.05}
                  onChange={(v) => updateNodeParam(selectedNode.id, 'mix', v)}
                />
              </>
            )}

            <div className="pt-1 border-t flex flex-col gap-1" style={{ borderColor: 'var(--ms-border)' }}>
              <div className="ms-label">Edges</div>
              {project.edges
                .filter((e) => e.fromNodeId === selectedNode.id || e.toNodeId === selectedNode.id)
                .map((e) => {
                  const otherId =
                    e.fromNodeId === selectedNode.id ? e.toNodeId : e.fromNodeId;
                  const other = project.nodes.find((n) => n.id === otherId);
                  return (
                    <div
                      key={e.id}
                      className="flex items-center justify-between px-1.5 py-1 rounded-[2px] border text-[10px]"
                      style={{
                        borderColor: 'var(--ms-border)',
                        backgroundColor: 'var(--ms-panel-alt)',
                      }}
                    >
                      <span className="truncate font-mono">
                        {e.fromNodeId === selectedNode.id
                          ? `→ ${other?.title}`
                          : `${other?.title} → ${e.toPort}`}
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
            Select a node.
          </div>
        )}

        <div
          className="mt-auto pt-2 border-t text-[10px] font-mono tabular-nums"
          style={{ borderColor: 'var(--ms-border)', color: 'var(--ms-text-dim)' }}
        >
          {graphSummary.connectedToOutput ? '→ Out' : 'unconnected'} · C{' '}
          {(graphSummary.contrastMul * 100).toFixed(0)}% · B {graphSummary.blurPx.toFixed(0)}px
        </div>
      </div>
    </div>
  );
};

function ParamSlider({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="flex flex-col gap-0.5">
      <div className="flex justify-between">
        <span style={{ color: 'var(--ms-text-muted)' }}>{label}</span>
        <span className="font-mono tabular-nums">
          {step < 1 ? value.toFixed(2) : value}
          {unit ?? ''}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="accent-violet-500"
      />
    </label>
  );
}
