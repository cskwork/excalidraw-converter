import { countScene } from "../convert-client";
import { say } from "../i18n";
import { approximateMeasure, FONT_SIZE, graphSkeletons, tableSkeletons, type Measure } from "./layout";
import { shapeNotes, styleFlowchart } from "./mermaid-shapes";
import { readDocument, readText } from "./read-input";
import { plural } from "./text-utils";
import { traceImage, traceSkeletons, writtenShapes, type Pixels } from "./trace-image";
import { UnreadableInputError, type Box, type Reading, type Skeleton } from "./types";

/**
 * Browser entry of the on-device engine. Everything that needs the DOM,
 * Excalidraw or Mermaid lives here; the readers, layout and tracer are pure.
 */

export type LocalInput =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "file"; readonly file: File }
  | { readonly type: "image"; readonly file: File };

export interface LocalDrawing {
  readonly elements: Record<string, unknown>[];
  readonly summary: string;
  /** Shapes with writing in the picture, in reading order, for the visitor to name. */
  readonly unnamed?: readonly UnnamedShape[];
  /** What the visitor should compare with the picture; still true once the shapes are named. */
  readonly check?: string;
}

export interface UnnamedShape {
  readonly id: string;
  /** The piece of the picture that shows the writing. */
  readonly picture: string;
}

const MAX_TRACE_SIDE = 1_000;
const FLOWCHART = /^\s*(graph|flowchart)\b/m;

export async function drawOnDevice(input: LocalInput): Promise<LocalDrawing> {
  if (input.type === "image") {
    const { pixels, canvas } = await readPixels(input.file);
    const trace = traceImage(pixels);
    const elements = await buildElements(traceSkeletons(trace));
    const unnamed = writtenShapes(trace).map(({ index, area }): UnnamedShape => ({ id: String(elements[index].id), picture: cutOut(canvas, area) }));
    const check =
      trace.missed > 0
        ? say(
            `${plural(trace.missed, "line or word", "lines or words")} in the picture could not be copied. Press an arrow twice to write beside it, and draw any missing shape yourself.`,
            `사진에서 옮기지 못한 선이나 글자가 ${trace.missed}곳 있습니다. 화살표 옆 글자는 화살표를 두 번 눌러 적고, 빠진 도형은 직접 그려 주세요.`,
          )
        : undefined;
    const notes = unnamed.length > 0
      ? [say("Type the words from your picture in the strip above it.", "사진 속 글자는 그림 위 칸에 적어 주세요.")]
      : [say("Press a shape twice to write in it.", "도형을 두 번 누르면 글자를 쓸 수 있습니다.")];
    if (trace.edges.some((edge) => edge.heads === "none")) notes.push(say("Lines without a clear direction have no arrowhead.", "방향이 불분명한 선에는 화살촉을 넣지 않았습니다."));
    if (trace.guessed) notes.push(say("Some lines meet or overlap, so check which shapes they join.", "겹치거나 만나는 선이 있으니 맞게 이어졌는지 확인해 주세요."));
    return { elements, summary: [tally(elements, say("the image", "사진")), ...(check ? [check] : []), ...notes].join(" "), unnamed, check };
  }
  const reading = input.type === "text" ? readText(input.text) : readDocument(input.file.name, await input.file.text());
  const elements = await buildElements(await skeletonsFor(reading));
  // The header is not a row of data, unless it is all there is.
  const drawn =
    reading.kind === "table"
      ? say(
          `Drew a table of ${plural(Math.max(1, reading.rows.length - 1), "row")} and ${plural(reading.rows[0].length, "column")}.`,
          `${Math.max(1, reading.rows.length - 1)}행 ${reading.rows[0].length}열 표를 그렸습니다.`,
        )
      : tally(elements, reading.source);
  return { elements, summary: [drawn, ...reading.notes, ...(reading.kind === "mermaid" && FLOWCHART.test(reading.code) ? shapeNotes(reading.code) : [])].join(" ") };
}

function tally(elements: Record<string, unknown>[], source: string): string {
  const { shapes, arrows } = countScene(elements);
  return say(
    `Drew ${plural(shapes, "shape")} and ${plural(arrows, "connection")} from ${source}.`,
    `${source}에서 도형 ${shapes}개와 연결 ${arrows}개를 그렸습니다.`,
  );
}

