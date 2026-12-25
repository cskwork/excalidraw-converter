const MAX_LABEL = 140;

/** Drops inline Markdown marks, collapses whitespace and caps the length. */
export function cleanLabel(raw: string): string {
  const text = raw
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|`)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return clip(text, MAX_LABEL);
}

export function clip(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length > max ? `${chars.slice(0, max - 1).join("").trimEnd()}…` : text;
}

/** Width of a leading indent in columns; a tab counts as four. */
export function indentOf(line: string): number {
  const lead = /^[ \t]*/.exec(line)?.[0] ?? "";
  return Array.from(lead).reduce((sum, ch) => sum + (ch === "\t" ? 4 : 1), 0);
}

export function plural(count: number, noun: string, many = `${noun}s`): string {
  return `${count} ${count === 1 ? noun : many}`;
}
