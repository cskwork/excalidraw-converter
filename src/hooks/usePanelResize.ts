"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";

export const MIN_WIDTH = 280;
export const MAX_WIDTH = 600;
const DEFAULT_WIDTH = 360;
const RESIZE_STEP = 16;

const clamp = (width: number) => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width));

/** Panel width, changed by dragging the separator or with the arrow keys on it. */
export function usePanelResize() {
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const isResizing = useRef(false);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isResizing.current) setWidth(clamp(e.clientX));
    };
    const handleMouseUp = () => {
      if (!isResizing.current) return;
      isResizing.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, []);

  const startResize = useCallback(() => {
    isResizing.current = true;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  }, []);

  const handleResizeKey = useCallback((e: KeyboardEvent<HTMLDivElement>) => {
    const delta = e.key === "ArrowLeft" ? -RESIZE_STEP : e.key === "ArrowRight" ? RESIZE_STEP : 0;
    if (e.key === "Home") setWidth(MIN_WIDTH);
    else if (e.key === "End") setWidth(MAX_WIDTH);
    else if (delta) setWidth((w) => clamp(w + delta));
    else return;
    e.preventDefault();
  }, []);

  return { width, startResize, handleResizeKey };
}
