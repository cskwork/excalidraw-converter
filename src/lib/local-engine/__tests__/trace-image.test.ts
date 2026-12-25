import { describe, expect, it } from "vitest";
import { traceImage, traceSkeletons, writtenShapes, type Pixels } from "../trace-image";
import { UnreadableInputError, type NodeShape } from "../types";

type Rgb = readonly [number, number, number];
const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [20, 20, 20];

/** Paints flat test pictures without a canvas. */
class Picture implements Pixels {
  readonly data: Uint8ClampedArray;
  constructor(readonly width: number, readonly height: number, paper: Rgb = WHITE) {
    this.data = new Uint8ClampedArray(width * height * 4);
    this.paint(() => true, paper);
  }
  paint(inside: (x: number, y: number) => boolean, color: Rgb): this {
    for (let y = 0; y < this.height; y += 1)
      for (let x = 0; x < this.width; x += 1)
        if (inside(x, y)) this.data.set([...color, 255], (y * this.width + x) * 4);
    return this;
  }
  shape(kind: NodeShape, cx: number, cy: number, w: number, h: number, fill: Rgb, outline: Rgb | null = BLACK): this {
    const within = (grow: number) => (x: number, y: number) => {
      const u = Math.abs(x - cx) / (w / 2 + grow);
      const v = Math.abs(y - cy) / (h / 2 + grow);
      return kind === "rectangle" ? Math.max(u, v) <= 1 : kind === "ellipse" ? Math.hypot(u, v) <= 1 : u + v <= 1;
    };
    if (outline) this.paint(within(3), outline);
    return this.paint(within(0), fill);
  }
  /** Horizontal line; `head` draws a solid arrowhead at x2. */
  line(x1: number, x2: number, y: number, head = false): this {
    this.paint((x, py) => x >= Math.min(x1, x2) && x <= Math.max(x1, x2) && Math.abs(py - y) <= 1, BLACK);
    const away = Math.sign(x1 - x2);
    if (head) this.paint((x, py) => (x - x2) * away >= 0 && (x - x2) * away <= 12 && Math.abs(py - y) <= ((x - x2) * away) / 2, BLACK);
    return this;
  }
}

describe("writtenShapes", () => {
  it("lists shapes with writing in reading order and leaves empty ones and containers out", () => {
    const words = (cx: number, cy: number) => (x: number, y: number) => Math.abs(x - cx) < 24 && Math.abs(y - cy) < 6 && x % 8 < 4;
    const picture = new Picture(600, 400);
    for (const [cx, cy] of [[450, 100], [120, 104], [120, 300], [450, 300]]) picture.shape("rectangle", cx, cy, 130, 60, WHITE);
    for (const [cx, cy] of [[450, 100], [120, 104], [450, 300]]) picture.paint(words(cx, cy), BLACK);
    const places = writtenShapes(traceImage(picture)).map(({ area }) => [area.x < 300 ? "left" : "right", area.y < 200 ? "top" : "bottom"].join(" "));
    expect(places).toEqual(["left top", "right top", "right bottom"]);
  });

  it("fills unfilled shapes with paper, so a tap inside selects them", () => {
    const [box] = traceSkeletons(traceImage(new Picture(300, 200).shape("rectangle", 150, 100, 120, 60, WHITE)));
    expect(box.backgroundColor).toBe("#ffffff");
  });
});

