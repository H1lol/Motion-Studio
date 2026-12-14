export interface GraphNodePosition {
  x: number;
  y: number;
}

export interface GraphCanvasSize {
  width: number;
  height: number;
}

/** Compute the graph's scrollable extent from node positions, not a desktop-sized constant. */
export function getGraphCanvasSize(
  nodes: readonly GraphNodePosition[],
  minWidth = 640,
  minHeight = 360,
  nodeWidth = 220,
  nodeHeight = 200,
): GraphCanvasSize {
  let maxX = 0;
  let maxY = 0;
  for (const node of nodes) {
    if (Number.isFinite(node.x)) maxX = Math.max(maxX, node.x);
    if (Number.isFinite(node.y)) maxY = Math.max(maxY, node.y);
  }
  return {
    width: Math.max(minWidth, Math.ceil(maxX + nodeWidth + 24)),
    height: Math.max(minHeight, Math.ceil(maxY + nodeHeight + 24)),
  };
}

/** Fit graph content into a viewport while avoiding unreadably tiny node cards. */
export function getGraphFitZoom(
  viewportWidth: number,
  viewportHeight: number,
  graphWidth: number,
  graphHeight: number,
  minZoom = 0.35,
  maxZoom = 1,
): number {
  if (![viewportWidth, viewportHeight, graphWidth, graphHeight].every(Number.isFinite)) return 1;
  if (viewportWidth <= 0 || viewportHeight <= 0 || graphWidth <= 0 || graphHeight <= 0) return 1;
  const fit = Math.min(
    (Math.max(1, viewportWidth - 24)) / graphWidth,
    (Math.max(1, viewportHeight - 24)) / graphHeight,
    maxZoom,
  );
  return Math.max(minZoom, Math.min(maxZoom, fit));
}


/** Convert a client pointer position into graph-space coordinates after scrolling and zoom. */
export function clientPointToGraphSpace(
  clientX: number,
  clientY: number,
  viewportLeft: number,
  viewportTop: number,
  scrollLeft: number,
  scrollTop: number,
  zoom: number,
): { x: number; y: number } {
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  if (![clientX, clientY, viewportLeft, viewportTop, scrollLeft, scrollTop].every(Number.isFinite)) {
    return { x: 0, y: 0 };
  }
  return {
    x: (clientX - viewportLeft + scrollLeft) / safeZoom,
    y: (clientY - viewportTop + scrollTop) / safeZoom,
  };
}
