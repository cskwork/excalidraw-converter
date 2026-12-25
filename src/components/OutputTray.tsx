"use client";

import { useEffect, useRef, useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { Copy, Download, History, ImageIcon, Undo2, X } from "lucide-react";
import type { Outcome } from "@/hooks/useConversion";
import { clipboardScene, downloadBlob, EXPORT_FORMATS, exportFileName, renderScene, type ExportFormat } from "@/lib/export-scene";
import { describeCounts, type EarlierCanvas, type SceneElement } from "@/lib/session-store";
import { useLocale, useSay } from "./LocaleContext";
import { SceneThumb } from "./SceneThumb";

interface OutputTrayProps {
  api: ExcalidrawImperativeAPI | null;
  hasContent: boolean;
  /** One line about the canvas, shown when no export message is pending. */
  detail: string;
  /** The latest conversion result, or null. A new one makes the pending export message outdated. */
  outcome: Outcome | null;
  earlier: readonly EarlierCanvas[];
  /** What the drawing on the canvas has just replaced, offered back on the spot. */
  replaced: EarlierCanvas | null;
  onRestore: (entry: EarlierCanvas) => void;
  onRemove: (id: string) => void;
}

const MESSAGE_MS = 6_000;
const LIST_ID = "earlier-canvases";
const FORMATS = Object.keys(EXPORT_FORMATS) as ExportFormat[];

/** The strip under the paper: take the diagram with you, or bring an earlier one back. */
export function OutputTray({ api, hasContent, detail, outcome, earlier, replaced, onRestore, onRemove }: OutputTrayProps) {
  const say = useSay();
  const locale = useLocale();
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

  const downloadLabel = (format: ExportFormat) =>
    format === "excalidraw"
      ? say("Download .excalidraw file to edit later", "나중에 고칠 수 있는 .excalidraw 파일 내려받기")
      : say(`Download ${EXPORT_FORMATS[format].label}`, `${EXPORT_FORMATS[format].label} 내려받기`);

  const copyShapes = () =>
    run(async (editor) => {
      const scene = clipboardScene(editor.getSceneElements() as unknown as SceneElement[], editor.getFiles());
      await navigator.clipboard.writeText(scene);
      return say("Copied. Paste it into Excalidraw and keep editing.", "복사했습니다. Excalidraw에 붙여 넣으면 그대로 고칠 수 있습니다.");
    }, say("This browser didn't allow copying. Download the .excalidraw file and open it in Excalidraw.", "브라우저가 복사를 막았습니다. .excalidraw 파일을 내려받아 Excalidraw에서 열어 주세요."));

  const copyImage = () =>
    run(async (editor) => {
      // Safari only allows the write when the item is created inside the click.
      await navigator.clipboard.write([new ClipboardItem({ "image/png": renderScene(editor, "png") })]);
      return say("Image copied. Paste it into a chat, a document or a slide.", "이미지로 복사했습니다. 채팅, 문서, 발표 자료에 붙여 넣으세요.");
    }, say("This browser didn't allow copying. Download the PNG instead.", "브라우저가 복사를 막았습니다. PNG로 내려받아 주세요."));

  const download = (format: ExportFormat) =>
    run(async (editor) => {
      const name = exportFileName(editor.getSceneElements() as unknown as SceneElement[], format);
      downloadBlob(await renderScene(editor, format), name);
      return say(`Downloaded ${name}`, `내려받았습니다: ${name}`);
    }, say("The file couldn't be made. Try again, or use Export image in the canvas menu.", "파일을 만들지 못했습니다. 다시 누르거나 그림 왼쪽 메뉴에서 이미지로 내보내 주세요."));

  const bringBack = (entry: EarlierCanvas) => {
    onRestore(entry);
    setMessage(say(`Brought back: ${entry.title}`, `다시 열었습니다: ${entry.title}`));
  };

  return (
    <section className="converter-tray" aria-label={say("Output", "내보내기")}>
      <div className="converter-tray__line">
        <p className="converter-tray__detail" role="status">
          {message ?? detail}
        </p>
        {replaced && (
          <button type="button" className="converter-key converter-tray__undo" onClick={() => bringBack(replaced)}>
            <Undo2 className="h-4 w-4" aria-hidden />
            {say("Previous drawing", "이전 그림으로")}
          </button>
        )}
      </div>
      <div className="converter-tray__keys">
        <button type="button" className="converter-key converter-tray__copy" onClick={() => void copyShapes()} disabled={!canExport}>
          <Copy className="h-4 w-4" aria-hidden />
          {say("Copy for Excalidraw", "Excalidraw로 복사")}
        </button>
        <button type="button" className="converter-key converter-tray__copy" onClick={() => void copyImage()} disabled={!canExport}>
          <ImageIcon className="h-4 w-4" aria-hidden />
          {say("Copy image", "이미지로 복사")}
        </button>
        {FORMATS.map((format) => (
          <button
            key={format}
            type="button"
            className="converter-key converter-tray__download"
            onClick={() => void download(format)}
            disabled={!canExport}
            aria-label={downloadLabel(format)}
            title={downloadLabel(format)}
          >
            <Download className="converter-tray__icon h-4 w-4" aria-hidden />
            {EXPORT_FORMATS[format].label}
          </button>
        ))}
        <button
          type="button"
          className="converter-key converter-tray__history"
          popoverTarget={LIST_ID}
          disabled={earlier.length === 0}
          aria-label={say(`Earlier canvases, ${earlier.length}`, `지난 그림 ${earlier.length}개`)}
        >
          <History className="h-4 w-4" aria-hidden />
          <span className="converter-tray__word">{say("Earlier", "지난 그림")}</span>
          <span className="converter-tray__count">{earlier.length}</span>
        </button>
      </div>

      <div ref={listRef} id={LIST_ID} popover="auto" className="converter-earlier" role="dialog" aria-labelledby={`${LIST_ID}-title`}>
        <h2 id={`${LIST_ID}-title`} className="converter-legend">
          {say("Earlier canvases", "지난 그림")}
        </h2>
        <p className="converter-footnote">{say("Kept in this browser when a new diagram replaces them.", "새 도표로 바뀐 그림을 이 브라우저에 보관합니다.")}</p>
        <ul>
          {earlier.map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                className="converter-earlier__open"
                onClick={() => {
                  listRef.current?.hidePopover();
                  bringBack(entry);
                }}
              >
                <SceneThumb elements={entry.elements} />
                <span className="min-w-0">
                  <span className="converter-slot__name">{entry.title}</span>
                  <span className="converter-earlier__meta">
                    {describeCounts(entry.elements)}
                    <br />
                    {new Date(entry.savedAt).toLocaleString(locale === "ko" ? "ko-KR" : "en-US", { dateStyle: "medium", timeStyle: "short" })}
                  </span>
                </span>
              </button>
              <button
                type="button"
                className="converter-icon-key"
                aria-label={say(`Delete ${entry.title}`, `${entry.title} 지우기`)}
                title={say("Delete", "지우기")}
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
