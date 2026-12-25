import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

const FONT_SIZES = [20, 16];

/** Writes `text` in a shape that is on the canvas, replacing what it said. Returns false when the shape is gone. */
export async function labelShape(api: ExcalidrawImperativeAPI, id: string, text: string): Promise<boolean> {
  const { bumpVersion, CaptureUpdateAction, convertToExcalidrawElements, newElementWith } = await import("@excalidraw/excalidraw");
  const scene = api.getSceneElementsIncludingDeleted();
  const shape = scene.find((el) => el.id === id && !el.isDeleted);
  if (!shape || (shape.type !== "rectangle" && shape.type !== "ellipse" && shape.type !== "diamond")) return false;

  const { type, x, y, width, height, strokeColor } = shape;
  const build = (fontSize: number) =>
    convertToExcalidrawElements([{ type, id, x, y, width, height, strokeColor, label: { text, fontSize } }], { regenerateIds: false });
  // Excalidraw grows a shape around a long label; try smaller letters before accepting that.
  const [container, label] = FONT_SIZES.map(build).find(([grown]) => grown.height <= height) ?? build(FONT_SIZES.at(-1) as number);

  const old = new Set((shape.boundElements ?? []).filter((bound) => bound.type === "text").map((bound) => bound.id));
  const boundElements = [...(shape.boundElements ?? []).filter((bound) => !old.has(bound.id)), { type: "text" as const, id: label.id }];
  const elements = scene.flatMap((el) => {
    if (el.id === id) return [newElementWith(shape, { height: container.height, boundElements }), bumpVersion(label)];
    return [old.has(el.id) ? newElementWith(el, { isDeleted: true }) : el];
  });
  api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  return true;
}
