"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { AlertCircle, FileUp, GripVertical, ImageIcon, Moon, Shapes, Sun, Type } from "lucide-react";
import { useConversion } from "@/hooks/useConversion";
import { MAX_WIDTH, MIN_WIDTH, usePanelResize } from "@/hooks/usePanelResize";
import { useSession, type Engine, type InputMode } from "@/hooks/useSession";
import { EXAMPLES } from "@/lib/examples";
import type { LocalInput } from "@/lib/local-engine";
import { MAX_TEXT_LENGTH } from "@/lib/local-engine/types";
import type { EarlierCanvas, SceneElement } from "@/lib/session-store";
import { EngineKeys } from "./EngineKeys";
import { ExcalidrawWrapper } from "./ExcalidrawWrapper";
import { FileUpload } from "./FileUpload";
import { ImageUpload } from "./ImageUpload";
import { OutputTray } from "./OutputTray";
import { ReadingGuide } from "./ReadingGuide";
import { StatusWindow, type Phase } from "./StatusWindow";
import { TextInput } from "./TextInput";

type View = "panel" | "canvas";

const MODES: readonly { key: InputMode; label: string; icon: typeof Type }[] = [
  { key: "text", label: "Text", icon: Type },
  { key: "file", label: "File", icon: FileUp },
  { key: "image", label: "Image", icon: ImageIcon },
];

const REPO_URL = "https://github.com/cskwork/excalidraw-converter";
const RUN_LOCALLY_URL = `${REPO_URL}#run-locally`;

const MOBILE_QUERY = "(max-width: 767.98px)";

