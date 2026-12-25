import { say } from "../i18n";
import { cleanLabel, clip, plural } from "./text-utils";
import {
  fillForDepth,
  FILL,
  MAX_EDGES,
  MAX_NODES,
  UnreadableInputError,
  type GraphEdge,
  type GraphNode,
  type Reading,
} from "./types";

/* ---------- JSON and XML: nested records ---------- */

/** One box: a name, its simple values as lines, and nested records as children. */
interface RecordNode {
  readonly name: string;
  readonly fields: readonly string[];
  readonly children: readonly RecordNode[];
}

const NAME_KEYS = ["name", "title", "label", "id"];
const MAX_FIELDS = 6;
const MAX_FIELD_LENGTH = 48;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

function displayName(value: unknown, fallback: string): string {
  if (!isObject(value) || Array.isArray(value)) return fallback;
  const own = NAME_KEYS.map((key) => value[key]).find((v) => typeof v === "string" || typeof v === "number");
  return own === undefined ? fallback : String(own);
}

/** Children are built on demand (getter) so a deeply nested file cannot exhaust the stack. */
function fromJson(name: string, value: unknown): RecordNode {
  if (!isObject(value)) return { name, fields: [String(value)], children: [] };
  const entries = Array.isArray(value)
    ? value.map((item, index) => [displayName(item, `${name} ${index + 1}`), item] as const)
    : Object.entries(value);
  const simple = entries.filter(([, v]) => !isObject(v));
  const nested = entries.filter(([, v]) => isObject(v));
  return {
    name: Array.isArray(value) ? `${name} (${value.length})` : name,
    fields: Array.isArray(value) ? simple.map(([, v]) => String(v)) : simple.map(([key, v]) => `${key}: ${String(v)}`),
    get children() {
      return nested.map(([key, v]) => fromJson(key, v));
    },
  };
}

function fromXml(element: Element): RecordNode {
  const kids = Array.from(element.children);
  const isLeaf = (el: Element) => el.children.length === 0 && el.attributes.length === 0;
  const leaves = kids.filter(isLeaf);
  const own = kids.length === 0 ? (element.textContent ?? "").trim() : "";
  return {
    name: element.tagName,
    fields: [
      ...Array.from(element.attributes).map((attr) => `${attr.name}: ${attr.value}`),
      ...leaves.map((el) => `${el.tagName}: ${(el.textContent ?? "").trim()}`),
      ...(own ? [own] : []),
    ],
    get children() {
      return kids.filter((el) => !isLeaf(el)).map(fromXml);
    },
  };
}

function recordLabel(record: RecordNode): string {
  // `Pen` already says what `title: Pen` would repeat.
  const fields = record.fields.filter((field) => !NAME_KEYS.some((key) => field === `${key}: ${record.name}`));
  const lines = fields.slice(0, MAX_FIELDS).map((field) => clip(cleanLabel(field), MAX_FIELD_LENGTH));
  const more = fields.length - lines.length;
  return [clip(cleanLabel(record.name), MAX_FIELD_LENGTH), ...lines, ...(more > 0 ? [`+${more} more`] : [])].join("\n");
}

/** Breadth first, so a large file loses its deepest details rather than whole branches. */
function readRecords(root: RecordNode, source: string): Reading {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const queue: { record: RecordNode; parent: string | null; depth: number }[] = [{ record: root, parent: null, depth: 0 }];
  let stopped = false;
  for (let i = 0; i < queue.length; i += 1) {
    if (nodes.length >= MAX_NODES) {
      stopped = true;
      break;
    }
    const { record, parent, depth } = queue[i];
    const id = `n${nodes.length + 1}`;
    nodes.push({ id, label: recordLabel(record), shape: "rectangle", fill: fillForDepth(depth) });
    if (parent) edges.push({ from: parent, to: id, heads: "end" });
    // No more than MAX_NODES can ever be drawn, so there is no point in queueing further.
    if (queue.length <= MAX_NODES) for (const child of record.children) queue.push({ record: child, parent: id, depth: depth + 1 });
  }
  const notes = stopped ? [say(`Stopped at ${MAX_NODES} boxes; deeper levels are left out.`, `상자 ${MAX_NODES}개까지만 그렸습니다. 더 깊은 단계는 뺐습니다.`)] : [];
  return { kind: "graph", source, notes, graph: { title: null, nodes, edges } };
}

export function readJson(text: string, name: string): Reading {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? ` (${clip(error.message, 120)})` : "";
    throw new UnreadableInputError(say(`This isn't valid JSON${reason}. Fix it and try again.`, `JSON 문법이 맞지 않습니다${reason}. 고친 뒤 다시 변환해 주세요.`));
  }
  if (!isObject(data) || Object.keys(data).length === 0) {
    throw new UnreadableInputError(say("This JSON has no objects or lists to draw.", "이 JSON에는 그릴 객체나 목록이 없습니다."));
  }
  const list = Array.isArray(data) ? data : (data.edges ?? data.links);
  if (Array.isArray(list) && list.length > 0 && list.every(isObject)) {
    const named = Array.isArray(data) || !Array.isArray(data.nodes) ? [] : data.nodes.filter(isObject);
    const linked = readLinks(list, named);
    if (linked) return linked;
  }
  return readRecords(fromJson(name, data), say("JSON structure", "JSON 구조"));
}

