import { say } from "../i18n";
import { FILL, type Skeleton } from "./types";

/**
 * What a converted Mermaid flowchart needs before it reads and edits like one
 * drawn by hand: pale areas behind the shapes, databases that look like
 * databases, and shapes that move one at a time.
 */

const FLOWCHART_FILL: Readonly<Record<string, string>> = {
  rectangle: FILL.step,
  ellipse: FILL.terminal,
  diamond: FILL.decision,
};

const withoutText = (code: string) => code.replace(/"[^"\n]*"/g, '""').replace(/^\s*%%.*$/gm, "");

/** Ids of the nodes written as `db[(Label)]`. */
export function databaseIds(code: string): Set<string> {
  const ids = withoutText(code).matchAll(/(?:^|[^\p{L}\p{N}_])([\p{L}\p{N}_]+(?:[-.][\p{L}\p{N}_]+)*)\[\(/gu);
  return new Set([...ids].map((match) => match[1]));
}

/** Tells about outlines that Excalidraw has no counterpart for. */
export function shapeNotes(code: string): string[] {
  const unusual = /[\p{L}\p{N}_](\{\{|\[\[|\[\/|\[\\|>(?=[^\s|>-][^\n\]]*\]))/u.test(withoutText(code));
  return unusual ? [say("Shapes such as hexagons and subroutines became plain boxes.", "육각형이나 서브루틴 같은 모양은 사각형으로 그렸습니다.")] : [];
}

export function styleFlowchart(elements: readonly object[], code: string): Skeleton[] {
  const databases = databaseIds(code);
  return elements.flatMap((element) => {
    const skeleton = loosen(element as Skeleton);
    if (skeleton.type === "rectangle" && databases.has(String(skeleton.id))) return databaseSkeletons(styleShape(skeleton));
    return [styleShape(skeleton)];
  });
}

/** Mermaid's areas arrive as groups, which would drag everything along with one box. */
function loosen(skeleton: Skeleton): Skeleton {
  const keep = (groups: unknown) => (Array.isArray(groups) ? groups.filter((id) => !String(id).startsWith("subgraph_group_")) : []);
  const label = skeleton.label as Record<string, unknown> | undefined;
  return { ...skeleton, groupIds: keep(skeleton.groupIds), ...(label ? { label: { ...label, groupIds: keep(label.groupIds) } } : {}) };
}

/** Gives uncoloured flowchart shapes the same fills as the other notations; colours set in Mermaid stay. */
function styleShape(skeleton: Skeleton): Skeleton {
  const fill = FLOWCHART_FILL[String(skeleton.type)];
  if (!fill) return skeleton;
  const label = skeleton.label as { text: string; fontSize?: number; verticalAlign?: string } | undefined;
  // Only areas carry their label at the top.
  if (label?.verticalAlign === "top") return { ...skeleton, fillStyle: "solid", strokeWidth: 1, backgroundColor: FILL.area };
  // A diamond offers half its width to the label, and hand-drawn letters run wider than Mermaid expects.
  const smaller = skeleton.type === "diamond" && label ? { label: { ...label, fontSize: 16 } } : {};
  return { fillStyle: "solid", ...skeleton, backgroundColor: skeleton.backgroundColor ?? fill, ...smaller };
}

const ARC_STEPS = 12;

/**
 * A cylinder from native parts: a body with a round bottom, a lid, and between
 * them the box that carries the label and the arrows. They move as one.
 */
function databaseSkeletons(box: Skeleton): Skeleton[] {
  const [x, y, width, height] = [box.x, box.y, box.width, box.height].map(Number);
  const lid = Math.min(24, height * 0.36);
  const side = height - lid;
  const bottom = Array.from({ length: ARC_STEPS + 1 }, (_, i) => {
    const angle = Math.PI - (Math.PI * i) / ARC_STEPS;
    return [width / 2 + (Math.cos(angle) * width) / 2, side + (Math.sin(angle) * lid) / 2];
  });
  const groupIds = [...(box.groupIds as string[]), `database_${String(box.id)}`];
  const label = box.label as Record<string, unknown>;
  const drawn = { ...box, id: undefined, label: undefined, link: undefined, groupIds, customData: { part: "database" } };
  return [
    { ...drawn, type: "line", x, y: y + lid / 2, width, height: side + lid / 2, points: [[0, 0], ...bottom, [width, 0], [0, 0]], roundness: null },
    {
      ...box,
      x: x + 3,
      y: y + lid / 2,
      width: width - 6,
      height: side,
      strokeColor: "transparent",
      groupIds,
      label: { strokeColor: box.strokeColor ?? "#1e1e1e", ...label, groupIds },
    },
    { ...drawn, type: "ellipse", x, y, width, height: lid },
  ].map((part) => JSON.parse(JSON.stringify(part)) as Skeleton);
}
