import { directRoute, placementSkeletons } from "./layout";
import { splitCrossings } from "./split-crossings";
import {
  MAX_NODES,
  UnreadableInputError,
  type Box,
  type GraphEdge,
  type NodeShape,
  type PlacedNode,
  type Skeleton,
} from "./types";

/**
 * Traces a picture of a diagram: closed shapes become editable shapes, and
 * lines that touch two of them become bound arrows. It works on pixels alone,
 * so text is not read and loose drawings are ignored.
 */

export interface Pixels {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

export interface Trace {
  readonly nodes: readonly PlacedNode[];
  readonly edges: readonly GraphEdge[];
  /** True when lines met in a way that left room for more than one reading. */
  readonly guessed: boolean;
}

/** Neighbouring pixels closer than this belong to the same surface. */
const SAME_SURFACE = 22;
/** ...as long as they stay this close to where the surface began; soft edges would leak otherwise. */
const SURFACE_RANGE = 48;
/** Distance from the background colour that counts as ink. */
const INK_CONTRAST = 40;
const MIN_SHAPE_FIT = 0.9;
/** Outlines, letters and arrows cover little of the area they span. */
const MIN_COVERAGE = 0.4;
/** How much heavier the end with the arrowhead must be. */
const HEAD_EVIDENCE = 1.4;
const TARGET_HEIGHT = 90;

interface Region extends Box {
  readonly pixels: number;
  readonly color: readonly [number, number, number];
  /** Leftmost and rightmost pixel per row, relative to x; holes (labels) are bridged. */
  readonly spans: readonly (readonly [number, number])[];
}

/** Flood fill over every unlabelled pixel that passes `inside`, joining neighbours that `connects` accepts. */
function labelRegions(
  { width, height }: Pixels,
  inside: (pixel: number) => boolean,
  connects: (a: number, b: number, seed: number) => boolean,
): { labels: Int32Array; members: number[][] } {
  const labels = new Int32Array(width * height).fill(-1);
  const members: number[][] = [];
  for (let seed = 0; seed < labels.length; seed += 1) {
    if (labels[seed] !== -1 || !inside(seed)) continue;
    const id = members.length;
    const queue = [seed];
    labels[seed] = id;
    for (let head = 0; head < queue.length; head += 1) {
      const p = queue[head];
      const x = p % width;
      const visit = (n: number) => {
        if (labels[n] === -1 && inside(n) && connects(p, n, seed)) {
          labels[n] = id;
          queue.push(n);
        }
      };
      if (x > 0) visit(p - 1);
      if (x < width - 1) visit(p + 1);
      if (p >= width) visit(p - width);
      if (p < width * (height - 1)) visit(p + width);
    }
    members.push(queue);
  }
  return { labels, members };
}

function describeRegion(members: readonly number[], { data, width }: Pixels): Region {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = 0;
  let maxY = 0;
  const color: [number, number, number] = [0, 0, 0];
  for (const p of members) {
    const x = p % width;
    const y = (p - x) / width;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    for (let c = 0; c < 3; c += 1) color[c] += data[p * 4 + c];
  }
  const spans: [number, number][] = Array.from({ length: maxY - minY + 1 }, () => [Infinity, -1]);
  for (const p of members) {
    const x = p % width;
    const span = spans[(p - x) / width - minY];
    span[0] = Math.min(span[0], x - minX);
    span[1] = Math.max(span[1], x - minX);
  }
  return {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
    pixels: members.length,
    color: [color[0] / members.length, color[1] / members.length, color[2] / members.length],
    spans,
  };
}

/** Half-width of an ideal shape at a row, as a share of the full half-width. `v` runs from -1 to 1. */
const PROFILE: Record<NodeShape, (v: number) => number> = {
  rectangle: () => 1,
  ellipse: (v) => Math.sqrt(Math.max(0, 1 - v * v)),
  diamond: (v) => 1 - Math.abs(v),
};

/** Best matching shape and how well it overlaps the region (intersection over union). */
export function classify(region: Pick<Region, "width" | "height" | "spans">): { shape: NodeShape; fit: number } {
  const half = region.width / 2;
  return (Object.keys(PROFILE) as NodeShape[])
    .map((shape) => {
      let shared = 0;
      let union = 0;
      region.spans.forEach(([left, right], row) => {
        const reach = half * PROFILE[shape](((row + 0.5) / region.height) * 2 - 1);
        const a = half - reach;
        const b = half + reach;
        const overlap = Math.max(0, Math.min(right + 1, b) - Math.max(left, a));
        shared += overlap;
        union += b - a + (right + 1 - left) - overlap;
      });
      return { shape, fit: shared / union };
    })
    .reduce((best, next) => (next.fit > best.fit ? next : best));
}

const spannedArea = (region: Region): number => region.spans.reduce((sum, [l, r]) => sum + (r - l + 1), 0);

function boxOverlap(a: Box, b: Box): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / (a.width * a.height + b.width * b.height - w * h);
}

