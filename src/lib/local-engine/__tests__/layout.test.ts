import { describe, expect, it } from "vitest";
import { outlinePoint, simplifyRoute } from "../geometry";
import { approximateMeasure, graphSkeletons, sizeNode, tableSkeletons } from "../layout";
import { readText } from "../read-input";
import type { PlacedNode, Reading, Skeleton } from "../types";

const draw = (text: string): Skeleton[] => {
  const reading = readText(text) as Extract<Reading, { graph: unknown }>;
  return graphSkeletons(reading.graph, approximateMeasure, reading.kind === "steps");
};
const boxes = (skeletons: Skeleton[]) =>
  skeletons.filter((s) => s.type !== "arrow" && s.type !== "text") as unknown as (PlacedNode & { type: string })[];

function expectNoOverlap(skeletons: Skeleton[]) {
  const all = boxes(skeletons);
  all.forEach((a, i) =>
    all.slice(i + 1).forEach((b) => {
      const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
      expect(apart, `${a.id} overlaps ${b.id}`).toBe(true);
    }),
  );
}

describe("graph layout", () => {
  it.each([
    ["a branching flow with a cycle", "Start -> A -> Ok?\nOk? -> B, C: yes\nOk? -> A: no\nC -> End"],
    ["a tree", "# Root\n- one\n  - two\n  - three\n- four"],
    ["a long run of steps", Array.from({ length: 11 }, (_, i) => `${i + 1}. Step ${i}`).join("\n")],
    ["loose boxes under a flow", "A -> B\nC\nD"],
    ["bullets without a heading", "- a\n- b\n- c\n- d\n- e"],
    ["separate groups", "A -> B\nC -> D"],
  ])("keeps shapes apart in %s", (_, text) => expectNoOverlap(draw(text)));

  it("binds every arrow to shapes that exist and starts it on the outline", () => {
    const skeletons = draw("A -> Ok?\nOk? -> B: yes");
    const byId = new Map(boxes(skeletons).map((b) => [b.id, b]));
    const arrows = skeletons.filter((s) => s.type === "arrow");
    expect(arrows).toHaveLength(2);
    for (const arrow of arrows) {
      const from = byId.get((arrow.start as { id: string }).id);
      expect(byId.has((arrow.end as { id: string }).id)).toBe(true);
      expect(from).toBeDefined();
      const { x, y, width, height } = from as PlacedNode;
      expect(arrow.x as number).toBeGreaterThanOrEqual(x - 0.01);
      expect(arrow.x as number).toBeLessThanOrEqual(x + width + 0.01);
      expect(arrow.y as number).toBeGreaterThanOrEqual(y - 0.01);
      expect(arrow.y as number).toBeLessThanOrEqual(y + height + 0.01);
    }
  });

  it("puts consecutive steps side by side when a row turns", () => {
    const [, , three, four] = boxes(draw("1. a\n2. b\n3. c\n4. d\n5. e"));
    expect(four.y).toBeGreaterThan(three.y);
    expect(four.x + four.width / 2).toBeCloseTo(three.x + three.width / 2);
  });

  it("keeps siblings in the order they were written", () => {
    const at = new Map(boxes(draw("Gateway -> Orders, Payments, Catalog\nOrders, Payments, Catalog -> DB")).map((b) => [b.id, b]));
    const [orders, payments, catalog] = ["n2", "n3", "n4"].map((id) => at.get(id) as PlacedNode);
    const along = (node: PlacedNode) => node.x + node.y;
    expect(along(orders)).toBeLessThan(along(payments));
    expect(along(payments)).toBeLessThan(along(catalog));
  });

  it("places the title above the drawing", () => {
    const [title, ...rest] = draw("# My flow\nA -> B");
    expect(title).toMatchObject({ type: "text", text: "My flow" });
    expect(title.y as number).toBeLessThan(Math.min(...boxes(rest).map((b) => b.y)));
  });

  it("handles an arrow from a box to itself", () => {
    const skeletons = draw("A -> A: retry");
    const loop = skeletons.find((s) => s.type === "arrow");
    const [box] = boxes(skeletons);
    const points = (loop?.points as number[][]).map(([x, y]) => ({ x: (loop?.x as number) + x, y: (loop?.y as number) + y }));
    expect(points).toHaveLength(4);
    // The middle of the loop is clear of the box; both ends touch it.
    const outside = (p: { x: number; y: number }) =>
      Math.max(box.x - p.x, p.x - box.x - box.width, box.y - p.y, p.y - box.y - box.height);
    expect(points.map((p) => Math.round(outside(p)) > 0)).toEqual([false, true, true, false]);
    expect(loop?.start).toBeUndefined();
  });

  it("grows a box for long and unbroken labels", () => {
    const size = (label: string) => sizeNode({ id: "", label, shape: "rectangle", fill: "" }, approximateMeasure);
    expect(size("word ".repeat(30)).height).toBeGreaterThan(size("word").height);
    expect(size("x".repeat(120)).width).toBeLessThan(300);
    expect(size("x".repeat(120)).height).toBeGreaterThan(100);
  });
});

describe("table layout", () => {
  it("lines cells up in columns and leaves empty cells blank", () => {
    const cells = tableSkeletons([["Name", "Qty"], ["A much longer name", ""]], "Stock", approximateMeasure).slice(1);
    expect(cells).toHaveLength(4);
    expect(cells[1].x).toBe(cells[3].x);
    expect(cells[0].width).toBe(cells[2].width);
    expect(cells[3].label).toBeUndefined();
  });
});

describe("geometry", () => {
  const node = (shape: PlacedNode["shape"]): PlacedNode => ({ id: "", label: "", fill: "", shape, x: 0, y: 0, width: 100, height: 100 });
  it("meets each outline where a diagonal line leaves it", () => {
    const target = { x: 150, y: 150 };
    expect(outlinePoint(node("rectangle"), target)).toEqual({ x: 100, y: 100 });
    expect(outlinePoint(node("diamond"), target)).toEqual({ x: 75, y: 75 });
    expect(outlinePoint(node("ellipse"), target).x).toBeCloseTo(85.36, 1);
    expect(outlinePoint(node("ellipse"), { x: 50, y: 50 })).toEqual({ x: 50, y: 50 });
  });

  it("drops only the points that do not bend a route", () => {
    expect(simplifyRoute([{ x: 0, y: 0 }, { x: 50, y: 2 }, { x: 100, y: 0 }])).toHaveLength(2);
    expect(simplifyRoute([{ x: 0, y: 0 }, { x: 50, y: 40 }, { x: 100, y: 0 }])).toHaveLength(3);
  });
});