export function readXml(text: string): Reading {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length > 0) {
    throw new UnreadableInputError(say("This isn't well-formed XML. Check for unclosed tags and try again.", "XML 문법이 맞지 않습니다. 닫히지 않은 태그를 확인한 뒤 다시 변환해 주세요."));
  }
  return readRecords(fromXml(doc.documentElement), say("XML structure", "XML 구조"));
}

/* ---------- Rows: links, hierarchies and tables ---------- */

type Row = Readonly<Record<string, unknown>>;

const FROM_KEYS = ["from", "source"];
const TO_KEYS = ["to", "target", "destination"];
const LINK_LABEL_KEYS = ["label", "relation", "type"];
const ID_KEYS = ["id", "employee_id"];
const PARENT_KEYS = ["parent", "parent_id", "parentid", "manager", "manager_id", "reports_to"];

function findKey(row: Row, names: readonly string[]): string | undefined {
  const keys = Object.keys(row);
  return names.map((name) => keys.find((key) => key.trim().toLowerCase() === name)).find((key) => key !== undefined);
}

const cell = (row: Row, key: string | undefined): string => {
  const value = key === undefined ? undefined : row[key];
  return typeof value === "string" || typeof value === "number" ? cleanLabel(String(value)) : "";
};

/** Rows with from/to columns, or an id with a parent/manager column, are already a graph. */
function readLinks(rows: readonly Row[], namedNodes: readonly Row[]): Reading | null {
  // The person at the top of a JSON list often has no manager key at all.
  const columns: Row = Object.assign({}, ...rows);
  const from = findKey(rows[0], FROM_KEYS);
  const to = findKey(rows[0], TO_KEYS);
  const parent = findKey(columns, PARENT_KEYS);
  const idKey = findKey(columns, ID_KEYS);
  const nameKey = findKey(columns, ["name", "title", "label", "id"]);
  const hierarchical = !(from && to) && parent !== undefined && nameKey !== undefined;
  if (!(from && to) && !hierarchical) return null;

  const labels = new Map<string, string>();
  for (const node of namedNodes) {
    const id = cell(node, findKey(node, ["id", "key", "name"]));
    if (id) labels.set(id, cell(node, findKey(node, ["label", "name", "title", "id"])) || id);
  }
  // A parent cell holds either the id of another row or its name.
  const keyByName = new Map<string, string>();
  const repeated = new Set<string>();
  const merged = new Set<string>();
  const seen = new Set<string>();
  const rowKey = (row: Row) => cell(row, idKey) || cell(row, nameKey);
  if (hierarchical) {
    for (const row of rows) {
      const key = rowKey(row);
      const name = cell(row, nameKey) || key;
      if (!key) continue;
      if (seen.has(key)) merged.add(name);
      seen.add(key);
      labels.set(key, name);
      const known = keyByName.get(name.toLowerCase());
      if (known === undefined) keyByName.set(name.toLowerCase(), key);
      else if (known !== key) repeated.add(name.toLowerCase());
    }
  }
  const ambiguous = new Set<string>();
  const parentKey = (row: Row): string => {
    const value = cell(row, parent);
    if (labels.has(value)) return value;
    const key = keyByName.get(value.toLowerCase());
    if (key !== undefined && repeated.has(value.toLowerCase())) ambiguous.add(labels.get(key) ?? value);
    return key ?? value;
  };

  const nodes = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];
  let overflow = false;
  const nodeId = (key: string): string | null => {
    if (!key) return null;
    const known = nodes.get(key);
    if (known) return known.id;
    if (nodes.size >= MAX_NODES) {
      overflow = true;
      return null;
    }
    const node: GraphNode = { id: `n${nodes.size + 1}`, label: labels.get(key) || key, shape: "rectangle", fill: FILL.step };
    nodes.set(key, node);
    return node.id;
  };

  if (!hierarchical) for (const key of labels.keys()) nodeId(key);
  for (const row of rows) {
    const a = nodeId(hierarchical ? parentKey(row) : cell(row, from));
    const b = nodeId(hierarchical ? rowKey(row) : cell(row, to));
    if (!a || !b) continue;
    if (edges.length >= MAX_EDGES) {
      overflow = true;
      break;
    }
    const label = hierarchical ? "" : cell(row, findKey(row, LINK_LABEL_KEYS));
    edges.push({ from: a, to: b, label: label || undefined, heads: "end" });
  }
  if (edges.length === 0) return null;
  const used = hierarchical ? [idKey, nameKey, parent] : [from, to, findKey(columns, LINK_LABEL_KEYS)];
  const unused = Object.keys(columns).filter((key) => key.trim() !== "" && !used.includes(key));
  return {
    kind: "graph",
    source: hierarchical ? say("parent and child rows", "상위·하위 관계 행") : say("from/to rows", "from/to 행"),
    notes: [
      ...(ambiguous.size > 0 ? [say(`${clip([...ambiguous].join(", "), 80)} names more than one row; linked to the first.`, `이름이 같은 행이 여럿이라 첫 행에 이었습니다: ${clip([...ambiguous].join(", "), 80)}.`)] : []),
      ...(merged.size > 0 ? [say(`${clip([...merged].join(", "), 80)} appears in more than one row; drawn as one box.`, `여러 행에 나오는 이름은 상자 하나로 그렸습니다: ${clip([...merged].join(", "), 80)}.`)] : []),
      ...(unused.length > 0 ? [say(`${plural(unused.length, "column")} left out: ${clip(unused.join(", "), 80)}.`, `쓰지 않은 열 ${unused.length}개: ${clip(unused.join(", "), 80)}.`)] : []),
      ...(overflow ? [say(`Stopped at ${MAX_NODES} boxes or ${MAX_EDGES} arrows.`, `상자 ${MAX_NODES}개, 화살표 ${MAX_EDGES}개까지만 그렸습니다.`)] : []),
    ],
    graph: { title: null, nodes: [...nodes.values()], edges },
  };
}

