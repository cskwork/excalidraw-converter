import { say } from "../i18n";
import { describeNode } from "./read-arrows";
import { readConditions } from "./read-conditions";
import { cleanLabel, indentOf, plural } from "./text-utils";
import {
  fillForDepth,
  MAX_NODES,
  UnreadableInputError,
  type GraphEdge,
  type GraphNode,
  type Reading,
} from "./types";

type ItemKind = "heading" | "plain" | "bullet" | "ordered";

interface Item {
  text: string;
  readonly kind: ItemKind;
  /** Lower rank = higher in the outline: headings, then plain lines, then list items. */
  readonly rank: number;
}

const notEnough = () =>
  say(
    "Only one idea found, so there is nothing to connect. Write it as steps (Cart -> Payment -> Receipt), a bulleted outline, or a numbered list.",
    "내용이 하나뿐이라 이을 것이 없습니다. '장바구니 -> 결제 -> 영수증'처럼 화살표로 잇거나, 목록으로 적어 주세요.",
  );

const WRAPPED_LINE = 60;

function readItems(lines: readonly string[]): { items: Item[]; codeBlocks: number } {
  const items: Item[] = [];
  let codeBlocks = 0;
  let inCode = false;
  let previousLine = "";

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^(```|~~~)/.test(trimmed)) {
      if (!inCode) codeBlocks += 1;
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;

    const last = items.at(-1);
    const continues = previousLine !== "";
    previousLine = trimmed;
    if (trimmed === "" || /^([-*_=|:]\s*){3,}$/.test(trimmed)) {
      previousLine = "";
      continue;
    }

    const heading = /^(#{1,6})\s+(.+?)\s*#*$/.exec(trimmed);
    if (heading) {
      items.push({ kind: "heading", rank: heading[1].length, text: heading[2] });
      previousLine = "";
      continue;
    }
    const indent = indentOf(line);
    const listed = /^(?:([-*+•])|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.+)$/.exec(trimmed);
    if (listed) {
      items.push({ kind: listed[1] ? "bullet" : "ordered", rank: 1_000 + indent, text: listed[2] });
      continue;
    }
    if (/^\|.*\|$/.test(trimmed)) {
      const cells = trimmed.slice(1, -1).split("|").map((cell) => cell.trim()).filter(Boolean);
      items.push({ kind: "plain", rank: 100 + indent, text: cells.join(" · ") });
      continue;
    }
    // Indented text after a list item belongs to that item; long lines are hard-wrapped prose.
    const wrapped =
      continues &&
      last &&
      ((last.rank >= 1_000 && indent > 0) ||
        (last.kind === "plain" && last.text.length >= WRAPPED_LINE && !/[.!?:。]$/.test(last.text)));
    if (wrapped) last.text += ` ${trimmed}`;
    else items.push({ kind: "plain", rank: 100 + indent, text: trimmed.replace(/^>\s*/, "") });
  }
  return { items, codeBlocks };
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[^\s])|(?<=[。！？])\s*/)
    .map((sentence) => sentence.trim().replace(/[.。]$/, ""))
    .filter(Boolean);
}

/** `Release: build, test and deploy` -> a title and three steps. */
function readInlineList(sentence: string): { title: string; steps: string[] } | null {
  const match = /^([^:]{2,80}):\s+(.+)$/.exec(sentence);
  if (!match) return null;
  const parts = match[2].split(/,\s*/);
  if (parts.length < 2) return null;
  const tail = (parts.pop() as string).replace(/^and\s+/i, "").split(/\s+and\s+/);
  return { title: cleanLabel(match[1]), steps: [...parts, ...tail].map((part) => part.trim()).filter(Boolean) };
}

function stepsReading(title: string | null, texts: readonly string[], source: string, notes: string[]): Reading {
  if (texts.length < 2) throw new UnreadableInputError(notEnough());
  const kept = texts.slice(0, MAX_NODES);
  if (kept.length < texts.length) notes.push(say(`Stopped at ${MAX_NODES} of ${texts.length} steps.`, `${texts.length}단계 가운데 ${MAX_NODES}단계까지만 그렸습니다.`));
  const nodes: GraphNode[] = kept.map((text, index) => ({ id: `n${index + 1}`, ...describeNode(text) }));
  const edges: GraphEdge[] = nodes.slice(1).map((node, index) => ({ from: nodes[index].id, to: node.id, heads: "end" }));
  return { kind: "steps", source, notes, graph: { title, nodes, edges } };
}

/** Headings, bullets, numbered lists and prose. Numbered siblings run in sequence, everything else branches. */
export function readOutline(lines: readonly string[]): Reading {
  const { items, codeBlocks } = readItems(lines);
  const notes: string[] = [];
  if (codeBlocks > 0) notes.push(say(`${plural(codeBlocks, "code block")} left out.`, `코드 블록 ${codeBlocks}개는 뺐습니다.`));
  if (items.length === 0) throw new UnreadableInputError(say("Nothing to draw: no readable text was found.", "그릴 내용이 없습니다. 읽을 수 있는 글을 찾지 못했습니다."));

  const isProse = items.every((item) => item.kind === "plain" && item.rank === 100);
  if (isProse) {
    const sentences = items.flatMap((item) => splitSentences(item.text));
    const inline = sentences.length === 1 ? readInlineList(sentences[0]) : null;
    if (inline) return stepsReading(inline.title, inline.steps, say("a list of steps", "단계 목록"), notes);
    const { graph: branching, loose, ended, rejoined } = readConditions(sentences);
    const named = loose.slice(0, 3);
    // Which branch the next sentence follows is a guess, so it is always said.
    const where =
      ended.length > 0
        ? say(
            `${ended.slice(0, 3).map((c) => `“${c}”`).join(", ")}${ended.length > 3 ? ` and ${ended.length - 3} more` : ""} ${ended.length > 1 ? "end" : "ends"} there; the text goes on from the other branches.`,
            `${ended.slice(0, 3).map((c) => `‘${c}’`).join(", ")}${ended.length > 3 ? ` 외 ${ended.length - 3}개` : ""} 길은 거기서 끝내고, 다음 문장은 나머지 길에 이었습니다.`,
          )
        : rejoined
          ? say("All branches go on to the next sentence.", "갈라진 길은 모두 다음 문장으로 이었습니다.")
          : "";
    const check = loose.length > 0
      ? [
          say(
            `Not joined to another “if”: ${named.map((c) => `“${c}”`).join(", ")}${loose.length > 3 ? ` and ${loose.length - 3} more` : ""}. To branch, start the other case with “Otherwise”.`,
            `${named.map((c) => `‘${c}’`).join(", ")}${loose.length > 3 ? ` 외 ${loose.length - 3}개` : ""}은 갈림길로 그리지 못해 적힌 순서대로 이었습니다. 반대 경우를 ‘그렇지 않으면’으로 시작하면 갈라집니다.`,
          ),
        ]
      : [];
    if (branching) {
      notes.push(
        say(
          loose.length > 0 ? "Drew only some “if” sentences as branches." : "Drew each “if” as a branch. Check where the branches lead.",
          loose.length > 0 ? "‘~하면’ 문장 가운데 일부만 갈림길로 그렸습니다." : "‘~하면’ 문장을 갈림길로 그렸습니다. 각 길이 맞는지 확인해 주세요.",
        ),
        ...(where ? [where] : []),
        ...check,
      );
      return { kind: "graph", source: say("plain text", "문장"), notes, graph: branching };
    }
    notes.push(say("Read each sentence or line as one step, in order.", "문장을 적힌 순서대로 한 단계씩 이었습니다."), ...check);
    return stepsReading(null, sentences, say("plain text", "문장"), notes);
  }

  const [first, ...rest] = items;
  const underTitle = first.kind === "heading" && rest.length > 0 && rest.every((item) => item.rank > first.rank);
  const body = underTitle ? rest : items;
  if (body.every((item) => item.kind === "ordered" && item.rank === body[0].rank)) {
    return stepsReading(underTitle ? cleanLabel(first.text) : null, body.map((item) => item.text), say("a numbered list", "번호 목록"), notes);
  }

  if (items.length < 2) throw new UnreadableInputError(notEnough());
  const kept = items.slice(0, MAX_NODES);
  if (kept.length < items.length) notes.push(say(`Stopped at ${MAX_NODES} of ${items.length} items.`, `${items.length}개 가운데 ${MAX_NODES}개까지만 그렸습니다.`));
  return { kind: "graph", source: say("an outline", "목록"), notes, graph: { title: null, ...connectOutline(kept) } };
}

interface Ancestor {
  readonly id: string;
  readonly rank: number;
  readonly depth: number;
  /** Last numbered child, so the next number follows it instead of the parent. */
  lastOrdered: string | null;
}

function connectOutline(items: readonly Item[]): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const top: Ancestor = { id: "", rank: -1, depth: -1, lastOrdered: null };
  const path: Ancestor[] = [top];

  items.forEach((item, index) => {
    while ((path.at(-1) as Ancestor).rank >= item.rank) path.pop();
    const parent = path.at(-1) as Ancestor;
    const id = `n${index + 1}`;
    const depth = parent.depth + 1;
    const label = cleanLabel(item.text.replace(/:$/, "")) || item.text;
    nodes.push({ id, label, shape: "rectangle", fill: fillForDepth(depth) });

    const from = item.kind === "ordered" && parent.lastOrdered ? parent.lastOrdered : parent.id;
    if (from) edges.push({ from, to: id, heads: "end" });
    parent.lastOrdered = item.kind === "ordered" ? id : null;
    path.push({ id, rank: item.rank, depth, lastOrdered: null });
  });
  return { nodes, edges };
}
