import type { Box } from "./types";

/**
 * Takes lines apart where they cross. Ink that crosses is one connected piece,
 * so without this step a line could turn into the other one at the crossing.
 * Each line is continued straight through instead.
 */

/** Opposite arms may bend this much at a crossing and still be one line. */
const MAX_BEND = Math.PI / 6;
/** Two lines closer in angle than this may be one line drawn twice. */
const MIN_ANGLE = Math.PI / 7;
const AXIS_TOLERANCE = Math.PI / 18;

interface Arm {
  readonly angle: number;
  readonly pixel: number;
}

interface Crossing {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  /** Sorted by angle, so arms 0 and 2 are one line and arms 1 and 3 the other. */
  readonly arms: readonly Arm[];
  readonly bend: number;
}

const turn = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** Offsets just outside a circle, ordered by angle. */
function ringOf(radius: number): { dx: number; dy: number; angle: number }[] {
  const ring: { dx: number; dy: number; angle: number }[] = [];
  for (let dy = -radius - 2; dy <= radius + 2; dy += 1) {
    for (let dx = -radius - 2; dx <= radius + 2; dx += 1) {
      const distance = Math.hypot(dx, dy);
      if (distance > radius && distance <= radius + 1.5) ring.push({ dx, dy, angle: Math.atan2(dy, dx) });
    }
  }
  return ring.sort((a, b) => a.angle - b.angle);
}

export function splitCrossings(
  piece: readonly number[],
  width: number,
  reach: number,
  touchedBy: (ink: readonly number[]) => readonly Box[],
): number[][] {
  const ink = new Set(piece);
  const has = (x: number, y: number) => x >= 0 && x < width && ink.has(y * width + x);

  let crossings: Crossing[] = [];
  // A small circle still fits where another line or an arrowhead is close to the crossing.
  for (const radius of [Math.round(reach * 0.75), Math.round(reach / 2)]) {
    const ring = ringOf(radius);
    const found = piece
      .map((p) => crossingAt(p % width, Math.floor(p / width), radius, ring, has, width))
      .filter((crossing) => crossing !== null)
      .sort((a, b) => a.bend - b.bend);
    for (const next of found) {
      if (crossings.every((c) => Math.hypot(c.x - next.x, c.y - next.y) > c.radius + next.radius)) crossings.push(next);
    }
  }
  if (crossings.length === 0) return [[...piece]];

  const arms = segmentsBetween(piece, width, crossings);
  const inkOf = (arm: Arm) => arms.segments[arms.labels.get(arm.pixel) ?? -1] ?? [];
  crossings = crossings.filter((crossing) => {
    // The corners of a solid arrowhead stick out of the circle as well, but lines go on.
    const goesOn = (arm: Arm) =>
      inkOf(arm).some((p) => Math.hypot((p % width) - crossing.x, Math.floor(p / width) - crossing.y) > 2 * crossing.radius);
    return crossing.arms.every(goesOn) && !isTrunk(crossing, (arm) => touchedBy(inkOf(arm)));
  });
  if (crossings.length === 0) return [[...piece]];

  const { labels, segments } = segmentsBetween(piece, width, crossings);
  const line = segments.map((_, i) => i);
  const find = (i: number): number => (line[i] === i ? i : find(line[i]));
  const bridges: { segment: number; pixels: number[] }[] = [];
  for (const { x, y, radius, arms: [a, b, c, d] } of crossings) {
    for (const [one, other] of [[a, c], [b, d]]) {
      const [from, to] = [labels.get(one.pixel), labels.get(other.pixel)];
      if (from === undefined || to === undefined) continue;
      line[find(from)] = find(to);
      bridges.push({ segment: to, pixels: chord(one, other, x, y, radius, has, width) });
    }
  }
  const lines = new Map<number, Set<number>>();
  const add = (segment: number, pixels: readonly number[]) => {
    const key = find(segment);
    const whole = lines.get(key) ?? new Set<number>();
    for (const p of pixels) whole.add(p);
    lines.set(key, whole);
  };
  segments.forEach((pixels, i) => add(i, pixels));
  bridges.forEach(({ segment, pixels }) => add(segment, pixels));
  return [...lines.values()].map((pixels) => [...pixels]);
}

