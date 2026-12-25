import { countScene, liveElements } from "./convert-client";
import { say } from "./i18n";
import { clip } from "./local-engine/text-utils";

/**
 * Everything the app keeps in the browser: the canvas, the drafts, the
 * settings and the canvases that a new diagram replaced. Reads never trust
 * what they find, because it may be old, damaged or written by another tab.
 */

export type SceneElement = Record<string, unknown>;

export const STORAGE_KEYS = {
  elements: "excalidraw-converter:elements",
  text: "excalidraw-converter:text",
  mode: "excalidraw-converter:mode",
  theme: "excalidraw-converter:theme",
  engine: "excalidraw-converter:engine",
  earlier: "excalidraw-converter:earlier",
  view: "excalidraw-converter:view",
} as const;

/** A canvas that was replaced and can be brought back. */
export interface EarlierCanvas {
  readonly id: string;
  readonly title: string;
  readonly savedAt: number;
  readonly elements: readonly SceneElement[];
}

export const MAX_EARLIER = 8;
export const UNTITLED = "Untitled diagram";

export function readStored(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Returns false when storage is full or blocked. */
export function writeStored(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** The stored value when it is one of `allowed`, otherwise null. */
export function readChoice<T extends string>(key: string, allowed: readonly T[]): T | null {
  const value = readStored(key);
  return allowed.find((option) => option === value) ?? null;
}

function toElements(value: unknown): SceneElement[] {
  if (!Array.isArray(value)) return [];
  return liveElements(
    value.filter(
      (el): el is SceneElement =>
        typeof el === "object" && el !== null && typeof el.id === "string" && typeof el.type === "string",
    ),
  );
}

export const readElements = (): SceneElement[] => toElements(readStored(STORAGE_KEYS.elements));

/** Names a canvas after its most prominent text: the largest, then the topmost. */
export function sceneTitle(elements: readonly SceneElement[]): string {
  let best: { text: string; size: number; y: number } | null = null;
  for (const el of liveElements(elements)) {
    // `text` carries the line breaks of wrapping, `originalText` only the ones that were typed.
    const raw = typeof el.originalText === "string" ? el.originalText : el.text;
    if (el.type !== "text" || typeof raw !== "string") continue;
    const text = raw.trim().split("\n", 1)[0].trim();
    const size = typeof el.fontSize === "number" ? el.fontSize : 0;
    const y = typeof el.y === "number" ? el.y : 0;
    if (text && (!best || size > best.size || (size === best.size && y < best.y))) best = { text, size, y };
  }
  return best ? clip(best.text, 60) : say(UNTITLED, "이름 없는 도표");
}

export function describeCounts(elements: readonly SceneElement[]): string {
  const { shapes, arrows } = countScene(elements);
  return say(
    `${shapes} ${shapes === 1 ? "shape" : "shapes"}, ${arrows} ${arrows === 1 ? "connection" : "connections"}`,
    `도형 ${shapes}개, 연결 ${arrows}개`,
  );
}

export function readEarlier(): EarlierCanvas[] {
  const stored = readStored(STORAGE_KEYS.earlier);
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((entry): EarlierCanvas[] => {
    if (typeof entry !== "object" || entry === null) return [];
    const { id, title, savedAt } = entry as Record<string, unknown>;
    const elements = toElements((entry as Record<string, unknown>).elements);
    if (typeof id !== "string" || elements.length === 0) return [];
    return [
      {
        id,
        title: typeof title === "string" ? title : say(UNTITLED, "이름 없는 도표"),
        savedAt: typeof savedAt === "number" ? savedAt : 0,
        elements,
      },
    ];
  });
}

/** Bookkeeping that changes every time the same diagram is built again. */
const VOLATILE = new Set([
  "id", "version", "versionNonce", "seed", "updated", "index",
  "boundElements", "containerId", "startBinding", "endBinding", "groupIds",
]);

/** Equal for two canvases that look the same, so redrawing one input does not fill the list. */
function signature(elements: readonly SceneElement[]): string {
  return JSON.stringify(elements, (key, value: unknown) => (VOLATILE.has(key) ? undefined : value));
}

/**
 * Keeps a canvas that `incoming` is about to replace. When storage is tight the
 * oldest entries go first; if even one does not fit, it stays for this visit only.
 */
export function keepEarlier(
  elements: readonly SceneElement[],
  incoming: readonly SceneElement[] = [],
  now = Date.now(),
): EarlierCanvas[] {
  const list = readEarlier();
  const live = liveElements(elements);
  const look = signature(live);
  if (live.length === 0 || look === signature(incoming) || list.some((entry) => signature(entry.elements) === look)) {
    return list;
  }
  const entry: EarlierCanvas = {
    id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
    title: sceneTitle(live),
    savedAt: now,
    // Excalidraw keeps editing the objects it was given, so store a copy.
    elements: JSON.parse(JSON.stringify(live)) as SceneElement[],
  };
  const all = [entry, ...list].slice(0, MAX_EARLIER);
  for (let next = all; next.length > 0; next = next.slice(0, -1)) {
    if (writeStored(STORAGE_KEYS.earlier, next)) return next;
  }
  return all;
}

/** The kept entry that shows the same drawing, so it can be offered back right after it was replaced. */
export function findEarlier(list: readonly EarlierCanvas[], elements: readonly SceneElement[]): EarlierCanvas | null {
  const live = liveElements(elements);
  if (live.length === 0) return null;
  const look = signature(live);
  return list.find((entry) => signature(entry.elements) === look) ?? null;
}

/**
 * Saves the canvas at hand. It matters more than history, so the oldest earlier
 * canvases make room when it does not fit; if that is not enough, they all stay.
 */
export function saveCanvas(elements: readonly SceneElement[]): { saved: boolean; dropped: readonly string[] } {
  if (writeStored(STORAGE_KEYS.elements, elements)) return { saved: true, dropped: [] };
  const list = readEarlier();
  for (let keep = list.length - 1; keep >= 0; keep -= 1) {
    writeStored(STORAGE_KEYS.earlier, list.slice(0, keep));
    if (writeStored(STORAGE_KEYS.elements, elements)) return { saved: true, dropped: list.slice(keep).map((entry) => entry.id) };
  }
  if (list.length > 0) writeStored(STORAGE_KEYS.earlier, list);
  return { saved: false, dropped: [] };
}

export function forgetEarlier(id: string): EarlierCanvas[] {
  const next = readEarlier().filter((entry) => entry.id !== id);
  writeStored(STORAGE_KEYS.earlier, next);
  return next;
}
