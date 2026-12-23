import { countScene } from "../convert-client";
import { approximateMeasure, FONT_SIZE, graphSkeletons, tableSkeletons, type Measure } from "./layout";
import { readDocument, readText } from "./read-input";
import { plural } from "./text-utils";
import { traceImage, traceSkeletons, type Pixels } from "./trace-image";
import { FILL, UnreadableInputError, type Reading, type Skeleton } from "./types";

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
}

const MAX_TRACE_SIDE = 1_000;

export async function drawOnDevice(input: LocalInput): Promise<LocalDrawing> {
  if (input.type === "image") {
    const trace = traceImage(await readPixels(input.file));
    const elements = await buildElements(traceSkeletons(trace));
    const notes = ["Its text isn't read: double-click a shape to label it."];
    if (trace.edges.some((edge) => edge.heads === "none")) notes.push("Lines without a clear direction have no arrowhead.");
    if (trace.guessed) notes.push("Some lines meet or overlap, so check which shapes they join.");
    return { elements, summary: [tally(elements, "the image"), ...notes].join(" ") };
  }
  const reading = input.type === "text" ? readText(input.text) : readDocument(input.file.name, await input.file.text());
  const elements = await buildElements(await skeletonsFor(reading));
  // The header is not a row of data, unless it is all there is.
  const drawn =
    reading.kind === "table"
      ? `Drew a table of ${plural(Math.max(1, reading.rows.length - 1), "row")} and ${plural(reading.rows[0].length, "column")}.`
      : tally(elements, reading.source);
  return { elements, summary: [drawn, ...reading.notes].join(" ") };
}

function tally(elements: Record<string, unknown>[], source: string): string {
  const { shapes, arrows } = countScene(elements);
  return `Drew ${plural(shapes, "shape")} and ${plural(arrows, "connection")} from ${source}.`;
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
      throw new UnreadableInputError("This Mermaid diagram uses features that can't be drawn as editable shapes.");
    }
    if (elements.length === 0) throw new UnreadableInputError("This Mermaid diagram is empty. Add at least one shape.");
    return /^\s*(graph|flowchart)\b/m.test(code) ? elements.map(styleFlowchartShape) : (elements as Skeleton[]);
  } catch (error) {
    if (error instanceof UnreadableInputError) throw error;
    const reason = error instanceof Error ? error.message.split("\n").slice(0, 2).join(" ") : "unknown problem";
    throw new UnreadableInputError(`Mermaid couldn't read this diagram: ${reason.replace(/[.\s:]+$/, "")}. Check that line and try again.`);
  } finally {
    // Mermaid leaves its scratch nodes behind when rendering fails.
    document.querySelectorAll("#dmermaid-to-excalidraw, #mermaid-diagram").forEach((el) => el.remove());
  }
}

const FLOWCHART_FILL: Readonly<Record<string, string>> = {
  rectangle: FILL.step,
  ellipse: FILL.terminal,
  diamond: FILL.decision,
};

/** Gives uncoloured flowchart shapes the same fills as the other notations; colours set in Mermaid stay. */
function styleFlowchartShape(element: object): Skeleton {
  const skeleton = element as Skeleton;
  const fill = FLOWCHART_FILL[String(skeleton.type)];
  if (!fill) return skeleton;
  const label = skeleton.label as { text: string; fontSize?: number } | undefined;
  // A diamond offers half its width to the label, and hand-drawn letters run wider than Mermaid expects.
  const smaller = skeleton.type === "diamond" && label ? { label: { ...label, fontSize: 16 } } : {};
  return { fillStyle: "solid", ...skeleton, backgroundColor: skeleton.backgroundColor ?? fill, ...smaller };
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

async function readPixels(file: File): Promise<Pixels> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new UnreadableInputError("This image couldn't be opened. It may be damaged; try saving it again as PNG.");
  }
  const scale = Math.min(1, MAX_TRACE_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new UnreadableInputError("This browser can't read image pixels, so the image can't be traced here.");
  // Transparent pictures are read as if they sat on white paper.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return context.getImageData(0, 0, canvas.width, canvas.height);
}