async function skeletonsFor(reading: Reading): Promise<Skeleton[]> {
  if (reading.kind === "mermaid") return mermaidSkeletons(reading.code);
  await loadHandDrawnFont();
  const measure = canvasMeasure();
  if (reading.kind === "table") return tableSkeletons(reading.rows, reading.title, measure);
  return graphSkeletons(reading.graph, measure, reading.kind === "steps");
}

async function mermaidSkeletons(code: string): Promise<Skeleton[]> {
  const { parseMermaidToExcalidraw } = await import("@excalidraw/mermaid-to-excalidraw");
  try {
    const { elements, files } = await parseMermaidToExcalidraw(code, { themeVariables: { fontSize: `${FONT_SIZE}px` } });
    if (files && Object.keys(files).length > 0) {
      throw new UnreadableInputError(say("This Mermaid diagram uses features that can't be drawn as editable shapes.", "이 Mermaid에는 고칠 수 있는 도형으로 그리지 못하는 기능이 있습니다."));
    }
    if (elements.length === 0) throw new UnreadableInputError(say("This Mermaid diagram is empty. Add at least one shape.", "Mermaid에 그릴 도형이 없습니다. 하나 이상 넣어 주세요."));
    return FLOWCHART.test(code) ? styleFlowchart(elements, code) : (elements as Skeleton[]);
  } catch (error) {
    if (error instanceof UnreadableInputError) throw error;
    const reason = error instanceof Error ? error.message.split("\n").slice(0, 2).join(" ") : "unknown problem";
    throw new UnreadableInputError(
      say(
        `Mermaid couldn't read this diagram: ${reason.replace(/[.\s:]+$/, "")}. Check that line and try again.`,
        `Mermaid 문법을 읽지 못했습니다: ${reason.replace(/[.\s:]+$/, "")}. 그 줄을 고친 뒤 다시 변환해 주세요.`,
      ),
    );
  } finally {
    // Mermaid leaves its scratch nodes behind when rendering fails.
    document.querySelectorAll("#dmermaid-to-excalidraw, #mermaid-diagram").forEach((el) => el.remove());
  }
}

/** Expands skeletons into full elements with bound labels and arrows. Also used for the sample diagram. */
export async function buildElements(skeletons: Skeleton[]): Promise<Record<string, unknown>[]> {
  const { convertToExcalidrawElements } = await import("@excalidraw/excalidraw");
  await loadHandDrawnFont();
  return convertToExcalidrawElements(
    skeletons as unknown as Parameters<typeof convertToExcalidrawElements>[0],
  ) as unknown as Record<string, unknown>[];
}

/** Labels are measured while elements are built, so wait for the hand-drawn face, but never for long. */
async function loadHandDrawnFont(): Promise<void> {
  await Promise.race([
    document.fonts.load(`${FONT_SIZE}px "Excalifont"`).catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, 1_500)),
  ]);
}

function canvasMeasure(): Measure {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return approximateMeasure;
  return (text, fontSize) => {
    context.font = `${fontSize}px Excalifont, Xiaolai, sans-serif`;
    return context.measureText(text).width;
  };
}

async function readPixels(file: File): Promise<{ pixels: Pixels; canvas: HTMLCanvasElement }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new UnreadableInputError(say("This image couldn't be opened. It may be damaged; try saving it again as PNG.", "사진을 열지 못했습니다. 파일이 손상되었을 수 있으니 PNG로 다시 저장해 주세요."));
  }
  const scale = Math.min(1, MAX_TRACE_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new UnreadableInputError(say("This browser can't read image pixels, so the image can't be traced here.", "이 브라우저에서는 사진을 읽을 수 없습니다. 다른 브라우저에서 열어 주세요."));
  // Transparent pictures are read as if they sat on white paper.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return { pixels: context.getImageData(0, 0, canvas.width, canvas.height), canvas };
}

/** A piece of the picture, sharp enough to read in a small frame. */
function cutOut(source: HTMLCanvasElement, area: Box): string {
  const piece = document.createElement("canvas");
  piece.width = Math.max(1, Math.round(area.width));
  piece.height = Math.max(1, Math.round(area.height));
  piece.getContext("2d")?.drawImage(source, area.x, area.y, area.width, area.height, 0, 0, piece.width, piece.height);
  return piece.toDataURL("image/png");
}
