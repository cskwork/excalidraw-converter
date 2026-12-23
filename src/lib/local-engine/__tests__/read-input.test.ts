import { describe, expect, it } from "vitest";
import { readDocument, readText } from "../read-input";
import { MAX_NODES, MAX_TEXT_LENGTH, UnreadableInputError, type Graph, type Reading } from "../types";

function graphOf(reading: Reading): Graph {
  if (reading.kind !== "graph" && reading.kind !== "steps") throw new Error(`expected a graph, got ${reading.kind}`);
  return reading.graph;
}

/** Edges as readable strings: "A -yes-> B". */
function links(reading: Reading): string[] {
  const graph = graphOf(reading);
  const label = new Map(graph.nodes.map((node) => [node.id, node.label.split("\n")[0]]));
  return graph.edges.map((e) => `${label.get(e.from)} -${e.label ?? ""}-> ${label.get(e.to)}`);
}

const labels = (reading: Reading) => graphOf(reading).nodes.map((node) => node.label);

describe("arrow notation", () => {
  it("reads chains, labels, decisions and reuses names regardless of case", () => {
    const reading = readText("# Checkout\nStart -> Cart -> Paid?\nPaid? -> Receipt: yes\npaid? -- no --> cart");
    expect(graphOf(reading).title).toBe("Checkout");
    expect(links(reading)).toEqual(["Start --> Cart", "Cart --> Paid?", "Paid? -yes-> Receipt", "Paid? -no-> Cart"]);
    const shapes = Object.fromEntries(graphOf(reading).nodes.map((n) => [n.label, n.shape]));
    expect(shapes).toEqual({ Start: "ellipse", Cart: "rectangle", "Paid?": "diamond", Receipt: "rectangle" });
  });

  it("fans out over lists and keeps lines without an arrow as loose boxes", () => {
    const reading = readText("Gateway -> Orders, Billing & Users\nOrders → DB\nMonitoring");
    expect(links(reading)).toEqual(["Gateway --> Orders", "Gateway --> Billing", "Gateway --> Users", "Orders --> DB"]);
    expect(labels(reading)).toContain("Monitoring");
  });

  it("reads bracketed labels, two-way arrows, wrappers and list marks", () => {
    const reading = readText("- [Web] -[HTTPS]-> (API)\n2. API <-> {Cache}");
    expect(links(reading)).toEqual(["Web -HTTPS-> API", "API --> Cache"]);
    expect(graphOf(reading).edges[1].heads).toBe("both");
    expect(graphOf(reading).nodes.map((n) => n.shape)).toEqual(["rectangle", "ellipse", "diamond"]);
  });

  it("keeps URLs and times whole instead of cutting them at the colon", () => {
    expect(labels(readText("Open https://example.org -> Wait until 10:30"))).toEqual([
      "Open https://example.org",
      "Wait until 10:30",
    ]);
  });

  it("merges a repeated connection and ignores a dangling arrow", () => {
    const reading = readText("A -> B\nA -> B\nC ->");
    expect(links(reading)).toEqual(["A --> B"]);
  });

  it("reads Korean labels", () => {
    expect(links(readText("시작 -> 결제 승인? -> 종료"))).toEqual(["시작 --> 결제 승인?", "결제 승인? --> 종료"]);
  });

  it("caps the drawing and says so", () => {
    const reading = readText(Array.from({ length: 400 }, (_, i) => `a${i} -> a${i + 1}`).join("\n"));
    expect(graphOf(reading).nodes).toHaveLength(MAX_NODES);
    expect(reading.notes.join(" ")).toContain(`Stopped at ${MAX_NODES}`);
  });

  it("stays fast on a hostile line", () => {
    const started = Date.now();
    readText(Array.from({ length: 50 }, () => `${"-- a ".repeat(390)}${"-[".repeat(20)}`).join("\n\n"));
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});

describe("outlines and prose", () => {
  it("branches headings and bullets, and runs numbered siblings in sequence", () => {
    const reading = readText("# Launch\n- Site\n  - Copy\n- Plan:\n  1. Draft\n  2. Review");
    expect(links(reading)).toEqual([
      "Launch --> Site",
      "Site --> Copy",
      "Launch --> Plan",
      "Plan --> Draft",
      "Draft --> Review",
    ]);
  });

  it("turns a flat numbered list under a heading into titled steps", () => {
    const reading = readText("## Onboarding\n1. Sign up\n2) Verify email\n3. Done");
    expect(reading.kind).toBe("steps");
    expect(graphOf(reading).title).toBe("Onboarding");
    expect(labels(reading)).toEqual(["Sign up", "Verify email", "Done"]);
  });

  it("reads one sentence with a colon list as titled steps", () => {
    const reading = readText("Map an online checkout: cart, payment, fraud check and receipt email.");
    expect(graphOf(reading).title).toBe("Map an online checkout");
    expect(labels(reading)).toEqual(["cart", "payment", "fraud check", "receipt email"]);
  });

  it("reads prose sentence by sentence and says so", () => {
    const reading = readText("The user signs up. We send an email! Then they confirm.");
    expect(labels(reading)).toEqual(["The user signs up", "We send an email!", "Then they confirm"]);
    expect(reading.notes.join(" ")).toContain("each sentence");
  });

  it("joins hard-wrapped lines and list continuations", () => {
    const reading = readText(
      "# Notes\n- first point\n  goes on\n- second\n\nA paragraph that is wrapped by hand at about seventy columns\ncontinues here.",
    );
    expect(labels(reading)).toEqual([
      "Notes",
      "first point goes on",
      "second",
      "A paragraph that is wrapped by hand at about seventy columns continues here.",
    ]);
  });

  it("leaves code out, flattens tables, and does not mistake one arrow for a flowchart", () => {
    const reading = readText("# API\n- rename a -> b\n- keep c\n- keep d\n\n```js\nx => y\n```\n| H1 | H2 |\n|---|---|\n| 1 | 2 |");
    expect(labels(reading)).toEqual(["API", "rename a -> b", "keep c", "keep d", "H1 · H2", "1 · 2"]);
    expect(reading.notes).toContain("1 code block left out.");
  });

  it.each(["Hello", "   \n ", "```\ncode only\n```", "# Only a title"])("explains why %j cannot be drawn", (text) => {
    expect(() => readText(text)).toThrow(UnreadableInputError);
  });

  it("notes when long text was cut", () => {
    expect(() => readText("word ".repeat(30_000))).toThrow(/Only the first 100,000 characters were read/);
    const reading = readText("word one.\n".repeat(20_000));
    expect(reading.notes.join(" ")).toContain(MAX_TEXT_LENGTH.toLocaleString("en-US"));
  });
});

describe("Mermaid", () => {
  it("recognises supported diagrams, also inside Markdown", () => {
    expect(readText("flowchart LR\n A-->B")).toMatchObject({ kind: "mermaid" });
    expect(readText("---\ntitle: x\n---\n%% note\nsequenceDiagram\n A->>B: hi")).toMatchObject({ kind: "mermaid" });
    const doc = readText("# Doc\n```mermaid\ngraph TD\n A-->B\n```\ntext\n```mermaid\ngraph TD\n C-->D\n```");
    expect(doc).toMatchObject({ kind: "mermaid", code: "graph TD\n A-->B" });
    expect(doc.notes.join(" ")).toContain("1 more block left out");
  });

  it.each(["graph\n A-->B", "graph;\n A-->B", "graph", "flowchart\n A-->B"])("recognises %j without a direction", (text) => {
    expect(readText(text).kind).toBe("mermaid");
  });

  it("rewrites a semicolon right after the type, which the library refuses", () => {
    expect(readText("%% note\ngraph;\n A-->B;")).toMatchObject({ code: "%% note\ngraph\n\n A-->B;" });
    expect(readText("graph TD; A-->B")).toMatchObject({ code: "graph TD; A-->B" });
  });

  it("refuses types that would come back as a flat picture", () => {
    expect(() => readText("erDiagram\n A ||--o{ B : has")).toThrow(/erDiagram/);
  });

  it("does not claim ordinary sentences", () => {
    expect(readText("graph the results. pie is served.").kind).toBe("steps");
  });
});

describe("pasted JSON", () => {
  it.each([
    '{\n  "name": "Shop",\n  "open": true,\n  "items": 3,\n}',
    '{"a": 1,',
    "{",
    "{ 'a': 1 }",
    "{\n  name: 1\n}",
    "{name: 1}",
    '{ // note\n "a": 1 }',
    '[\n  {"a": 1},\n]',
    '[{"a": 1} {"b": 2}]',
    '["a", "b",]',
    '[["a"], ["b"],]',
    "[1, 2,]",
    '{"a": 1}\n{"a": 2}',
    '{"path": "A -> B",}',
    "[{name: 'x', y: 2}, {name: 'z'}]",
    "{name: 'x', list: [1, 2}",
  ])("explains why %j cannot be drawn", (text) => {
    expect(() => readText(text)).toThrow(/isn't valid JSON/);
  });

  it.each([
    ["[Start] -> [End]", ["Start --> End"]],
    ["{Paid} -> Done", ["Paid --> Done"]],
    ['["Start"] -> {"Paid?"}', ['"Start" --> "Paid?"']],
    ["{Status: paid} -> Done", ["Status: paid --> Done"]],
    ["[1] -> [2]", ["1 --> 2"]],
  ])("still reads %j as arrow notation", (text, expected) => {
    expect(links(readText(text))).toEqual(expected);
  });

  it.each(["[10:30] Alice joins\n[10:31] Bob joins", "[1] First source\n[2] Second source", "[[Home]]\n[[About]]", "{{title}}\n{{body}}"])(
    "still reads %j as notes",
    (text) => {
      expect(graphOf(readText(text)).nodes).toHaveLength(2);
    },
  );

  it.each([
    "[09:00] Kickoff\n[09:30] Design review [Zoom]",
    "[10:30] Standup in [room 4]\n[11:00] Review with [team B]",
    "[INFO: boot]\n[WARN: slow disk]",
    "[TODO: buy milk]\n[DONE: call {home}]",
    "{Note: a} first\n{b}",
    "{Note: a}\n{Note: b}",
  ])("still reads %j as steps, whatever bracket it ends with", (text) => {
    expect(readText(text).kind).toBe("steps");
    expect(graphOf(readText(text)).nodes).toHaveLength(2);
  });

  it("keeps brackets that are not one pair around the whole step", () => {
    expect(labels(readText("[09:00] Kickoff\n[09:30] Design review [Zoom]"))).toEqual(["[09:00] Kickoff", "[09:30] Design review [Zoom]"]);
    expect(labels(readText("[Cart]\n{Paid {today}}"))).toEqual(["Cart", "Paid {today}"]);
  });

  it("still reads three bracketed lines as steps", () => {
    expect(graphOf(readText("[Cart: items]\n[Payment: card]\n[Receipt: email]")).nodes).toHaveLength(3);
  });

  it("does not call long JSON invalid: it points to the File tab, which reads all of it", () => {
    const long = JSON.stringify(Array.from({ length: 3_000 }, (_, i) => ({ id: i, note: "x".repeat(40) })));
    expect(() => readText(long)).toThrow(/longer than 100,000 characters.*File/);
    expect(readDocument("long.json", long).source).toBe("JSON structure");
  });
});

describe("documents", () => {
  it("draws JSON records as boxes with their fields", () => {
    const reading = readDocument("shop.json", JSON.stringify({ name: "Shop", open: true, owner: { id: 7 }, items: [{ title: "Pen" }, 3] }));
    expect(labels(reading)).toEqual(["shop\nname: Shop\nopen: true", "owner\nid: 7", "items (2)\n3", "Pen"]);
  });

  it("draws JSON nodes and edges as the graph they describe", () => {
    const reading = readDocument(
      "g.json",
      JSON.stringify({ nodes: [{ id: "a", label: "Web" }, { id: "b" }, { id: "c" }], edges: [{ source: "a", target: "b", label: "calls" }] }),
    );
    expect(links(reading)).toEqual(["Web -calls-> b"]);
    expect(labels(reading)).toEqual(["Web", "b", "c"]);
  });

  it("survives very deep and very wide JSON", () => {
    const deep = `${'{"a":'.repeat(3_000)}1${"}".repeat(3_000)}`;
    expect(graphOf(readDocument("deep.json", deep)).nodes).toHaveLength(MAX_NODES);
    const wide = JSON.stringify(Array.from({ length: 5_000 }, (_, i) => ({ id: i })));
    const reading = readDocument("wide.json", wide);
    expect(graphOf(reading).nodes).toHaveLength(MAX_NODES);
    expect(reading.notes[0]).toContain("Stopped");
  });

  it.each([
    ["bad.json", "{ nope"],
    ["empty.json", "{}"],
    ["number.json", "42"],
    ["empty.csv", " , \n"],
    ["blank.md", " \n"],
    ["bad.xml", "<a><b></a>"],
  ])("explains why %s cannot be drawn", (name, text) => {
    expect(() => readDocument(name, text)).toThrow(UnreadableInputError);
  });

  it("draws from/to rows and manager rows as graphs", () => {
    expect(links(readDocument("l.csv", "From,To,Label\nA,B,ok\nB,C,"))).toEqual(["A -ok-> B", "B --> C"]);
    expect(links(readDocument("org.csv", "id,name,manager_id\n1,Ann,\n2,Bo,1"))).toEqual(["Ann --> Bo"]);
  });

  it.each([
    ["names", "id,name,manager\n1,Alice,\n2,Bob,Alice\n3,Carol,Alice\n4,Dan,bob"],
    ["ids", "id,name,manager\n1,Alice,\n2,Bob,1\n3,Carol,1\n4,Dan,2"],
    ["employee ids", "employee_id,name,manager_id\n1,Alice,\n2,Bob,1\n3,Carol,1\n4,Dan,2"],
    ["names without an id column", "name,manager\nAlice,\nBob,Alice\nCarol,Alice\nDan,Bob"],
  ])("draws each person once when managers are given as %s", (_, csv) => {
    const reading = readDocument("org.csv", csv);
    expect(labels(reading).sort()).toEqual(["Alice", "Bob", "Carol", "Dan"]);
    expect(links(reading)).toEqual(["Alice --> Bob", "Alice --> Carol", "Bob --> Dan"]);
    expect(reading.notes).toEqual([]);
  });

  it("prefers an id over a name, keeps managers who have no row, and names left-out columns", () => {
    expect(links(readDocument("o.csv", "id,name,manager\n1,2,\n2,Bo,\n3,Cy,2"))).toEqual(["Bo --> Cy"]);
    expect(links(readDocument("o.csv", "id,name,manager\n1,Bo,Zoe"))).toEqual(["Zoe --> Bo"]);
    const reading = readDocument("o.csv", "name,department,manager\nAnn,Ops,\nBo,Ops,Ann");
    expect(reading.notes).toEqual(["1 column left out: department."]);
  });

  it("says when a manager name fits more than one row", () => {
    const reading = readDocument("o.csv", "id,name,manager\n1,Kim,\n2,Kim,\n3,Lee,Kim");
    expect(links(reading)).toEqual(["Kim --> Lee"]);
    expect(reading.notes).toEqual(["Kim names more than one row; linked to the first."]);
  });

  it("says when rows without an id share a name", () => {
    const reading = readDocument("o.csv", "name,manager\nAlex,\nAlex,Pat\nSam,Alex");
    expect(reading.notes).toEqual(["Alex appears in more than one row; drawn as one box."]);
  });

  it("finds the manager key when the first person has none", () => {
    expect(links(readText('[{"name":"Alice"},{"name":"Bob","manager":"Alice"}]'))).toEqual(["Alice --> Bob"]);
  });

  it("draws other CSV as a table, with quotes, separators and limits handled", () => {
    const reading = readDocument("sales.csv", 'Region;Note\r\nNorth;"a; ""b"""\r\nSouth');
    expect(reading).toMatchObject({ kind: "table", title: "sales", rows: [["Region", "Note"], ["North", 'a; "b"'], ["South", ""]] });
    const long = readDocument("long.csv", ["a,b", ...Array.from({ length: 90 }, (_, i) => `${i},x`)].join("\n"));
    expect(long.notes).toEqual(["Shows the first 40 of 90 rows."]);
    const wide = readDocument("wide.csv", Array.from({ length: 14 }, (_, i) => `c${i}`).join(","));
    expect(wide.notes).toEqual(["Shows the first 10 of 14 columns."]);
  });

  it("draws XML elements with attributes and leaf values", () => {
    const reading = readDocument("o.xml", '<order id="9"><total>12</total><line sku="p"><qty>2</qty></line></order>');
    expect(labels(reading)).toEqual(["order\nid: 9\ntotal: 12", "line\nsku: p\nqty: 2"]);
  });

  it("reads HTML headings and nested lists without running anything", () => {
    const html = "<script>window.pwned = 1</script><h1>Trip</h1><ul><li>Pack<ul><li>Socks</li></ul></li><li><p>Go</p></li></ul>";
    expect(links(readDocument("t.html", html))).toEqual(["Trip --> Pack", "Pack --> Socks", "Trip --> Go"]);
    expect("pwned" in window).toBe(false);
  });
});