/** RFC 4180 cells: quotes, doubled quotes, and line breaks inside quotes. */
export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') value += ch;
      else if (text[i + 1] === '"') {
        value += '"';
        i += 1;
      } else quoted = false;
    } else if (ch === '"' && value.trim() === "") {
      quoted = true;
      value = "";
    } else if (ch === delimiter) {
      row.push(value.trim());
      value = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i += 1;
      row.push(value.trim());
      rows.push(row);
      row = [];
      value = "";
    } else value += ch;
  }
  row.push(value.trim());
  rows.push(row);
  return rows.filter((cells) => cells.some((c) => c !== ""));
}

export const MAX_TABLE_ROWS = 40;
export const MAX_TABLE_COLUMNS = 10;

export function readCsv(text: string, title: string | null): Reading {
  const head = text.split(/\r?\n/, 1)[0];
  const delimiter = [",", ";", "\t"].reduce((best, d) => (head.split(d).length > head.split(best).length ? d : best));
  const rows = parseDelimited(text, delimiter);
  if (rows.length === 0) throw new UnreadableInputError(say("This CSV has no rows to draw.", "이 CSV에는 그릴 행이 없습니다."));

  const [header, ...body] = rows;
  if (body.length > 0) {
    const records = body.map((cells) => Object.fromEntries(header.map((key, i) => [key, cells[i] ?? ""])));
    const linked = readLinks(records, []);
    if (linked) return linked;
  }

  const columns = Math.max(...rows.slice(0, MAX_TABLE_ROWS + 1).map((cells) => cells.length));
  const shownColumns = Math.min(columns, MAX_TABLE_COLUMNS);
  const shown = rows
    .slice(0, MAX_TABLE_ROWS + 1)
    .map((cells) => Array.from({ length: shownColumns }, (_, i) => clip(cleanLabel(cells[i] ?? ""), MAX_FIELD_LENGTH)));
  const notes: string[] = [];
  if (rows.length > shown.length) notes.push(say(`Shows the first ${MAX_TABLE_ROWS} of ${plural(body.length, "row")}.`, `${body.length}행 가운데 처음 ${MAX_TABLE_ROWS}행만 그렸습니다.`));
  if (columns > shownColumns) notes.push(say(`Shows the first ${shownColumns} of ${columns} columns.`, `${columns}열 가운데 처음 ${shownColumns}열만 그렸습니다.`));
  return { kind: "table", source: say("CSV rows", "CSV 행"), notes, title, rows: shown };
}

/* ---------- HTML: headings, lists and paragraphs ---------- */

/** Rewrites a page as outline lines. DOMParser documents never run scripts or load resources. */
export function htmlToOutline(html: string): string[] {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script, style, noscript, template, svg").forEach((el) => el.remove());
  const lines: string[] = [];
  for (const el of Array.from(doc.body.querySelectorAll("h1, h2, h3, h4, h5, h6, li, p"))) {
    if (el.tagName === "P" && el.closest("li")) continue;
    const copy = el.cloneNode(true) as Element;
    copy.querySelectorAll("ul, ol").forEach((list) => list.remove());
    const text = (copy.textContent ?? "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    if (el.tagName === "LI") {
      let depth = -1;
      for (let up = el.parentElement; up; up = up.parentElement) if (/^(UL|OL)$/.test(up.tagName)) depth += 1;
      lines.push(`${"  ".repeat(Math.max(0, depth))}${el.parentElement?.tagName === "OL" ? "1." : "-"} ${text}`);
    } else if (el.tagName === "P") lines.push(text, "");
    else lines.push(`${"#".repeat(Number(el.tagName[1]))} ${text}`);
  }
  return lines;
}
