import { Graph as DagreGraph, layout as runDagre } from "@dagrejs/dagre";
import { centerOf, outlinePoint, simplifyRoute, type Point } from "./geometry";
import { FILL, type Graph, type GraphEdge, type GraphNode, type PlacedNode, type Skeleton } from "./types";

/** Width in pixels of one line of text at a font size. Injected so layout stays free of the DOM. */
export type Measure = (text: string, fontSize: number) => number;

export const FONT_SIZE = 20;
const LINE_HEIGHT = 1.25;
const TITLE_SIZE = 28;
const TITLE_GAP = 48;
const INK = "#1e1e1e";
/** Most screens are landscape; the direction that lands closest to this wins. */
const TARGET_ASPECT = 1.4;

/** Close enough for tests and for browsers without a 2D canvas: CJK is square, Latin about half. */
export const approximateMeasure: Measure = (text, fontSize) =>
  Array.from(text).reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0x2e7f ? 1 : 0.56), 0) * fontSize;

function wrappedSize(label: string, maxWidth: number, measure: Measure): { width: number; lines: number } {
  let width = 0;
  let lines = 0;
  const space = measure(" ", FONT_SIZE);
  for (const paragraph of label.split("\n")) {
    let current = 0;
    lines += 1;
    for (const word of paragraph.split(" ")) {
      const w = measure(word, FONT_SIZE);
      if (current > 0 && current + space + w > maxWidth) {
        lines += 1;
        current = 0;
      }
      current += (current > 0 ? space : 0) + w;
      // A word wider than the box is broken across lines.
      while (current > maxWidth) {
        lines += 1;
        width = maxWidth;
        current -= maxWidth;
      }
      width = Math.max(width, current);
    }
  }
  return { width, lines };
}

/** A box large enough for its label; ellipses and diamonds only offer part of their area to text. */
export function sizeNode(node: GraphNode, measure: Measure): { width: number; height: number } {
  const { width, lines } = wrappedSize(node.label, node.shape === "diamond" ? 170 : 230, measure);
  const textWidth = width + 28;
  const textHeight = lines * FONT_SIZE * LINE_HEIGHT;
  if (node.shape === "diamond") return { width: Math.max(170, textWidth * 2), height: Math.max(110, (textHeight + 14) * 2) };
  if (node.shape === "ellipse") return { width: Math.max(130, textWidth * 1.45), height: Math.max(72, (textHeight + 14) * 1.45) };
  return { width: Math.max(130, textWidth + 14), height: Math.max(68, textHeight + 34) };
}

interface Routed {
  readonly edge: GraphEdge;
  readonly points: readonly Point[];
}

interface Placement {
  readonly nodes: readonly PlacedNode[];
  readonly routes: readonly Routed[];
}

type Sized = GraphNode & { readonly width: number; readonly height: number };

const extent = (nodes: readonly PlacedNode[]) => ({
  width: Math.max(0, ...nodes.map((n) => n.x + n.width)),
  height: Math.max(0, ...nodes.map((n) => n.y + n.height)),
});

function layered(sized: readonly Sized[], edges: readonly GraphEdge[], rankdir: "TB" | "LR", measure: Measure): Placement {
  const g = new DagreGraph({ multigraph: true });
  g.setGraph({ rankdir, nodesep: 44, ranksep: 84, edgesep: 24 });
  for (const node of sized) g.setNode(node.id, { width: node.width, height: node.height });
  edges.forEach((edge, index) => {
    const label = edge.label ? { width: measure(edge.label, FONT_SIZE) + 16, height: 30, labelpos: "c" as const } : {};
    g.setEdge(edge.from, edge.to, label, String(index));
  });
  runDagre(g);

  // Dagre is free to reverse siblings; read them in the order they were written.
  const across = rankdir === "TB" ? "x" : "y";
  const placed = sized.map((node) => g.node(node.id) as Point & { rank: number });
  const flip = isMostlyReversed(placed.map((p) => ({ rank: p.rank, at: p[across] })));
  const extentAcross = Math.max(...sized.map((node, i) => placed[i][across] + (rankdir === "TB" ? node.width : node.height) / 2));
  const orient = (p: Point): Point => (flip ? { ...p, [across]: extentAcross - p[across] } : p);

  const nodes = sized.map((node, index): PlacedNode => {
    const at = orient(placed[index]);
    return { ...node, x: at.x - node.width / 2, y: at.y - node.height / 2 };
  });
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const routes = edges.map((edge, index): Routed => {
    const laidOut = g.edge(edge.from, edge.to, String(index)) as Point & { points: Point[] };
    const route = laidOut.points.map(orient);
    const from = byId.get(edge.from) as PlacedNode;
    const to = byId.get(edge.to) as PlacedNode;
    if (from === to) return { edge, points: loopRoute(from, orient(laidOut)) };
    const inner = simplifyRoute([centerOf(from), ...route.slice(1, -1), centerOf(to)]);
    return {
      edge,
      points: [
        outlinePoint(from, inner[1]),
        ...inner.slice(1, -1),
        outlinePoint(to, inner[inner.length - 2]),
      ],
    };
  });
  return { nodes, routes };
}

