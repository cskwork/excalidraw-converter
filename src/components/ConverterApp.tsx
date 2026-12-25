"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { AlertCircle, FileUp, GripVertical, ImageIcon, Moon, Shapes, Sun, Type } from "lucide-react";
import { useConversion } from "@/hooks/useConversion";
import { MAX_WIDTH, MIN_WIDTH, usePanelResize } from "@/hooks/usePanelResize";
import { useSession, type Engine, type InputMode } from "@/hooks/useSession";
import { examplesIn } from "@/lib/examples";
import { LOCALE_COOKIE, sayIn, setLocale as setMessageLocale, type Locale } from "@/lib/i18n";
import type { LocalInput, UnnamedShape } from "@/lib/local-engine";
import { MAX_TEXT_LENGTH } from "@/lib/local-engine/types";
import { readChoice, STORAGE_KEYS, writeStored, type EarlierCanvas, type SceneElement } from "@/lib/session-store";
import { EngineKeys } from "./EngineKeys";
import { ExcalidrawWrapper } from "./ExcalidrawWrapper";
import { FileUpload } from "./FileUpload";
import { ImageUpload } from "./ImageUpload";
import { LocaleContext } from "./LocaleContext";
import { NameShapes } from "./NameShapes";
import { OutputTray } from "./OutputTray";
import { ReadingGuide } from "./ReadingGuide";
import { StatusWindow, type Phase } from "./StatusWindow";
import { TextInput } from "./TextInput";

const VIEWS = ["panel", "canvas"] as const;
type View = (typeof VIEWS)[number];

const MODES: readonly { key: InputMode; label: readonly [en: string, ko: string]; icon: typeof Type }[] = [
  { key: "text", label: ["Text", "글"], icon: Type },
  { key: "file", label: ["File", "파일"], icon: FileUp },
  { key: "image", label: ["Image", "사진"], icon: ImageIcon },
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
  initialLocale: Locale;
}

