import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { liveElements } from "./convert-client";
import { say } from "./i18n";
import { sceneTitle, type SceneElement } from "./session-store";

export const EXPORT_FORMATS = {
  png: { extension: "png", label: "PNG" },
  svg: { extension: "svg", label: "SVG" },
  excalidraw: { extension: "excalidraw", label: ".excalidraw" },
} as const;

export type ExportFormat = keyof typeof EXPORT_FORMATS;

/** Renders the current canvas. Exports always use the light paper so they print and paste well. */
export async function renderScene(api: ExcalidrawImperativeAPI, format: ExportFormat): Promise<Blob> {
  const { exportToBlob, exportToSvg, serializeAsJSON } = await import("@excalidraw/excalidraw");
  const elements = api.getSceneElements();
  const files = api.getFiles();
  const { viewBackgroundColor } = api.getAppState();
  const appState = { viewBackgroundColor, exportBackground: true, exportWithDarkMode: false };

  if (format === "excalidraw") {
    return new Blob([serializeAsJSON(elements, api.getAppState(), files, "local")], { type: "application/vnd.excalidraw+json" });
  }
  if (format === "svg") {
    const svg = await exportToSvg({ elements, files, appState, exportPadding: 24 });
    return new Blob([svg.outerHTML], { type: "image/svg+xml" });
  }
  return exportToBlob({
    elements,
    files,
    appState,
    exportPadding: 24,
    mimeType: "image/png",
    getDimensions: (width: number, height: number) => {
      // Twice the size for sharp text, within what every browser canvas accepts.
      const scale = Math.min(2, 8_000 / Math.max(width, height));
      return { width: width * scale, height: height * scale, scale };
    },
  });
}

/** What Excalidraw reads from the clipboard, so a paste gives shapes to edit and not a picture. */
export function clipboardScene(elements: readonly SceneElement[], files: Readonly<Record<string, unknown>> = {}): string {
  const live = liveElements(elements);
  const used = new Set(live.map((el) => el.fileId));
  return JSON.stringify({
    type: "excalidraw/clipboard",
    elements: live,
    files: Object.fromEntries(Object.entries(files).filter(([id]) => used.has(id))),
  });
}

/** `My flow: v2` -> `my-flow-v2.png`; letters of any script are kept. */
export function exportFileName(elements: readonly SceneElement[], format: ExportFormat): string {
  const slug = sceneTitle(elements)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return `${slug || say("diagram", "도표")}.${EXPORT_FORMATS[format].extension}`;
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