/** True when more neighbours in a rank run against the order they were written in than with it. */
function isMostlyReversed(placed: readonly { rank: number; at: number }[]): boolean {
  const lastInRank = new Map<number, number>();
  let balance = 0;
  for (const { rank, at } of placed) {
    const previous = lastInRank.get(rank);
    if (previous !== undefined) balance += Math.sign(at - previous);
    lastInRank.set(rank, at);
  }
  return balance < 0;
}

const MIN_LOOP = 44;

/** Leaves and re-enters one side of a shape, reaching `far`, where Dagre kept room for the loop. */
function loopRoute(node: PlacedNode, far: Point): Point[] {
  const center = centerOf(node);
  const dx = far.x - center.x;
  const dy = far.y - center.y;
  const sideways = Math.abs(dx) > Math.abs(dy);
  const half = (sideways ? node.width : node.height) / 2;
  const reach = Math.sign(sideways ? dx : dy) * Math.max(half + MIN_LOOP, Math.abs(sideways ? dx : dy));
  const spread = (sideways ? node.height : node.width) / 4;
  const at = (along: number, across: number): Point =>
    sideways ? { x: center.x + along, y: center.y + across } : { x: center.x + across, y: center.y + along };
  const outside = [at(reach, -spread), at(reach, spread)];
  return [outlinePoint(node, outside[0]), ...outside, outlinePoint(node, outside[1])];
}

/** Straight line between two shapes, along the axis through their middles. */
export function directRoute(edge: GraphEdge, from: PlacedNode, to: PlacedNode): Routed {
  return { edge, points: [outlinePoint(from, centerOf(to)), outlinePoint(to, centerOf(from))] };
}

/** Rows of equal cells. `snake` runs every other row backwards so consecutive steps stay adjacent. */
function grid(sized: readonly Sized[], snake: boolean, top = 0): PlacedNode[] {
  const perRow = sized.length <= 4 ? sized.length : Math.max(3, Math.ceil(Math.sqrt(sized.length)));
  const cellWidth = Math.max(...sized.map((n) => n.width)) + 84;
  let y = top;
  const placed: PlacedNode[] = [];
  for (let start = 0; start < sized.length; start += perRow) {
    const row = sized.slice(start, start + perRow);
    const height = Math.max(...row.map((n) => n.height));
    const backwards = snake && (start / perRow) % 2 === 1;
    row.forEach((node, step) => {
      const column = backwards ? perRow - 1 - step : step;
      placed.push({ ...node, x: column * cellWidth + (cellWidth - 84 - node.width) / 2, y: y + (height - node.height) / 2 });
    });
    y += height + 84;
  }
  return placed;
}