export function ConverterApp({ claudeAvailable, initialLocale }: ConverterAppProps) {
  const [locale, setLocale] = useState(initialLocale);
  const say = sayIn(locale);
  // Messages made outside React follow along; on the server they would leak between visitors.
  if (typeof window !== "undefined") setMessageLocale(locale);

  const session = useSession(claudeAvailable);
  const { inputMode, setInputMode, text, setText, theme, engine, setEngine, placeScene, restoreEarlier } = session;
  const panel = usePanelResize();
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingImage, setPendingImage] = useState<File | null>(null);
  const [view, setView] = useState<View>("panel");
  /** Whether there is input that has not been drawn yet; a restored draft beside a restored drawing is not. */
  const [inputChanged, setInputChanged] = useState(false);
  const [replaced, setReplaced] = useState<EarlierCanvas | null>(null);
  const [unnamed, setUnnamed] = useState<readonly UnnamedShape[]>([]);
  const [oneSelected, setOneSelected] = useState(false);
  const [showLabelTip, setShowLabelTip] = useState(false);
  const [editor, setEditor] = useState<ExcalidrawImperativeAPI | null>(null);
  const [isMac, setIsMac] = useState(true);
  const isMobile = useSyncExternalStore(subscribeToViewport, isMobileViewport, () => false);

  const textRef = useRef<HTMLTextAreaElement>(null);
  const tabRefs = useRef<Record<InputMode, HTMLButtonElement | null>>({ text: null, file: null, image: null });

  useEffect(() => {
    setIsMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent));
  }, []);

  const switchView = useCallback((next: View) => {
    setView(next);
    writeStored(STORAGE_KEYS.view, next);
  }, []);

  // Coming back on a phone shows the drawing, unless the visitor left from the panel.
  useEffect(() => {
    if (session.restored) setView(readChoice(STORAGE_KEYS.view, VIEWS) ?? "canvas");
  }, [session.restored]);

  // Fetch the drawing code up front, so the first conversion is instant and works offline.
  useEffect(() => {
    if (engine === "device") void import("@/lib/local-engine").catch(() => undefined);
  }, [engine]);

  const showDrawing = useCallback(
    (elements: SceneElement[], found: readonly UnnamedShape[] = []) => {
      setReplaced(placeScene(elements));
      setUnnamed(found);
      setShowLabelTip(false);
      setInputChanged(false);
      if (isMobileViewport()) switchView("canvas");
    },
    [placeScene, switchView],
  );
  const { isConverting, elapsed, outcome, clearOutcome, settleOutcome, convert, cancel, loadSample } = useConversion(showDrawing);

  const switchLocale = () => {
    const next: Locale = locale === "ko" ? "en" : "ko";
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.lang = next;
    clearOutcome();
    setLocale(next);
  };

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

  const finishNaming = (closed: boolean) => {
    setUnnamed([]);
    setShowLabelTip(closed && !(outcome?.kind === "plotted" && outcome.check));
    settleOutcome();
  };

  const inputEdited = () => {
    setInputChanged(true);
    clearOutcome();
  };

  const editText = (value: string) => {
    setText(value);
    inputEdited();
  };

  const applyExample = (example: string) => {
    chooseMode("text");
    editText(example);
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
    setReplaced(null);
    setUnnamed([]);
    setShowLabelTip(false);
    setInputChanged(false);
    restoreEarlier(entry);
  };

  const failure = outcome?.kind === "fault" ? outcome.failure : null;
  const isWaiting = hasInput && (inputChanged || !session.hasContent);
  const phase: Phase = isConverting
    ? "working"
    : failure
      ? "fault"
      : outcome
        ? "plotted"
        : isWaiting
          ? "ready"
          : session.hasContent
            ? "saved"
            : "idle";
  const shortcut = isMac ? "Cmd+Enter" : "Ctrl+Enter";
  const plotted = outcome?.kind === "plotted" ? outcome.summary : "";
  const detail: Record<Phase, string> = {
    idle: {
      text: say("Write or paste something below, or press an example.", "아래에 내용을 적거나 예시를 누르세요."),
      file: say("Choose a document. It becomes a diagram you can edit.", "문서를 고르면 고칠 수 있는 도표로 바꿉니다."),
      image: say("Choose a picture of a diagram. Its shapes are redrawn.", "도표 사진을 고르면 도형을 다시 그립니다."),
    }[inputMode],
    saved: !session.saved
      ? say("This drawing isn't saved: this browser's storage is full or blocked.", "저장 공간이 없어 이 그림을 저장하지 못했습니다.")
      : isMobile
        ? say("Your drawing is kept. Press Canvas to open it.", "그리던 그림이 있습니다. 위쪽 ‘그림’을 누르면 열립니다.")
        : say("Your drawing is saved. Keep editing it on the canvas.", "그리던 그림을 저장했습니다. 오른쪽에서 계속 고치세요."),
    ready: session.hasContent
      ? say("Press Convert. The drawing on the canvas moves to Earlier.", "‘도표로 변환’을 누르세요. 지금 그림은 ‘지난 그림’에 남습니다.")
      : say("Press Convert to draw it.", "‘도표로 변환’을 누르면 그립니다."),
    working:
      engine === "claude"
        ? say("Claude is drawing your diagram. This can take up to two minutes.", "Claude가 그리고 있습니다. 2분까지 걸릴 수 있습니다.")
        : say("Drawing in this browser.", "이 브라우저에서 그리고 있습니다."),
    plotted,
    fault: say("Stopped. The message below says what happened and what to try.", "멈췄습니다. 아래에서 이유와 방법을 확인하세요."),
  };
  const clockSeconds = isConverting ? elapsed : (outcome?.seconds ?? null);

  const { shapes, arrows } = session.counts;
  const canvasLine = !session.hasContent
    ? say("Nothing on the canvas yet.", "아직 그림이 없습니다.")
    : !session.saved
      ? say(
          "Not saved: this browser's storage is full or blocked. Download the .excalidraw file to keep it.",
          "저장하지 못했습니다. 브라우저 저장 공간이 가득 찼거나 막혀 있으니 .excalidraw 파일로 내려받아 주세요.",
        )
      : say(
          `${count(shapes, "shape")}, ${count(arrows, "connection")}. Saved in this browser.`,
          `도형 ${shapes}개, 연결 ${arrows}개. 이 브라우저에 저장했습니다.`,
        );

  const labelTip = say("Press a shape twice to write in it.", "도형을 두 번 누르면 글자를 쓸 수 있습니다.");
  const localLink = (label: string) => (
    <a href={RUN_LOCALLY_URL} target="_blank" rel="noreferrer">
      {label}
    </a>
  );
  const more = claudeAvailable
    ? undefined
    : say(
        <>To read handwriting and free-form writing, {localLink("run it locally with Claude")}.</>,
        <>손글씨와 자유롭게 쓴 글까지 읽으려면 {localLink("내 컴퓨터에서 Claude로 실행")}하세요.</>,
      );
  const themeAction = theme === "dark" ? say("Switch to light mode", "밝은 화면으로 바꾸기") : say("Switch to dark mode", "어두운 화면으로 바꾸기");
  const languageAction = say("한국어로 보기", "View in English");

  return (
    <LocaleContext.Provider value={locale}>
    <div
      className="converter-root flex h-[100dvh] flex-col font-sans md:flex-row"
      data-theme={theme}
      data-view={view}
      style={{ ["--panel-w" as string]: `${panel.width}px` }}
    >
      {/* Mobile only: switch between the instrument and the canvas */}
      <div className="converter-viewswitch gap-1.5 px-3 py-2" role="tablist" aria-label={say("View", "화면")}>
        {VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            onClick={() => switchView(v)}
            className={`converter-key converter-tab ${view === v ? "is-active" : ""}`}
          >
            <span className="converter-tab__led" aria-hidden />
            {v === "panel" ? say("Panel", "입력") : say("Canvas", "그림")}
          </button>
        ))}
      </div>

      <aside
        className="converter-sidebar flex min-h-0 flex-1 flex-shrink-0 flex-col md:flex-none"
        style={{ width: panel.width }}
        onKeyDown={handlePanelKey}
        aria-label={say("Converter controls", "변환 입력")}
      >
        {/* Header plate */}
        <div className="px-4 pb-3 pt-3">
          <div className="flex items-center gap-2">
            <h1 className="converter-heading min-w-0 flex-1">Excalidraw Converter</h1>
            <button
              type="button"
              onClick={switchLocale}
              className="converter-key converter-plate-key"
              lang={locale === "ko" ? "en" : "ko"}
              aria-label={languageAction}
              title={languageAction}
            >
              {say("한", "EN")}
            </button>
            <button
              type="button"
              onClick={session.toggleTheme}
              className="converter-key converter-plate-key"
              aria-pressed={theme === "dark"}
              aria-label={themeAction}
              title={themeAction}
            >
              {theme === "dark" ? <Sun className="h-4 w-4" aria-hidden /> : <Moon className="h-4 w-4" aria-hidden />}
              <span className="sr-only">{theme === "dark" ? say("Light", "밝게") : say("Dark", "어둡게")}</span>
            </button>
          </div>
          <p className="converter-subheading">{say("Turn anything into editable diagrams", "글과 사진을 고칠 수 있는 도표로 바꿉니다")}</p>
        </div>

        <div className="px-4 pb-3">
          <StatusWindow phase={phase} seconds={clockSeconds} detail={detail[phase]} />
        </div>

        {/* Mode keys */}
        <div className="flex gap-2 px-4 pb-3.5" role="tablist" aria-label={say("Input mode", "넣을 것")}>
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
              {say(...label)}
            </button>
          ))}
        </div>

        <div className="converter-groove mx-4" />

        {/* Input bay */}
        <div
          className="converter-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-3.5"
          id="mode-panel"
          role="tabpanel"
          aria-labelledby={`mode-tab-${inputMode}`}
        >
          {inputMode === "text" && <TextInput ref={textRef} value={text} onChange={editText} maxLength={MAX_TEXT_LENGTH} />}
          {inputMode === "file" && (
            <FileUpload selected={pendingFile} onSelect={(f) => { setPendingFile(f); inputEdited(); }} onClear={() => setPendingFile(null)} />
          )}
          {inputMode === "image" && (
            <ImageUpload selected={pendingImage} onSelect={(f) => { setPendingImage(f); inputEdited(); }} onClear={() => setPendingImage(null)} />
          )}

          {inputMode === "text" && (
          <section aria-labelledby="examples-heading" className="flex flex-col gap-2">
            <h2 id="examples-heading" className="converter-legend">
              {say("Examples", "예시")}
            </h2>
            <div className="converter-cells">
              {examplesIn(locale).map((example) => (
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
          </section>
          )}

          {engine === "device" && <ReadingGuide mode={inputMode} more={more} />}

          <button type="button" className="converter-key w-full flex-shrink-0 !justify-start gap-2" onClick={() => void loadSample()}>
            <Shapes className="h-4 w-4" aria-hidden />
            {say("Load sample diagram", "완성된 예시 그림 열기")}
          </button>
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
                    {say("Draw it on this device", "이 기기에서 그리기")}
                  </button>
                  <button type="button" className="font-semibold underline underline-offset-2" onClick={() => void loadSample()}>
                    {say("Try the sample instead", "예시 그림 열기")}
                  </button>
                  <a className="font-semibold underline underline-offset-2" href={RUN_LOCALLY_URL} target="_blank" rel="noreferrer">
                    {say("Run it locally", "내 컴퓨터에서 실행")}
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
              <span>{isConverting ? say("Converting...", "그리는 중") : say("Convert to Diagram", "도표로 변환")}</span>
              {!isConverting && (
                <kbd className="converter-kbd" aria-hidden>
                  {shortcut}
                </kbd>
              )}
            </button>
            {isConverting && (
              <button type="button" onClick={cancel} className="converter-key !min-h-[54px] flex-shrink-0">
                {say("Cancel", "취소")}
              </button>
            )}
          </div>
          <p className="converter-footnote">
            {engine === "claude"
              ? say(
                  "Claude runs through Claude Code on the machine serving this app, and your input is sent to it.",
                  "이 앱을 실행한 컴퓨터의 Claude Code로 내용을 보내서 그립니다.",
                )
              : say("Drawn in this browser. Nothing is uploaded.", "이 브라우저 안에서 그리며 어디에도 올리지 않습니다.")}
          </p>
        </div>
      </aside>

      {/* Resize handle (desktop) */}
      <div
        onMouseDown={panel.startResize}
        onKeyDown={panel.handleResizeKey}
        role="separator"
        aria-orientation="vertical"
        aria-label={say("Resize panel", "입력 칸 너비 조절")}
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={MAX_WIDTH}
        aria-valuenow={panel.width}
        tabIndex={0}
        className="converter-resize hidden w-[6px] flex-shrink-0 cursor-col-resize items-center justify-center md:flex"
      >
        <GripVertical className="h-4 w-4" aria-hidden />
      </div>

      <main className="converter-canvas flex min-h-0 min-w-0 flex-1 flex-col">
        {editor && unnamed.length > 0 && <NameShapes key={unnamed[0].id} api={editor} shapes={unnamed} onDone={finishNaming} />}
        <div className="min-h-0 flex-1">
          <ExcalidrawWrapper
            scene={session.scene}
            hasContent={session.hasContent}
            visible={view === "canvas" || !isMobile}
            onChange={session.handleElementsChange}
            onSelectOne={setOneSelected}
            onReady={setEditor}
            theme={theme}
          />
        </div>
        <OutputTray
          api={editor}
          hasContent={session.hasContent}
          // On a phone the status window is on the other view, so the result is repeated here.
          detail={oneSelected || showLabelTip ? labelTip : isMobile && plotted && session.saved ? plotted : canvasLine}
          outcome={outcome}
          earlier={session.earlier}
          replaced={session.earlier.find((entry) => entry.id === replaced?.id) ?? null}
          onRestore={bringBack}
          onRemove={session.removeEarlier}
        />
      </main>
    </div>
    </LocaleContext.Provider>
  );
}
