"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import dynamic from "next/dynamic";
import "@excalidraw/excalidraw/index.css";
import { useLocale, useSay } from "./LocaleContext";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

const Excalidraw = dynamic(
  () => import("@excalidraw/excalidraw").then((mod) => mod.Excalidraw),
  { ssr: false },
);

type SceneElements = Parameters<ExcalidrawImperativeAPI["updateScene"]>[0]["elements"];

/** Room taken by Excalidraw's tools above and below the drawing, so nothing lands under them. */
const EDITOR_BARS = { top: 92, right: 20, bottom: 58, left: 20 };

interface Viewport {
  readonly width: number;
  readonly height: number;
  readonly scrollX: number;
  readonly scrollY: number;
  readonly zoom: number;
}

function viewportOf(api: ExcalidrawImperativeAPI): Viewport {
  const { width, height, scrollX, scrollY, zoom } = api.getAppState();
  return { width, height, scrollX, scrollY, zoom: zoom.value };
}

/** A strip opened or closed beside the canvas, more than a message that takes one line more. */
const RESIZE_STEP = 40;

function resizedInPlace(before: Viewport, now: Viewport): boolean {
  if (now.scrollX !== before.scrollX || now.scrollY !== before.scrollY || now.zoom !== before.zoom) return false;
  return Math.abs(now.height - before.height) >= RESIZE_STEP || Math.abs(now.width - before.width) >= RESIZE_STEP;
}

/**
 * A scene the parent wants placed on the canvas (a conversion result, the
 * sample, or the restored session). `nonce` changes on every request so the
 * same elements can be loaded twice. User edits never flow back through here,
 * so editing never re-fits the viewport.
 */
export interface SceneLoad {
  readonly elements: readonly Record<string, unknown>[];
  readonly nonce: number;
}

interface ExcalidrawWrapperProps {
  scene: SceneLoad | null;
  hasContent: boolean;
  /** False while the canvas is hidden (mobile panel view); fitting waits until it is shown. */
  visible: boolean;
  onChange?: (elements: readonly Record<string, unknown>[]) => void;
  /** Whether exactly one thing is selected, which is when it can be written in. */
  onSelectOne?: (one: boolean) => void;
  /** Hands out the editor API, for exports. */
  onReady?: (api: ExcalidrawImperativeAPI) => void;
  theme?: "light" | "dark";
}

export function ExcalidrawWrapper({ scene, hasContent, visible, onChange, onSelectOne, onReady, theme = "light" }: ExcalidrawWrapperProps) {
  const locale = useLocale();
  const say = useSay();
  const [excalidrawAPI, setExcalidrawAPI] = useState<ExcalidrawImperativeAPI | null>(null);
  // Excalidraw hands out its API from its constructor, then loads its initial
  // (empty) scene asynchronously and resets history. A scene placed before that
  // finishes is wiped, so placement waits for the first change event, which
  // Excalidraw only emits once loading is done.
  const [editorReady, setEditorReady] = useState(false);
  const appliedNonce = useRef<number | null>(null);
  const pendingFit = useRef(false);
  /** The viewport as the last fit left it; until the visitor moves it, the drawing follows the size of the canvas. */
  const fitted = useRef<Viewport | null>(null);
  /** Size a fit was made for; where it scrolled to is only known at the next change. */
  const fittingTo = useRef<{ width: number; height: number } | null>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  const handleRef = useCallback(
    (api: ExcalidrawImperativeAPI) => {
      setExcalidrawAPI(api);
      onReady?.(api);
    },
    [onReady],
  );

  // Fit a freshly placed scene once the canvas is shown and Excalidraw has
  // measured it. A canvas that was hidden reports a 0x0 viewport until its
  // resize observation arrives, and fitting to that leaves the diagram as a
  // speck in the corner, so this waits for real dimensions instead of a timer.
  const tryFit = useCallback(() => {
    if (!excalidrawAPI || !pendingFit.current || !visibleRef.current) return;
    const { width, height } = excalidrawAPI.getAppState();
    if (width <= 0 || height <= 0) return;
    pendingFit.current = false;
    const elements = excalidrawAPI.getSceneElements();
    if (elements.length === 0) return;
    fitted.current = null;
    excalidrawAPI.scrollToContent(elements, { fitToViewport: true, viewportZoomFactor: 0.94, canvasOffsets: EDITOR_BARS });
    fittingTo.current = { width, height };
  }, [excalidrawAPI]);

  // Every state change (including the viewport measurement) is a chance to
  // finish a pending fit. Deferred so the fit's own state update runs outside
  // Excalidraw's update cycle.
  useEffect(() => {
    if (!excalidrawAPI) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = excalidrawAPI.onChange(() => {
      setEditorReady(true);
      if (fittingTo.current) {
        fitted.current = { ...viewportOf(excalidrawAPI), ...fittingTo.current };
        fittingTo.current = null;
      }
      if (fitted.current && resizedInPlace(fitted.current, viewportOf(excalidrawAPI))) pendingFit.current = true;
      if (!pendingFit.current || timer) return;
      timer = setTimeout(() => {
        timer = null;
        tryFit();
      }, 0);
    });
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, [excalidrawAPI, tryFit]);

  // Place a requested scene exactly once per nonce, after the editor has loaded.
  useEffect(() => {
    if (!excalidrawAPI || !editorReady || !scene || appliedNonce.current === scene.nonce) return;
    appliedNonce.current = scene.nonce;
    excalidrawAPI.updateScene({ elements: scene.elements as SceneElements });
    pendingFit.current = true;
    tryFit();
  }, [excalidrawAPI, editorReady, scene, tryFit]);

  // A scene placed while the canvas was hidden gets fitted once it is shown.
  useEffect(() => {
    if (visible) tryFit();
  }, [visible, tryFit]);

  const handleChange = useCallback(
    (updatedElements: readonly Record<string, unknown>[], { selectedElementIds }: { selectedElementIds: Readonly<Record<string, boolean>> }) => {
      onChange?.(updatedElements);
      onSelectOne?.(Object.keys(selectedElementIds).length === 1);
    },
    [onChange, onSelectOne],
  );

  return (
    <div className="relative h-full w-full">
      {!hasContent && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
          <figure className="converter-empty-state">
            {/* eslint-disable-next-line @next/next/no-img-element -- static art, no loader needed */}
            <img
              src="/art/empty-canvas.webp"
              width={960}
              height={640}
              alt={say("Sketch of a handwritten note turning into a flowchart of boxes and arrows", "손으로 쓴 메모가 상자와 화살표로 된 흐름도로 바뀌는 그림")}
              className="converter-empty-state__art"
            />
            <figcaption>
              <span className="converter-empty-state__title">{say("Your diagram appears here", "도표가 여기에 나타납니다")}</span>
              <span className="converter-empty-state__hint">{say("Write or add something in the panel and press Convert. You can also draw here yourself.", "입력 칸에 글이나 사진을 넣고 ‘도표로 변환’을 누르세요. 여기에 직접 그려도 됩니다.")}</span>
            </figcaption>
          </figure>
        </div>
      )}
      <Excalidraw excalidrawAPI={handleRef} onChange={handleChange} theme={theme} langCode={locale === "ko" ? "ko-KR" : "en"} />
    </div>
  );
}