function place(graph: Graph, measure: Measure, asSteps: boolean): Placement {
  const sized = graph.nodes.map((node): Sized => ({ ...node, ...sizeNode(node, measure) }));
  if (asSteps) {
    const nodes = grid(sized, true);
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const routes = graph.edges.map((edge) =>
      directRoute(edge, byId.get(edge.from) as PlacedNode, byId.get(edge.to) as PlacedNode),
    );
    return { nodes, routes };
  }
  const linked = new Set(graph.edges.flatMap((edge) => [edge.from, edge.to]));
  const connected = sized.filter((node) => linked.has(node.id));
  const loose = sized.filter((node) => !linked.has(node.id));
  if (connected.length === 0) return { nodes: grid(loose, false), routes: [] };

  const distance = (p: Placement) => {
    const { width, height } = extent(p.nodes);
    return Math.abs(Math.log(width / height / TARGET_ASPECT));
  };
  const best = (["TB", "LR"] as const)
    .map((rankdir) => layered(connected, graph.edges, rankdir, measure))
    .reduce((a, b) => (distance(b) < distance(a) ? b : a));
  if (loose.length === 0) return best;
  return { ...best, nodes: [...best.nodes, ...grid(loose, false, extent(best.nodes).height + 84)] };
}

export function graphSkeletons(graph: Graph, measure: Measure, asSteps = false): Skeleton[] {
  return placementSkeletons(place(graph, measure, asSteps), graph.title);
}

export function placementSkeletons({ nodes, routes }: Placement, title: string | null): Skeleton[] {
  const top = Math.min(0, ...nodes.map((n) => n.y));
  const left = Math.min(...nodes.map((n) => n.x));
  return [
    ...(title ? [titleSkeleton(title, left, top)] : []),
    ...nodes.map((node) => ({
      type: node.shape,
      id: node.id,
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
      backgroundColor: node.fill,
      fillStyle: "solid",
      strokeColor: INK,
      strokeWidth: 2,
      roughness: 1,
      ...(node.shape === "rectangle" ? { roundness: { type: 3 } } : {}),
      ...(node.label ? { label: { text: node.label, fontSize: FONT_SIZE } } : {}),
    })),
    ...routes.map(({ edge, points }, index) => {
      const [start] = points;
      const relative = points.map((p) => [p.x - start.x, p.y - start.y]);
      const xs = relative.map(([x]) => x);
      const ys = relative.map(([, y]) => y);
      return {
        type: "arrow",
        id: `arrow-${index}`,
        x: start.x,
        y: start.y,
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
        points: relative,
        strokeColor: INK,
        strokeWidth: 2,
        roundness: { type: 2 },
        startArrowhead: edge.heads === "both" ? "arrow" : null,
        endArrowhead: edge.heads === "none" ? null : "arrow",
        // Excalidraw re-aims bound arrows and would straighten a loop, so a loop stays unbound.
        ...(edge.from === edge.to ? {} : { start: { id: edge.from }, end: { id: edge.to } }),
        ...(edge.label ? { label: { text: edge.label, fontSize: 16 } } : {}),
      };
    }),
  ];
}

const titleSkeleton = (text: string, x: number, top: number): Skeleton => ({
  type: "text",
  x,
  y: top - TITLE_GAP - TITLE_SIZE * LINE_HEIGHT,
  text,
  fontSize: TITLE_SIZE,
  strokeColor: INK,
});

/** A table of real cells: every cell is a rectangle with its own label. */
export function tableSkeletons(rows: readonly (readonly string[])[], title: string | null, measure: Measure): Skeleton[] {
  const cells = rows.map((row) =>
    row.map((label) => sizeNode({ id: "", label, shape: "rectangle", fill: "" }, measure)),
  );
  const widths = rows[0].map((_, column) => Math.max(...cells.map((row) => row[column].width)));
  const heights = cells.map((row) => Math.max(...row.map((c) => c.height)) - 16);
  const skeletons: Skeleton[] = title ? [titleSkeleton(title, 0, 0)] : [];
  let y = 0;
  rows.forEach((row, rowIndex) => {
    let x = 0;
    row.forEach((label, column) => {
      skeletons.push({
        type: "rectangle",
        x,
        y,
        width: widths[column],
        height: heights[rowIndex],
        backgroundColor: rowIndex === 0 ? FILL.step : "transparent",
        fillStyle: "solid",
        strokeColor: INK,
        strokeWidth: 1,
        roughness: 1,
        ...(label ? { label: { text: label, fontSize: FONT_SIZE } } : {}),
      });
      x += widths[column];
    });
    y += heights[rowIndex];
  });
  return skeletons;
}