const contains = (outer: Box, inner: Box): boolean =>
  outer.x <= inner.x &&
  outer.y <= inner.y &&
  outer.x + outer.width >= inner.x + inner.width &&
  outer.y + outer.height >= inner.y + inner.height;

function toHex(color: readonly number[]): string {
  return `#${color.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;
}

interface Shape extends Region {
  readonly shape: NodeShape;
}

function findShapes(image: Pixels, regions: readonly Region[]): Shape[] {
  const minWidth = Math.max(18, image.width * 0.03);
  const minHeight = Math.max(12, image.height * 0.02);
  const shapes: Shape[] = [];
  const candidates = regions
    .filter(
      (r) =>
        r.width >= minWidth &&
        r.height >= minHeight &&
        r.x > 0 &&
        r.y > 0 &&
        r.x + r.width < image.width &&
        r.y + r.height < image.height &&
        r.pixels / spannedArea(r) >= MIN_COVERAGE,
    )
    .sort((a, b) => b.width * b.height - a.width * a.height);
  for (const region of candidates) {
    const { shape, fit } = classify(region);
    if (fit < MIN_SHAPE_FIT) continue;
    // A fill and its outline are the same shape, and letters inside a shape are not shapes.
    const duplicate = shapes.some(
      (other) =>
        boxOverlap(other, region) > 0.7 ||
        (contains(other, region) && region.width * region.height < 0.04 * other.width * other.height),
    );
    if (!duplicate) shapes.push({ ...region, shape });
  }
  return shapes;
}

/** Ink left over once the shapes are masked out; each piece touching two shapes is a connector. */
function findEdges(image: Pixels, shapes: readonly Shape[], isInk: (p: number) => boolean): Pick<Trace, "edges" | "guessed"> {
  const { width, height } = image;
  const mask = new Uint8Array(width * height);
  // Containers hold connectors of their own, so only leaf shapes hide what is under them.
  const leaves = shapes.map((shape, index) => ({ shape, index })).filter(
    ({ shape, index }) => !shapes.some((other, j) => j !== index && contains(shape, other)),
  );
  // Wide enough for the outline: what sticks out would tie together the lines that start along it.
  const pad = Math.max(3, Math.round(Math.max(width, height) * 0.006));
  for (const { shape } of leaves) {
    for (let y = Math.max(0, shape.y - pad); y < Math.min(height, shape.y + shape.height + pad); y += 1) {
      mask.fill(1, y * width + Math.max(0, shape.x - pad), y * width + Math.min(width, shape.x + shape.width + pad));
    }
  }
  const { members: pieces } = labelRegions(image, (p) => mask[p] === 0 && isInk(p), () => true);
  const reach = Math.max(10, Math.round(Math.max(width, height) * 0.016));
  const edges = new Map<string, GraphEdge>();
  let guessed = false;

  const gapAt = (shape: Shape, p: number) => gap(shape, p % width, Math.floor(p / width));

  /** Links the shapes that a piece of ink touches; `area` is where a line may run, gaps included. */
  const connect = (ink: readonly number[], area: readonly number[] = ink): boolean => {
    const touching: Touch[] = leaves
      .map(({ shape, index }) => {
        const nearest = ink.reduce((best, p) => Math.min(best, gapAt(shape, p)), Infinity);
        return { shape, index, nearest, weight: 0 };
      })
      .filter(({ nearest }) => nearest <= reach);
    if (touching.length < 2) return false;
    if (touching.length > 2) guessed = true;
    // An arrowhead leaves more ink beside the shape it points at than a bare line does.
    for (const p of ink) {
      const gaps = touching.map(({ shape }) => gapAt(shape, p));
      const closest = gaps.indexOf(Math.min(...gaps));
      if (gaps[closest] <= touching[closest].nearest + 2 * reach) touching[closest].weight += 1;
    }
    for (const [a, b] of touching.length === 2 ? [touching] : straightestPairs(image, area, touching)) {
      const [tail, head] = a.weight <= b.weight ? [a, b] : [b, a];
      // Where lines share ink the weights mix, and a wrong arrowhead is worse than none.
      const directed = touching.length === 2 && head.weight > tail.weight * HEAD_EVIDENCE;
      const [from, to] = directed || tail.index < head.index ? [tail.index, head.index] : [head.index, tail.index];
      edges.set(`${Math.min(from, to)}-${Math.max(from, to)}`, {
        from: `n${from + 1}`,
        to: `n${to + 1}`,
        heads: directed ? "end" : "none",
      });
    }
    return true;
  };

  const isOutline = (piece: readonly number[]) =>
    leaves.some(({ shape }) => boxOverlap(boundsOf(piece, width), shape) > 0.6);
  const touchedBy = (ink: readonly number[]) =>
    leaves.filter(({ shape }) => ink.some((p) => gapAt(shape, p) <= reach)).map(({ shape }) => shape);
  const lines = pieces.flatMap((piece) => (touchedBy(piece).length > 0 ? splitCrossings(piece, width, reach, touchedBy) : [piece]));
  const loose = lines.filter((piece) => (piece.length < 8 || !connect(piece)) && !isOutline(piece));
  // A label or dashes split a line into pieces, so what is left is joined across small gaps and tried again.
  for (const { pieces: group, area } of joinAcrossGaps(image, loose, Math.round(reach * 0.75))) {
    // Letters may bridge a gap, but only strokes can reach a shape; otherwise captions would become lines.
    const strokes = group.filter((piece) => {
      const bounds = boundsOf(piece, width);
      // A stub that runs into a shape counts, however little of it the mask leaves over.
      const meetsShape = leaves.some(({ shape }) => piece.some((p) => gapAt(shape, p) <= pad + 1));
      return meetsShape || Math.max(bounds.width, bounds.height) >= reach;
    });
    if (strokes.length > 1) connect(strokes.flat(), area);
  }
  return { edges: [...edges.values()], guessed };
}

interface Touch {
  readonly shape: Shape;
  readonly index: number;
  readonly nearest: number;
  weight: number;
}

/**
 * Several lines can still meet in one piece of ink, as under a shared trunk. The pairs whose path
 * through the ink takes the smallest detour are the real lines, so those are
 * accepted first until every shape is connected.
 */
function straightestPairs({ width }: Pixels, area: readonly number[], touching: readonly Touch[]): [Touch, Touch][] {
  const inArea = new Set(area);
  const beside = (touch: Touch, p: number) => gap(touch.shape, p % width, Math.floor(p / width)) <= touch.nearest + 1;
  const pairs: { pair: [Touch, Touch]; detour: number }[] = [];

  touching.forEach((start, i) => {
    const steps = new Map<number, { length: number; source: number }>();
    const queue = area.filter((p) => beside(start, p));
    for (const p of queue) steps.set(p, { length: 0, source: p });
    const open = new Set(touching.slice(i + 1));
    for (let at = 0; at < queue.length && open.size > 0; at += 1) {
      const p = queue[at];
      const { length, source } = steps.get(p) as { length: number; source: number };
      for (const end of open) {
        if (!beside(end, p)) continue;
        open.delete(end);
        const direct = Math.abs((p % width) - (source % width)) + Math.abs(Math.floor(p / width) - Math.floor(source / width));
        pairs.push({ pair: [start, end], detour: length / Math.max(1, direct) });
      }
      for (const next of [p - 1, p + 1, p - width, p + width]) {
        if (!inArea.has(next) || steps.has(next)) continue;
        steps.set(next, { length: length + 1, source });
        queue.push(next);
      }
    }
  });

  const connected = new Set<Touch>();
  return pairs
    .sort((a, b) => a.detour - b.detour)
    .filter(({ pair }) => {
      if (pair.every((touch) => connected.has(touch))) return false;
      pair.forEach((touch) => connected.add(touch));
      return true;
    })
    .map(({ pair }) => pair);
}

function boundsOf(piece: readonly number[], width: number): Box {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, 0, 0];
  for (const p of piece) {
    const x = p % width;
    const y = (p - x) / width;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** Groups pieces of ink whose surroundings, `radius` pixels wide, meet. */
function joinAcrossGaps(image: Pixels, pieces: readonly number[][], radius: number): { pieces: number[][]; area: number[] }[] {
  const { width, height } = image;
  const near = new Uint8Array(width * height);
  for (const piece of pieces) {
    for (const p of piece) {
      const x = p % width;
      const y = (p - x) / width;
      for (let row = Math.max(0, y - radius); row <= Math.min(height - 1, y + radius); row += 1) {
        near.fill(1, row * width + Math.max(0, x - radius), row * width + Math.min(width, x + radius + 1));
      }
    }
  }
  const { labels, members } = labelRegions(image, (p) => near[p] === 1, () => true);
  const groups = new Map<number, number[][]>();
  for (const piece of pieces) {
    const id = labels[piece[0]];
    groups.set(id, [...(groups.get(id) ?? []), piece]);
  }
  return [...groups].map(([id, group]) => ({ pieces: group, area: members[id] }));
}

function gap(box: Box, x: number, y: number): number {
  const dx = Math.max(box.x - x, 0, x - (box.x + box.width - 1));
  const dy = Math.max(box.y - y, 0, y - (box.y + box.height - 1));
  return Math.max(dx, dy);
}

export function traceImage(image: Pixels): Trace {
  const { data, width, height } = image;
  const difference = (a: number, b: number) =>
    Math.max(
      Math.abs(data[a * 4] - data[b * 4]),
      Math.abs(data[a * 4 + 1] - data[b * 4 + 1]),
      Math.abs(data[a * 4 + 2] - data[b * 4 + 2]),
    );
  const { members } = labelRegions(image, () => true, (a, b, seed) => difference(a, b) <= SAME_SURFACE && difference(seed, b) <= SURFACE_RANGE);
  const regions = members.filter((m) => m.length >= 60).map((m) => describeRegion(m, image));
  const largest = regions.reduce<Region | null>((best, r) => (best && best.pixels >= r.pixels ? best : r), null);
  if (!largest) return { nodes: [], edges: [], guessed: false };

  // The background is the surface that runs along the edge of the picture.
  const background =
    regions
      .filter((r) => r.x === 0 || r.y === 0 || r.x + r.width === width || r.y + r.height === height)
      .reduce<Region | null>((best, r) => (best && best.pixels >= r.pixels ? best : r), null) ?? largest;
  const fromBackground = (color: readonly number[]) => Math.max(...color.map((c, i) => Math.abs(c - background.color[i])));
  const isInk = (p: number) => fromBackground([data[p * 4], data[p * 4 + 1], data[p * 4 + 2]]) > INK_CONTRAST;

  const shapes = findShapes(image, regions).slice(0, MAX_NODES);
  if (shapes.length === 0) return { nodes: [], edges: [], guessed: false };
  const { edges, guessed } = findEdges(image, shapes, isInk);

  const heights = shapes.map((s) => s.height).sort((a, b) => a - b);
  const scale = TARGET_HEIGHT / heights[Math.floor(heights.length / 2)];
  const nodes = shapes.map((shape, index): PlacedNode => ({
    id: `n${index + 1}`,
    label: "",
    shape: shape.shape,
    fill: fromBackground(shape.color) < 14 ? "transparent" : toHex(shape.color),
    x: shape.x * scale,
    y: shape.y * scale,
    width: shape.width * scale,
    height: shape.height * scale,
  }));
  return { nodes, edges, guessed };
}

export function traceSkeletons({ nodes, edges }: Pick<Trace, "nodes" | "edges">): Skeleton[] {
  if (nodes.length === 0) {
    throw new UnreadableInputError(
      "No closed shapes were found in this image. Tracing works on clear pictures of boxes, ellipses and diamonds with an unbroken outline.",
    );
  }
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const routes = edges.map((edge) => directRoute(edge, byId.get(edge.from) as PlacedNode, byId.get(edge.to) as PlacedNode));
  return placementSkeletons({ nodes, routes }, null);
}