describe("traceImage", () => {
  it("tells rectangles, ellipses and diamonds apart and keeps their fill", () => {
    const { nodes } = traceImage(
      new Picture(600, 200)
        .shape("rectangle", 100, 100, 140, 70, [165, 216, 255])
        .shape("ellipse", 300, 100, 140, 80, WHITE)
        .shape("diamond", 500, 100, 140, 90, [255, 236, 153]),
    );
    const found = nodes.map((n) => [n.shape, n.fill]).sort();
    expect(found).toEqual([
      ["diamond", "#ffec99"],
      ["ellipse", "transparent"],
      ["rectangle", "#a5d8ff"],
    ]);
  });

  it("points an arrow at the end with the arrowhead, in either direction", () => {
    const picture = () =>
      new Picture(600, 200).shape("rectangle", 100, 100, 120, 60, WHITE).shape("rectangle", 450, 100, 120, 60, WHITE);
    const direction = (image: Pixels) => {
      const { nodes, edges } = traceImage(image);
      expect(edges).toHaveLength(1);
      const x = (id: string) => nodes.find((n) => n.id === id)?.x as number;
      return { heads: edges[0].heads, right: x(edges[0].to) > x(edges[0].from) };
    };
    expect(direction(picture().line(170, 382, 100, true))).toEqual({ heads: "end", right: true });
    expect(direction(picture().line(380, 168, 100, true))).toEqual({ heads: "end", right: false });
    expect(direction(picture().line(170, 382, 100)).heads).toBe("none");
  });

  it("joins a line that a label or dashes interrupt, but not a caption", () => {
    const picture = () =>
      new Picture(600, 200).shape("rectangle", 80, 100, 110, 60, WHITE).shape("rectangle", 500, 100, 110, 60, WHITE);
    const letters = (from: number, to: number) => (x: number, y: number) => x > from && x < to && y > 95 && y < 105 && x % 8 < 5;
    const labelled = traceImage(picture().line(140, 270, 100).paint(letters(276, 310), BLACK).line(316, 440, 100, true));
    expect(labelled.edges).toHaveLength(1);
    expect(labelled.edges[0].heads).toBe("end");
    const dashed = picture();
    for (let x = 140; x < 445; x += 20) dashed.line(x, x + 12, 100);
    expect(traceImage(dashed).edges).toHaveLength(1);
    expect(traceImage(picture().paint(letters(144, 436), BLACK)).edges).toHaveLength(0);
  });

  it("separates two lines that cross", () => {
    const picture = new Picture(500, 400);
    for (const [cx, cy] of [[80, 60], [420, 60], [80, 340], [420, 340]]) picture.shape("rectangle", cx, cy, 100, 60, WHITE);
    const along = (x: number, y: number, slope: number) => Math.abs(y - 200 - slope * (x - 250)) <= 2 && y >= 92 && y <= 308;
    picture.paint((x, y) => along(x, y, 1) || along(x, y, -1), BLACK);
    const { nodes, edges } = traceImage(picture);
    const corner = (id: string) => {
      const node = nodes.find((n) => n.id === id);
      return `${(node?.y ?? 0) < 200 ? "top" : "bottom"} ${(node?.x ?? 0) < 200 ? "left" : "right"}`;
    };
    expect(edges.map((e) => [corner(e.from), corner(e.to)].sort().join(" - ")).sort()).toEqual([
      "bottom left - top right",
      "bottom right - top left",
    ]);
  });

  /** Connections as "column,row - column,row", counted in shapes from the top left of a 3 by 2 grid. */
  const links = (image: Pixels) => {
    const { nodes, edges, guessed } = traceImage(image);
    const place = (id: string) => {
      const node = nodes.find((n) => n.id === id) ?? { x: 0, y: 0 };
      const rank = (axis: "x" | "y") => [...new Set(nodes.map((n) => Math.round(n[axis] / 40)))].sort((a, b) => a - b).indexOf(Math.round(node[axis] / 40));
      return `${rank("x")},${rank("y")}`;
    };
    return { guessed, edges: edges.map((e) => [place(e.from), place(e.to)].sort().join(" - ")).sort() };
  };
  const grid = (...places: [number, number][]) => {
    const picture = new Picture(700, 400);
    for (const [cx, cy] of places) picture.shape("rectangle", cx, cy, 100, 60, WHITE);
    return picture;
  };
  const stroke = (picture: Picture, ...points: [number, number][]) => {
    points.slice(1).forEach(([x2, y2], i) => {
      const [x1, y1] = points[i];
      const length = Math.hypot(x2 - x1, y2 - y1);
      picture.paint((x, y) => {
        const along = Math.min(1, Math.max(0, ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / length ** 2));
        return Math.hypot(x - x1 - along * (x2 - x1), y - y1 - along * (y2 - y1)) <= 1.5;
      }, BLACK);
    });
    return picture;
  };

  it("follows a line through a crossing when a label interrupts it", () => {
    const picture = grid([300, 60], [600, 60], [100, 340], [500, 340]);
    // The far line bends before the crossing, and the near one is cut by its label above it.
    stroke(picture, [600, 92], [600, 170], [560, 220], [130, 308]);
    stroke(picture, [310, 92], [361, 152]);
    stroke(picture, [386, 181], [490, 308]);
    picture.paint((x, y) => x > 345 && x < 405 && y > 160 && y < 172 && x % 9 < 5, BLACK);
    // The labelled line is not tied to the other line's shape.
    expect(links(picture)).toEqual({ guessed: false, edges: ["0,1 - 3,0", "1,0 - 2,1"] });
  });

  it("keeps two straight lines apart when they cross at a right angle", () => {
    const picture = grid([350, 60], [80, 200], [620, 200], [350, 340]);
    stroke(picture, [350, 92], [350, 308]);
    stroke(picture, [132, 200], [568, 200]);
    expect(links(picture)).toEqual({ guessed: false, edges: ["0,1 - 2,1", "1,0 - 1,2"] });
  });

  it("reads a shared trunk as parent and children, and says it was a guess", () => {
    const picture = grid([350, 60], [100, 340], [350, 340], [600, 340]);
    stroke(picture, [350, 92], [350, 308]);
    stroke(picture, [100, 308], [100, 200], [600, 200], [600, 308]);
    expect(links(picture)).toEqual({ guessed: true, edges: ["0,1 - 1,0", "1,0 - 1,1", "1,0 - 2,1"] });
  });

  it("finds solid shapes without an outline, also on dark paper", () => {
    const { nodes } = traceImage(
      new Picture(400, 160, [24, 24, 30])
        .shape("rectangle", 100, 80, 120, 60, [90, 130, 220], null)
        .shape("rectangle", 290, 80, 120, 60, [60, 160, 90], null),
    );
    expect(nodes.map((n) => n.fill).sort()).toEqual(["#3ca05a", "#5a82dc"]);
  });

  it("does not leak out of a shape through a soft edge", () => {
    const picture = new Picture(400, 200).shape("rectangle", 200, 100, 160, 80, [165, 216, 255]);
    // A gap in the outline where fill fades into paper in steps of 15 levels.
    for (let step = 0; step <= 6; step += 1) {
      picture.paint((x, y) => y > 90 && y < 100 && x === 280 + step, [165 + step * 15, 216 + step * 6, 255]);
    }
    expect(traceImage(picture).nodes.map((n) => n.shape)).toEqual(["rectangle"]);
  });

  it("ignores labels inside shapes and stray lines outside them", () => {
    const { nodes, edges } = traceImage(
      new Picture(400, 200)
        .shape("rectangle", 120, 100, 180, 90, WHITE)
        .paint((x, y) => x > 60 && x < 180 && y > 92 && y < 108 && x % 9 < 4, BLACK)
        .line(260, 380, 60, true),
    );
    expect(nodes).toHaveLength(1);
    expect(edges).toHaveLength(0);
  });

  it("keeps a frame around other shapes and still links what is inside", () => {
    const { nodes, edges } = traceImage(
      new Picture(600, 300)
        .shape("rectangle", 300, 150, 520, 240, WHITE)
        .shape("rectangle", 140, 150, 110, 60, WHITE)
        .shape("rectangle", 450, 150, 110, 60, WHITE)
        .line(200, 390, 150, true),
    );
    expect(nodes).toHaveLength(3);
    expect(edges).toHaveLength(1);
    expect(edges.flatMap((e) => [e.from, e.to])).not.toContain(nodes[0].id);
  });

  /** A box drawn with four strokes that stop `gap` pixels short of the next corner. */
  const openBox = (picture: Picture, cx: number, cy: number, w: number, h: number, gap: number) => {
    const [l, r, t, b] = [cx - w / 2, cx + w / 2, cy - h / 2, cy + h / 2];
    stroke(picture, [l, t], [r - gap, t]);
    stroke(picture, [r, t], [r, b - gap]);
    stroke(picture, [r, b], [l + gap, b]);
    return stroke(picture, [l, b], [l, t + gap]);
  };

  it.each([0, 6, 12])("reads hand-drawn boxes whose corners stay open by %i, also in a ring of arrows", (opening) => {
    const picture = new Picture(700, 400);
    for (const [cx, cy] of [[120, 80], [580, 80], [120, 320], [580, 320]]) {
      openBox(picture, cx, cy, 130, 70, opening).paint((x, y) => Math.abs(x - cx) < 24 && Math.abs(y - cy) < 6 && x % 8 < 4, BLACK);
    }
    picture.line(192, 506, 80, true).line(508, 194, 320, true);
    stroke(picture, [580, 122], [580, 278]);
    stroke(picture, [120, 278], [120, 122]);
    expect(traceImage(picture).missed, `corners open by ${opening}`).toBe(0);
    expect(links(picture)).toEqual({ guessed: false, edges: ["0,0 - 0,1", "0,0 - 1,0", "0,1 - 1,1", "1,0 - 1,1"] });
  });

  it("does not take the paper between two arrows for a box", () => {
    const picture = new Picture(700, 300);
    openBox(picture, 120, 150, 140, 100, 12);
    openBox(picture, 580, 150, 140, 100, 12);
    picture.line(196, 502, 120, true).line(504, 198, 180, true);
    expect(traceImage(picture).nodes).toHaveLength(2);
  });

  it("keeps a box that was drawn askew", () => {
    const picture = new Picture(400, 240);
    stroke(picture, [80, 90], [320, 70], [326, 160], [84, 178], [80, 90]);
    expect(traceImage(picture).nodes.map((n) => n.shape)).toEqual(["rectangle"]);
  });

  it("does not report outline scraps or a line drawn twice as missing", () => {
    const picture = new Picture(700, 300);
    for (const cx of [120, 580]) {
      picture.shape("rectangle", cx, 150, 140, 100, WHITE);
      stroke(picture, [cx - 50, 91], [cx + 30, 91]);
    }
    picture.line(194, 506, 150, true);
    stroke(picture, [260, 155], [400, 155]);
    expect(traceImage(picture)).toMatchObject({ missed: 0, edges: [{ heads: "end" }] });
    // Words beside the line are reported.
    picture.paint((x, y) => x > 320 && x < 380 && y > 108 && y < 122 && x % 8 < 5, BLACK);
    expect(traceImage(picture).missed).toBe(1);
  });

  it("counts what it could not copy and does not link neighbours through it", () => {
    const picture = new Picture(400, 700).shape("rectangle", 200, 80, 160, 70, WHITE).shape("rectangle", 200, 620, 160, 70, WHITE);
    stroke(picture, [280, 300], [120, 300], [120, 400], [280, 400]);
    stroke(picture, [200, 119], [200, 300]);
    stroke(picture, [200, 400], [200, 581]);
    const { edges, missed, nodes } = traceImage(picture);
    expect(nodes).toHaveLength(2);
    expect(edges).toEqual([]);
    expect(missed).toBeGreaterThan(0);
  });

  it("explains an image without any closed shape", () => {
    const trace = traceImage(new Picture(200, 100).line(20, 180, 50));
    expect(trace.nodes).toEqual([]);
    expect(() => traceSkeletons(trace)).toThrow(UnreadableInputError);
  });
});