function subscribeToViewport(onChange: () => void): () => void {
  const query = window.matchMedia(MOBILE_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const isMobileViewport = () => window.matchMedia(MOBILE_QUERY).matches;

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

interface ConverterAppProps {
  /** False on hosts without a Claude Code session; everything is then drawn in the browser. */
  claudeAvailable: boolean;
}

export function ConverterApp({ claudeAvailable }: ConverterAppProps) {
  const session = useSession(claudeAvailable);
  const { inputMode, setInputMode, text, setText, theme, engine, setEngine, placeScene, restoreEarlier } = session;
  const panel = usePanelResize();
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingImage, setPendingImage] = useState<File | null>(null);
  const [view, setView] = useState<View>("panel");
  const [editor, setEditor] = useState<ExcalidrawImperativeAPI | null>(null);
  const [isMac, setIsMac] = useState(true);
  const isMobile = useSyncExternalStore(subscribeToViewport, isMobileViewport, () => false);

  const textRef = useRef<HTMLTextAreaElement>(null);
  const tabRefs = useRef<Record<InputMode, HTMLButtonElement | null>>({ text: null, file: null, image: null });

  useEffect(() => {
    setIsMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent));
  }, []);

  // Fetch the drawing code up front, so the first conversion is instant and works offline.
  useEffect(() => {
    if (engine === "device") void import("@/lib/local-engine").catch(() => undefined);
  }, [engine]);

  const showDrawing = useCallback(
    (elements: SceneElement[]) => {
      placeScene(elements);
      if (isMobileViewport()) setView("canvas");
    },
    [placeScene],
  );
  const { isConverting, elapsed, outcome, clearOutcome, convert, cancel, loadSample } = useConversion(showDrawing);

  const input: LocalInput | null =
    inputMode === "text"
      ? text.trim()
        ? { type: "text", text }
        : null
      : inputMode === "file"
        ? pendingFile && { type: "file", file: pendingFile }
        : pendingImage && { type: "image", file: pendingImage };
  const hasInput = input !== null;

  const startConversion = (using: Engine = engine) => {
    if (input) void convert(input, using);
  };

  const drawOnThisDevice = () => {
    setEngine("device");
    startConversion("device");
  };

  const chooseMode = (mode: InputMode) => {
    setInputMode(mode);
    clearOutcome();
  };

  const handleTabKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = index;
    if (e.key === "ArrowRight") next = (index + 1) % MODES.length;
    else if (e.key === "ArrowLeft") next = (index - 1 + MODES.length) % MODES.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = MODES.length - 1;
    else return;
    e.preventDefault();
    const mode = MODES[next].key;
    chooseMode(mode);
    tabRefs.current[mode]?.focus();
  };

  const editText = (value: string) => {
    setText(value);
    clearOutcome();
  };

  const applyExample = (example: string) => {
    chooseMode("text");
    setText(example);
    requestAnimationFrame(() => textRef.current?.focus());
  };

  const handlePanelKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && hasInput && !isConverting) {
      e.preventDefault();
      startConversion();
    }
  };

  const bringBack = (entry: EarlierCanvas) => {
    clearOutcome();
    restoreEarlier(entry);
  };

  const failure = outcome?.kind === "fault" ? outcome.failure : null;
  const phase: Phase = isConverting ? "working" : failure ? "fault" : outcome ? "plotted" : hasInput ? "ready" : "idle";
  const shortcut = isMac ? "Cmd+Enter" : "Ctrl+Enter";
  const plotted = outcome?.kind === "plotted" ? outcome.summary : "";
  const detail: Record<Phase, string> = {
    idle: "Pick a mode, then describe a diagram or drop in a document or picture.",
    ready: "Input loaded. Press Convert.",
    working:
      engine === "claude"
        ? "Claude is drawing your diagram. This can take up to two minutes."
        : "Drawing in this browser.",
    plotted,
    fault: "Stopped. The message below says what happened and what to try.",
  };
  const clockSeconds = isConverting ? elapsed : (outcome?.seconds ?? null);

  const { shapes, arrows } = session.counts;
  const canvasLine = !session.hasContent
    ? "Nothing on the canvas yet."
    : !session.saved
      ? "Not saved: this browser's storage is full or blocked. Press Save to keep it as a file."
      : `${count(shapes, "shape")}, ${count(arrows, "connection")}. Saved in this browser.`;

  return (
    <div
      className="converter-root flex h-[100dvh] flex-col font-sans md:flex-row"
      data-theme={theme}
      data-view={view}
      style={{ ["--panel-w" as string]: `${panel.width}px` }}
    >
      {/* Mobile only: switch between the instrument and the canvas */}
      <div className="converter-viewswitch gap-1.5 px-3 py-2" role="tablist" aria-label="View">
        {(["panel", "canvas"] as const).map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            onClick={() => setView(v)}
            className={`converter-key converter-tab !min-h-[44px] !flex-row ${view === v ? "is-active" : ""}`}
          >
            <span className="converter-tab__led !top-1/2 !-translate-y-1/2" aria-hidden />
            {v === "panel" ? "Panel" : "Canvas"}
          </button>
        ))}
      </div>

      <aside
        className="converter-sidebar flex min-h-0 flex-1 flex-shrink-0 flex-col md:flex-none"
        style={{ width: panel.width }}
        onKeyDown={handlePanelKey}
        aria-label="Converter controls"
      >
        {/* Header plate */}
        <div className="flex items-start justify-between gap-3 px-4 pb-3 pt-4">
          <div className="min-w-0">
            <h1 className="converter-heading">Excalidraw Converter</h1>
            <p className="converter-subheading mt-1">Turn anything into editable diagrams</p>
          </div>
          <button
            type="button"
            onClick={session.toggleTheme}
            className="converter-key converter-toggle flex-shrink-0"
            aria-pressed={theme === "dark"}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          >
            {theme === "dark" ? <Sun className="h-3.5 w-3.5" aria-hidden /> : <Moon className="h-3.5 w-3.5" aria-hidden />}
            <span className="converter-toggle__label">{theme === "dark" ? "Light" : "Dark"}</span>
          </button>
        </div>

        <div className="px-4 pb-3">
          <StatusWindow phase={phase} seconds={clockSeconds} detail={detail[phase]} />
        </div>

        {/* Mode keys */}
        <div className="flex gap-2 px-4 pb-4" role="tablist" aria-label="Input mode">
          {MODES.map(({ key, label, icon: Icon }, index) => (
            <button
              key={key}
              ref={(el) => {
                tabRefs.current[key] = el;
              }}
              type="button"
              role="tab"
              id={`mode-tab-${key}`}
              aria-selected={inputMode === key}
              aria-controls="mode-panel"
              tabIndex={inputMode === key ? 0 : -1}
              onClick={() => chooseMode(key)}
              onKeyDown={(e) => handleTabKey(e, index)}
              className={`converter-key converter-tab ${inputMode === key ? "is-active" : ""}`}
            >
              <span className="converter-tab__led" aria-hidden />
              <Icon className="h-4 w-4" aria-hidden />
              {label}
            </button>
          ))}
        </div>

        <div className="converter-groove mx-4" />

        {/* Input bay */}
        <div
          className="converter-scroll flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-4"
          id="mode-panel"
          role="tabpanel"
          aria-labelledby={`mode-tab-${inputMode}`}
        >
          {inputMode === "text" && <TextInput ref={textRef} value={text} onChange={editText} maxLength={MAX_TEXT_LENGTH} />}
          {inputMode === "file" && (
            <FileUpload selected={pendingFile} onSelect={(f) => { setPendingFile(f); clearOutcome(); }} onClear={() => setPendingFile(null)} />
          )}
          {inputMode === "image" && (
            <ImageUpload selected={pendingImage} onSelect={(f) => { setPendingImage(f); clearOutcome(); }} onClear={() => setPendingImage(null)} />
          )}

          {engine === "device" && <ReadingGuide mode={inputMode} />}

          <section aria-labelledby="examples-heading" className="flex flex-col gap-2">
            <h2 id="examples-heading" className="converter-legend">
              Examples
            </h2>
            <div className="converter-cells">
              {EXAMPLES.map((example) => (
                <button
                  key={example.title}
                  type="button"
                  className="converter-key converter-cell"
                  onClick={() => applyExample(example.text)}
                >
                  <span className="converter-cell__code">{example.format}</span>
                  {example.title}
                </button>
              ))}
            </div>
            <button type="button" className="converter-key w-full !justify-start gap-2" onClick={() => void loadSample()}>
              <Shapes className="h-4 w-4" aria-hidden />
              Load sample diagram
            </button>
          </section>
        </div>

        {/* Fault message */}
        {failure && (
          <div role="alert" className="converter-card converter-card--error mx-4 mb-3 flex items-start gap-2 px-3 py-2.5 text-[0.875rem] leading-snug">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden />
            <div className="flex flex-col gap-2">
              <span>{failure.message}</span>
              {failure.kind === "engine" && (
                <span className="flex flex-wrap gap-x-3 gap-y-1">
                  <button type="button" className="font-semibold underline underline-offset-2" onClick={drawOnThisDevice}>
                    Draw it on this device
                  </button>
                  <button type="button" className="font-semibold underline underline-offset-2" onClick={() => void loadSample()}>
                    Try the sample instead
                  </button>
                  <a className="font-semibold underline underline-offset-2" href={RUN_LOCALLY_URL} target="_blank" rel="noreferrer">
                    Run it locally
                  </a>
                </span>
              )}
            </div>
          </div>
        )}

        {/* Commit key */}
        <div className="flex flex-col gap-2.5 px-4 pb-4 pt-1">
          {claudeAvailable && <EngineKeys value={engine} onChange={setEngine} disabled={isConverting} />}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => startConversion()}
              disabled={isConverting || !hasInput}
              aria-keyshortcuts="Meta+Enter Control+Enter"
              className={`converter-primary ${isConverting ? "is-working" : ""} ${!isConverting && !hasInput ? "is-disabled" : ""}`}
            >
              <span>{isConverting ? "Converting..." : "Convert to Diagram"}</span>
              {!isConverting && (
                <kbd className="converter-kbd" aria-hidden>
                  {shortcut}
                </kbd>
              )}
            </button>
            {isConverting && (
              <button type="button" onClick={cancel} className="converter-key !min-h-[54px] flex-shrink-0">
                Cancel
              </button>
            )}
          </div>
          <p className="converter-footnote">
            {engine === "claude" ? (
              "Claude runs through Claude Code on the machine serving this app, and your input is sent to it."
            ) : claudeAvailable ? (
              "Drawn in this browser. Your input isn't uploaded."
            ) : (
              <>
                Drawn in this browser. Your input isn&apos;t uploaded. For loose prose and photos,{" "}
                <a href={RUN_LOCALLY_URL} target="_blank" rel="noreferrer">
                  run it locally with Claude
                </a>
                .
              </>
            )}
          </p>
        </div>
      </aside>

      {/* Resize handle (desktop) */}
      <div
        onMouseDown={panel.startResize}
        onKeyDown={panel.handleResizeKey}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize panel"
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={MAX_WIDTH}
        aria-valuenow={panel.width}
        tabIndex={0}
        className="converter-resize hidden w-[6px] flex-shrink-0 cursor-col-resize items-center justify-center md:flex"
      >
        <GripVertical className="h-4 w-4" aria-hidden />
      </div>

      <main className="converter-canvas flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="min-h-0 flex-1">
          <ExcalidrawWrapper
            scene={session.scene}
            hasContent={session.hasContent}
            visible={view === "canvas" || !isMobile}
            onChange={session.handleElementsChange}
            onReady={setEditor}
            theme={theme}
          />
        </div>
        <OutputTray
          api={editor}
          hasContent={session.hasContent}
          // On a phone the status window is on the other view, so the result is repeated here.
          detail={isMobile && plotted && session.saved ? plotted : canvasLine}
          outcome={outcome}
          earlier={session.earlier}
          onRestore={bringBack}
          onRemove={session.removeEarlier}
        />
      </main>
    </div>
  );
}
