"use client";

import { useEffect, useRef, useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { Copy, Download, History, X } from "lucide-react";
import type { Outcome } from "@/hooks/useConversion";
import { downloadBlob, EXPORT_FORMATS, exportFileName, renderScene, type ExportFormat } from "@/lib/export-scene";
import { describeCounts, type EarlierCanvas, type SceneElement } from "@/lib/session-store";
import { SceneThumb } from "./SceneThumb";

interface OutputTrayProps {
  api: ExcalidrawImperativeAPI | null;
  hasContent: boolean;
  /** One line about the canvas, shown when no export message is pending. */
  detail: string;
  /** The latest conversion result, or null. A new one makes the pending export message outdated. */
  outcome: Outcome | null;
  earlier: readonly EarlierCanvas[];
  onRestore: (entry: EarlierCanvas) => void;
  onRemove: (id: string) => void;
}

const MESSAGE_MS = 6_000;
const LIST_ID = "earlier-canvases";
const FORMATS = Object.keys(EXPORT_FORMATS) as ExportFormat[];

const downloadLabel = (format: ExportFormat) => `${format === "excalidraw" ? "Save" : "Download"} ${EXPORT_FORMATS[format].label}`;

/** The strip under the paper: take the diagram with you, or bring an earlier one back. */
export function OutputTray({ api, hasContent, detail, outcome, earlier, onRestore, onRemove }: OutputTrayProps) {
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const canExport = api !== null && hasContent;

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), MESSAGE_MS);
    return () => clearTimeout(timer);
  }, [message]);

  useEffect(() => {
    if (outcome) setMessage(null);
  }, [outcome]);

  const run = async (action: (editor: ExcalidrawImperativeAPI) => Promise<string>, failure: string) => {
    if (!api || busy) return;
    setBusy(true);
    try {
      setMessage(await action(api));
    } catch {
      setMessage(failure);
    } finally {
      setBusy(false);
    }
  };

  const copyImage = () =>
    run(async (editor) => {
      // Safari only allows the write when the item is created inside the click.
      await navigator.clipboard.write([new ClipboardItem({ "image/png": renderScene(editor, "png") })]);
      return "Image copied. Paste it anywhere.";
    }, "This browser didn't allow copying. Download the PNG instead.");

  const download = (format: ExportFormat) =>
    run(async (editor) => {
      const name = exportFileName(editor.getSceneElements() as unknown as SceneElement[], format);
      downloadBlob(await renderScene(editor, format), name);
      return `Downloaded ${name}`;
    }, "The file couldn't be made. Try again, or use Export image in the canvas menu.");

  return (
    <section className="converter-tray" aria-label="Output">
      <p className="converter-tray__detail" role="status">
        {message ?? detail}
      </p>
      <div className="converter-tray__keys">
        <button type="button" className="converter-key" onClick={() => void copyImage()} disabled={!canExport} aria-label="Copy as image">
          <Copy className="h-4 w-4" aria-hidden />
          Copy
        </button>
        {FORMATS.map((format) => (
          <button
            key={format}
            type="button"
            className="converter-key"
            onClick={() => void download(format)}
            disabled={!canExport}
            aria-label={downloadLabel(format)}
            title={downloadLabel(format)}
          >
            <Download className="converter-tray__icon h-4 w-4" aria-hidden />
            {format === "excalidraw" ? "Save" : EXPORT_FORMATS[format].label}
          </button>
        ))}
        <button
          type="button"
          className="converter-key"
          popoverTarget={LIST_ID}
          disabled={earlier.length === 0}
          aria-label={`Earlier canvases, ${earlier.length}`}
        >
          <History className="h-4 w-4" aria-hidden />
          <span className="converter-tray__word">Earlier</span>
          <span className="converter-tray__count">{earlier.length}</span>
        </button>
      </div>

      <div ref={listRef} id={LIST_ID} popover="auto" className="converter-earlier" role="dialog" aria-labelledby={`${LIST_ID}-title`}>
        <h2 id={`${LIST_ID}-title`} className="converter-legend">
          Earlier canvases
        </h2>
        <p className="converter-footnote">Kept in this browser when a new diagram replaces them.</p>
        <ul>
          {earlier.map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                className="converter-earlier__open"
                onClick={() => {
                  listRef.current?.hidePopover();
                  onRestore(entry);
                  setMessage(`Brought back: ${entry.title}`);
                }}
              >
                <SceneThumb elements={entry.elements} />
                <span className="min-w-0">
                  <span className="converter-slot__name">{entry.title}</span>
                  <span className="converter-earlier__meta">
                    {describeCounts(entry.elements)}
                    <br />
                    {new Date(entry.savedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
                  </span>
                </span>
              </button>
              <button
                type="button"
                className="converter-icon-key"
                aria-label={`Delete ${entry.title}`}
                title="Delete"
                onClick={() => {
                  if (earlier.length === 1) listRef.current?.hidePopover();
                  onRemove(entry.id);
                }}
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
