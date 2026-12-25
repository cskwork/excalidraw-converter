import { say } from "../i18n";
import { cleanLabel, plural } from "./text-utils";
import { FILL, MAX_EDGES, MAX_NODES, type GraphEdge, type GraphNode, type NodeShape, type Reading } from "./types";

/**
 * Arrow notation: `A -> B -> C`, `A -> B: label`, `A -- label --> B`,
 * `A <-> B`, and lists on either side (`Gateway -> Orders, Billing`).
 */
const ARROW = /\s*(?:--\s+([^<>]*?\S)\s+--?>|-\[([^\]]+)\]->|(<-{1,2}>|↔)|[-=]{1,3}>|→|⇒|➔|➜|⟶)\s*/g;
const MAX_LINE = 2_000;
const LIST_MARK = /^\s*(?:[-*+•]|\d+[.)])\s+/;
const HEADING = /^\s*#{1,6}\s+(.*)$/;
const TERMINAL = /^(start|begin|end|done|finish(ed)?|stop|시작|끝|종료|완료)$/i;

export function hasArrow(line: string): boolean {
  if (line.length > MAX_LINE) return false;
  return splitArrows(line).links.length > 0;
}

interface Link {
  readonly label?: string;
  readonly both: boolean;
}

function splitArrows(line: string): { parts: string[]; links: Link[] } {
  const body = line.replace(LIST_MARK, "");
  const parts: string[] = [];
  const links: Link[] = [];
  let last = 0;
  for (const match of body.matchAll(ARROW)) {
    parts.push(body.slice(last, match.index));
    links.push({ label: match[1] ?? match[2], both: match[3] !== undefined });
    last = match.index + match[0].length;
  }
  parts.push(body.slice(last));
  // An arrow needs something on both sides to be a connection.
  if (parts.some((part) => part.trim() === "")) return { parts: [body], links: [] };
  return { parts, links };
}

/** `Payment: approved` -> the node `Payment`, reached over a link labelled `approved`. */
function splitLabel(part: string): { names: string; label?: string } {
  const at = part.search(/:\s/);
  if (at <= 0) return { names: part };
  return { names: part.slice(0, at), label: part.slice(at + 1).trim() || undefined };
}

function splitNames(part: string): string[] {
  return part
    .split(/,\s+|\s+&\s+/)
    .map((name) => name.trim())
    .filter(Boolean);
}

/** The brackets must be one pair around the whole name: `[09:30] Review [Zoom]` is not wrapped. */
const WRAPPERS: readonly [RegExp, NodeShape][] = [
  [/^\[((?:[^[\]]|\[[^[\]]*\])+)\]$/, "rectangle"],
  [/^\(((?:[^()]|\([^()]*\))+)\)$/, "ellipse"],
  [/^\{((?:[^{}]|\{[^{}]*\})+)\}$/, "diamond"],
];

export function describeNode(raw: string): Pick<GraphNode, "label" | "shape" | "fill"> {
  let text = raw.trim();
  let shape: NodeShape | null = null;
  for (const [pattern, wrapped] of WRAPPERS) {
    const inner = pattern.exec(text)?.[1];
    if (inner) {
      text = inner;
      shape = wrapped;
      break;
    }
  }
  const label = cleanLabel(text) || raw.trim();
  shape ??= /[?？]$/.test(label) ? "diamond" : TERMINAL.test(label) ? "ellipse" : "rectangle";
  const fill = shape === "diamond" ? FILL.decision : shape === "ellipse" ? FILL.terminal : FILL.step;
  return { label, shape, fill };
}

export function readArrows(lines: readonly string[]): Reading {
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  let title: string | null = null;
  let leftOut = 0;
  let overflow = false;

  const nodeId = (raw: string): string | null => {
    const described = describeNode(raw);
    const key = described.label.toLowerCase();
    const known = nodes.get(key);
    if (known) return known.id;
    if (nodes.size >= MAX_NODES) {
      overflow = true;
      return null;
    }
    const node = { id: `n${nodes.size + 1}`, ...described };
    nodes.set(key, node);
    return node.id;
  };

  for (const line of lines) {
    if (line.trim() === "") continue;
    const heading = HEADING.exec(line)?.[1];
    if (heading !== undefined && !hasArrow(heading)) {
      if (title === null) title = cleanLabel(heading);
      else leftOut += 1;
      continue;
    }
    const { parts, links } = splitArrows((heading ?? line).slice(0, MAX_LINE));
    // A line without an arrow still names something, so it becomes a loose box.
    if (links.length === 0) {
      nodeId(parts[0]);
      continue;
    }
    let from = splitNames(parts[0]).map(nodeId);
    links.forEach((link, index) => {
      const { names, label } = splitLabel(parts[index + 1]);
      const to = splitNames(names).map(nodeId);
      const text = cleanLabel(link.label ?? label ?? "") || undefined;
      for (const a of from) {
        for (const b of to) {
          if (a === null || b === null) continue;
          if (edges.size >= MAX_EDGES) {
            overflow = true;
            continue;
          }
          edges.set(`${a}>${b}>${text ?? ""}`, { from: a, to: b, label: text, heads: link.both ? "both" : "end" });
        }
      }
      from = to;
    });
  }

  const notes: string[] = [];
  if (leftOut > 0) notes.push(say(`${plural(leftOut, "sub-heading")} left out.`, `소제목 ${leftOut}개는 뺐습니다.`));
  if (overflow) notes.push(say(`Stopped at ${MAX_NODES} boxes or ${MAX_EDGES} arrows.`, `상자 ${MAX_NODES}개, 화살표 ${MAX_EDGES}개까지만 그렸습니다.`));
  return {
    kind: "graph",
    source: say("arrow notation", "화살표 표기"),
    notes,
    graph: { title, nodes: [...nodes.values()], edges: [...edges.values()] },
  };
}