function crossingAt(
  x: number,
  y: number,
  radius: number,
  ring: ReturnType<typeof ringOf>,
  has: (x: number, y: number) => boolean,
  width: number,
): Crossing | null {
  const hits = ring.filter(({ dx, dy }) => has(x + dx, y + dy));
  if (hits.length < 4) return null;
  // Start at a gap, so that no arm is counted at both ends of the circle.
  const apart = 2.5 / radius;
  const start = hits.findIndex((hit, i) => turn(hit.angle, hits.at(i - 1)?.angle ?? 0) > apart);
  if (start < 0) return null;
  const groups: (typeof hits)[] = [];
  let previous: number | null = null;
  for (const hit of [...hits.slice(start), ...hits.slice(0, start)]) {
    if (previous === null || turn(hit.angle, previous) > apart) groups.push([]);
    groups[groups.length - 1].push(hit);
    previous = hit.angle;
  }
  if (groups.length !== 4) return null;

  const arms = groups.map((group): Arm => {
    const middle = group[Math.floor(group.length / 2)];
    return { angle: middle.angle, pixel: (y + middle.dy) * width + x + middle.dx };
  });
  const bends = [Math.PI - turn(arms[0].angle, arms[2].angle), Math.PI - turn(arms[1].angle, arms[3].angle)];
  if (Math.max(...bends) > MAX_BEND) return null;
  if (arms.some((arm, i) => turn(arm.angle, arms[(i + 1) % 4].angle) < MIN_ANGLE)) return null;
  // Every arm has to run from the centre; ink that only passes by does not cross here.
  const joined = arms.every(({ angle }) => {
    for (let r = 1; r <= radius; r += 1) {
      const [px, py] = [Math.round(x + Math.cos(angle) * r), Math.round(y + Math.sin(angle) * r)];
      if (!has(px, py) && !has(px + 1, py) && !has(px - 1, py) && !has(px, py + 1) && !has(px, py - 1)) return false;
    }
    return true;
  });
  return joined ? { x, y, radius, arms, bend: bends[0] + bends[1] } : null;
}

/** The connected ink that is left once the crossings themselves are cut out. */
function segmentsBetween(piece: readonly number[], width: number, crossings: readonly Crossing[]) {
  const outside = new Set(
    piece.filter((p) => crossings.every(({ x, y, radius }) => Math.hypot((p % width) - x, Math.floor(p / width) - y) > radius)),
  );
  const labels = new Map<number, number>();
  const segments: number[][] = [];
  for (const seed of outside) {
    if (labels.has(seed)) continue;
    const segment = [seed];
    labels.set(seed, segments.length);
    for (let head = 0; head < segment.length; head += 1) {
      const p = segment[head];
      const x = p % width;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const next = p + dy * width + dx;
          if (x + dx < 0 || x + dx >= width || !outside.has(next) || labels.has(next)) continue;
          labels.set(next, segments.length);
          segment.push(next);
        }
      }
    }
    segments.push(segment);
  }
  return { labels, segments };
}

/**
 * A trunk that meets the bar above several children looks like a crossing too.
 * The bar gives it away: it is level, and all it leads to lies on one side of it.
 */
function isTrunk({ x, y, arms }: Crossing, touchedBy: (arm: Arm) => readonly Box[]): boolean {
  return [[arms[0], arms[2]], [arms[1], arms[3]]].some(([one, other]) => {
    const slant = Math.abs(Math.sin(one.angle));
    const level = slant < Math.sin(AXIS_TOLERANCE);
    if (!level && slant < Math.cos(AXIS_TOLERANCE)) return false;
    const ends = [touchedBy(one), touchedBy(other)];
    if (ends.some((boxes) => boxes.length === 0)) return false;
    const boxes = ends.flat();
    return level
      ? boxes.every((box) => box.y > y) || boxes.every((box) => box.y + box.height < y)
      : boxes.every((box) => box.x > x) || boxes.every((box) => box.x + box.width < x);
  });
}

/** Ink along the straight way between two arms. */
function chord(
  one: Arm,
  other: Arm,
  x: number,
  y: number,
  radius: number,
  has: (x: number, y: number) => boolean,
  width: number,
): number[] {
  const pixels: number[] = [];
  for (const { angle } of [one, other]) {
    for (let r = 0; r <= radius + 1; r += 1) {
      const [cx, cy] = [Math.round(x + Math.cos(angle) * r), Math.round(y + Math.sin(angle) * r)];
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) if (has(cx + dx, cy + dy)) pixels.push((cy + dy) * width + cx + dx);
      }
    }
  }
  return pixels;
}
