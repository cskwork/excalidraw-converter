import { describe, expect, it } from "vitest";
import { countScene } from "../../convert-client";
import { databaseIds, shapeNotes, styleFlowchart } from "../mermaid-shapes";
import { FILL } from "../types";

const box = (id: string, extra: object = {}) => ({
  id, type: "rectangle", x: 0, y: 0, width: 120, height: 60, groupIds: ["subgraph_group_back"], label: { text: id, groupIds: ["subgraph_group_back"] }, ...extra,
});

describe("Mermaid flowchart shapes", () => {
  it("finds databases, also right after an arrow, and ignores quoted text", () => {
    expect([...databaseIds('api-->user-db[(Users)]\nA---주문[(주문)]\nB["x[(y)]"]')]).toEqual(["user-db", "주문"]);
  });

  it("draws a database from parts that move together and count as one shape", () => {
    const parts = styleFlowchart([box("db")], "db[(Users)]");
    expect(parts.map((part) => part.type)).toEqual(["line", "rectangle", "ellipse"]);
    expect(new Set(parts.map((part) => JSON.stringify(part.groupIds)))).toEqual(new Set(['["database_db"]']));
    expect(countScene(parts)).toEqual({ shapes: 1, arrows: 0 });
    expect(parts[1].id).toBe("db");
  });

  it("keeps areas pale and lets every shape move on its own", () => {
    const [area, api] = styleFlowchart([box("back", { label: { text: "Backend", verticalAlign: "top" } }), box("api")], "flowchart LR");
    expect(area.backgroundColor).toBe(FILL.area);
    expect(api.backgroundColor).toBe(FILL.step);
    expect([area.groupIds, api.groupIds, (api.label as { groupIds: unknown }).groupIds]).toEqual([[], [], []]);
  });

  it("says so when an outline has no counterpart", () => {
    expect(shapeNotes("a[[Queue]] --> b{{Hex}}")).toHaveLength(1);
    expect(shapeNotes("a[One] -->|yes| b{Two}\nb --> c([Three])\nd[(DB)] --> e((x))")).toEqual([]);
  });
});
