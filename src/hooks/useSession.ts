"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { countScene, liveElements } from "@/lib/convert-client";
import {
  findEarlier,
  forgetEarlier,
  keepEarlier,
  readChoice,
  readEarlier,
  readElements,
  readStored,
  saveCanvas,
  STORAGE_KEYS,
  writeStored,
  type EarlierCanvas,
  type SceneElement,
} from "@/lib/session-store";
import type { SceneLoad } from "@/components/ExcalidrawWrapper";

export const INPUT_MODES = ["text", "file", "image"] as const;
export type InputMode = (typeof INPUT_MODES)[number];
export const ENGINES = ["device", "claude"] as const;
export type Engine = (typeof ENGINES)[number];
type Theme = "light" | "dark";

const PERSIST_DELAY_MS = 400;
const EMPTY_COUNTS = { shapes: 0, arrows: 0 };

function initialTheme(): Theme {
  return (
    readChoice<Theme>(STORAGE_KEYS.theme, ["light", "dark"]) ??
    (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
  );
}

/** The part of the app that outlives a reload: drafts, settings, the canvas and earlier canvases. */
export function useSession(claudeAvailable: boolean) {
  const [inputMode, setInputMode] = useState<InputMode>("text");
  const [text, setText] = useState("");
  const [theme, setTheme] = useState<Theme>("light");
  const [engine, setEngine] = useState<Engine>(claudeAvailable ? "claude" : "device");
  const [scene, setScene] = useState<SceneLoad | null>(null);
  const [hasContent, setHasContent] = useState(false);
  const [counts, setCounts] = useState(EMPTY_COUNTS);
  const [earlier, setEarlier] = useState<EarlierCanvas[]>([]);
  const [saved, setSaved] = useState(true);
  const [hydrated, setHydrated] = useState(false);
  /** True when this visit opened with the drawing of an earlier one. */
  const [restored, setRestored] = useState(false);

  const sceneNonce = useRef(0);
  const awaitingRestore = useRef(false);
  /** What is on the canvas right now, including edits that are not saved yet. */
  const current = useRef<readonly SceneElement[]>([]);
  const dirty = useRef(false);
  const persistTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = useCallback((elements: readonly SceneElement[]) => {
    current.current = elements;
    sceneNonce.current += 1;
    setScene({ elements, nonce: sceneNonce.current });
    setHasContent(elements.length > 0);
    setCounts(countScene(elements));
  }, []);

  // Restore after hydration, so server and client markup stay identical.
  useEffect(() => {
    setInputMode(readChoice(STORAGE_KEYS.mode, INPUT_MODES) ?? "text");
    const draft = readStored(STORAGE_KEYS.text);
    setText(typeof draft === "string" ? draft : "");
    setTheme(initialTheme());
    const preferred = readChoice(STORAGE_KEYS.engine, ENGINES);
    if (claudeAvailable && preferred) setEngine(preferred);
    setEarlier(readEarlier());

    const stored = readElements();
    if (stored.length > 0) {
      awaitingRestore.current = true;
      show(stored);
      setRestored(true);
    }
    setHydrated(true);
  }, [claudeAvailable, show]);

  useEffect(() => {
    if (hydrated) writeStored(STORAGE_KEYS.mode, inputMode);
  }, [inputMode, hydrated]);

  useEffect(() => {
    if (hydrated) writeStored(STORAGE_KEYS.text, text);
  }, [text, hydrated]);

  useEffect(() => {
    if (hydrated && claudeAvailable) writeStored(STORAGE_KEYS.engine, engine);
  }, [engine, hydrated, claudeAvailable]);

  useEffect(() => {
    if (!hydrated) return;
    writeStored(STORAGE_KEYS.theme, theme);
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme, hydrated]);

  // Canvas persistence: debounced, flushed when the page is hidden.
  const flush = useCallback(() => {
    if (persistTimer.current) clearTimeout(persistTimer.current);
    persistTimer.current = null;
    if (!dirty.current) return;
    dirty.current = false;
    const { saved: fits, dropped } = saveCanvas(current.current);
    setSaved(fits);
    if (dropped.length > 0) setEarlier((prev) => prev.filter((entry) => !dropped.includes(entry.id)));
  }, []);

  useEffect(() => {
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [flush]);

  const handleElementsChange = useCallback(
    (updated: readonly SceneElement[]) => {
      const live = liveElements(updated);
      // Excalidraw reports an empty scene once before the restored one is placed.
      if (awaitingRestore.current) {
        if (live.length === 0) return;
        awaitingRestore.current = false;
      }
      current.current = live;
      dirty.current = true;
      setHasContent(live.length > 0);
      const next = countScene(live);
      setCounts((prev) => (prev.shapes === next.shapes && prev.arrows === next.arrows ? prev : next));
      if (persistTimer.current) clearTimeout(persistTimer.current);
      persistTimer.current = setTimeout(flush, PERSIST_DELAY_MS);
    },
    [flush],
  );

  /** Puts a new diagram on the canvas. Whatever it replaces moves to the earlier canvases, and is returned. */
  const placeScene = useCallback(
    (elements: readonly SceneElement[]): EarlierCanvas | null => {
      awaitingRestore.current = false;
      const kept = keepEarlier(current.current, elements);
      const replaced = findEarlier(kept, current.current);
      setEarlier(kept);
      show(elements);
      dirty.current = true;
      flush();
      return replaced;
    },
    [flush, show],
  );

  /** Swaps an earlier canvas with the current one, so nothing is lost either way. */
  const restoreEarlier = useCallback(
    (entry: EarlierCanvas) => {
      forgetEarlier(entry.id);
      placeScene(entry.elements);
    },
    [placeScene],
  );

  return {
    inputMode,
    setInputMode,
    text,
    setText,
    theme,
    toggleTheme: useCallback(() => setTheme((prev) => (prev === "light" ? "dark" : "light")), []),
    engine,
    setEngine,
    scene,
    hasContent,
    counts,
    saved,
    restored,
    earlier,
    placeScene,
    handleElementsChange,
    restoreEarlier,
    removeEarlier: useCallback((id: string) => setEarlier(forgetEarlier(id)), []),
  };
}
