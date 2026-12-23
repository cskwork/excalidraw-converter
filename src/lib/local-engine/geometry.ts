import type { Box, NodeShape, PlacedNode } from "./types";

export interface Point {
  readonly x: number;
  readonly y: number;
}

export const centerOf = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

/** Where a line from the middle of a shape towards `target` crosses its outline. */
export function outlinePoint(node: PlacedNode, target: Point): Point {
  const center = centerOf(node);
  const dx = target.x - center.x;
  const dy = target.y - center.y;
  if (dx === 0 && dy === 0) return center;
  const u = Math.abs(dx) / (node.width / 2);
  const v = Math.abs(dy) / (node.height / 2);
  const reach: Record<NodeShape, number> = { rectangle: Math.max(u, v), ellipse: Math.hypot(u, v), diamond: u + v };
  const t = 1 / reach[node.shape];
  return { x: center.x + dx * t, y: center.y + dy * t };
}

/** Removes route points that barely bend the line, so straight arrows stay straight. */
export function simplifyRoute(points: readonly Point[], tolerance = 6): Point[] {
  const kept: Point[] = [points[0]];
  for (let i = 1; i < points.length - 1; i += 1) {
    const a = kept[kept.length - 1];
    const b = points[i + 1];
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const offset = Math.abs((b.x - a.x) * (a.y - points[i].y) - (a.x - points[i].x) * (b.y - a.y)) / length;
    if (offset > tolerance) kept.push(points[i]);
  }
  kept.push(points[points.length - 1]);
  return kept;
}
