import { hasArrow, readArrows } from "./read-arrows";
import { htmlToOutline, readCsv, readJson, readXml } from "./read-data";
import { readOutline } from "./read-outline";
import { plural } from "./text-utils";
import { MAX_TEXT_LENGTH, UnreadableInputError, type Reading } from "./types";

const MERMAID_SUPPORTED = /^(graph|flowchart)[ \t]+(TB|TD|BT|LR|RL)\b|^(graph|flowchart|sequenceDiagram|classDiagram(-v2)?)[ \t]*(;|\n|$)/;
const MERMAID_OTHER =
  /^(stateDiagram(-v2)?|erDiagram|gantt|pie|journey|mindmap|timeline|gitGraph|quadrantChart|requirementDiagram|sankey-beta|xychart-beta|block-beta|C4\w+)[ \t]*(\n|$|title\b|showData\b)/;

/** `graph;` is valid Mermaid, but the library only accepts a line end there. */
const BARE_HEAD = /^((?:---\n[\s\S]*?\n---\s*)?(?:%%[^\n]*\n\s*)*)(graph|flowchart)[ \t]*;/;

/** Mermaid source with leading comments and front matter removed, for detection only. */
function mermaidHead(text: string): string {
  return text
    .trimStart()
    .replace(/^---\n[\s\S]*?\n---\s*/, "")
    .replace(/^(%%[^\n]*\n\s*)+/, "");
}

function readMermaid(text: string, notes: readonly string[] = []): Reading | null {
  const head = mermaidHead(text);
  const other = MERMAID_OTHER.exec(head)?.[1];
  if (other) {
    throw new UnreadableInputError(
      `Mermaid ${other} diagrams can't be drawn as editable shapes yet. Flowcharts, sequence diagrams and class diagrams can.`,
    );
  }
  return MERMAID_SUPPORTED.test(head) ? { kind: "mermaid", source: "Mermaid", notes, code: text.trim().replace(BARE_HEAD, "$1$2\n") } : null;
}

/** Text typed or pasted into the panel, and .txt / .md documents. */
export function readText(input: string): Reading {
  const whole = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (whole.length <= MAX_TEXT_LENGTH) return readPlain(whole);

  const limit = MAX_TEXT_LENGTH.toLocaleString("en-US");
  // Cut JSON is broken JSON, so there is no useful first part.
  if (isJson(whole) || looksLikeJson(whole)) {
    throw new UnreadableInputError(`This JSON is longer than ${limit} characters. Save it as a .json file and add it in the File tab.`);
  }
  try {
    const reading = readPlain(whole.slice(0, MAX_TEXT_LENGTH));
    return { ...reading, notes: [...reading.notes, `Read the first ${limit} characters.`] };
  } catch (error) {
    if (!(error instanceof UnreadableInputError)) throw error;
    throw new UnreadableInputError(`${error.message} Only the first ${limit} characters were read.`);
  }
}

function readPlain(text: string): Reading {
  const fences = [...text.matchAll(/^[ \t]*```mermaid[^\n]*\n([\s\S]*?)^[ \t]*```/gm)];
  if (fences.length > 0) {
    const extra = fences.length - 1;
    const notes = extra > 0 ? [`Drew the first Mermaid block; ${plural(extra, "more block")} left out.`] : [];
    const reading = readMermaid(fences[0][1], notes);
    if (reading) return reading;
  }
  const mermaid = readMermaid(text);
  if (mermaid) return mermaid;

  if (isJson(text) || looksLikeJson(text)) return readJson(text, "JSON");

  const lines = text.split("\n");
  const content = lines.filter((line) => line.trim() !== "" && !/^\s*#{1,6}\s/.test(line));
  // Notes that mention an arrow once are still notes: only switch when arrows carry the text.
  const withArrows = content.filter(hasArrow).length;
  if (withArrows > 0 && withArrows * 2 >= content.length) return readArrows(lines);
  return readOutline(lines);
}

function isJson(text: string): boolean {
  if (!/^\s*[{[]/.test(text)) return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

const JSON_STARTS: readonly RegExp[] = [
  // A bracket alone on its line, or followed by a comment.
  /^[{[]+[ \t]*(\n|\/[/*]|$)/,
  // `{"key"`, `["item",` or `[{"key"`, but not a wrapped label such as `["Start"]`.
  /^[{[][{[\s]*(["'])(?![^"'\n]*\1\s*[\]}](?!\s*,))/,
  // A list of nothing but numbers.
  /^\[[\s\d.,eE+\-[\]]*$/,
];

/** `{key: value}` or `[{key: value}]` as JavaScript allows it. `[09:00] Kickoff` is a note. */
const OBJECT_START = /^(\[\s*)*\{\s*[\w$-]+\s*:/;

/** Whether the first bracket stays open up to the closing bracket that ends the text. */
function isOneBlock(text: string): boolean {
  if (!/[\]}]$/.test(text)) return false;
  let depth = 0;
  for (let i = 0; i < text.length - 1; i += 1) {
    if (text[i] === "{" || text[i] === "[") depth += 1;
    else if ((text[i] === "}" || text[i] === "]") && --depth === 0) return false;
  }
  return true;
}

/**
 * Text that was meant as JSON, even though it does not parse. `[Start] -> [End]`,
 * `[10:30] Notes` and `{Paid} -> Done` open with a bracket too, and are not.
 */
function looksLikeJson(text: string): boolean {
  const start = text.trim();
  if (!JSON_STARTS.some((pattern) => pattern.test(start)) && !(OBJECT_START.test(start) && isOneBlock(start))) return false;
  // An arrow inside a quoted value is data; one between brackets is arrow notation.
  return !hasArrow(start.split("\n", 1)[0].replace(/"[^"]*("|$)/g, '""'));
}

/** An uploaded document, read by its extension. */
export function readDocument(fileName: string, content: string): Reading {
  const text = content.replace(/^\uFEFF/, "");
  if (text.trim() === "") throw new UnreadableInputError("This document is empty.");
  const dot = fileName.lastIndexOf(".");
  const name = dot > 0 ? fileName.slice(0, dot) : fileName;
  switch (fileName.slice(dot + 1).toLowerCase()) {
    case "json":
      return readJson(text, name);
    case "csv":
      return readCsv(text, name);
    case "xml":
      return readXml(text);
    case "html":
      return readText(htmlToOutline(text).join("\n"));
    default:
      return readText(text);
  }
}
