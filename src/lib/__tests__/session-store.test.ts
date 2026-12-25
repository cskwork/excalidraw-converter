import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  findEarlier,
  forgetEarlier,
  keepEarlier,
  MAX_EARLIER,
  readChoice,
  readEarlier,
  readElements,
  saveCanvas,
  sceneTitle,
  STORAGE_KEYS,
  UNTITLED,
  type SceneElement,
} from "../session-store";
import { clipboardScene, exportFileName } from "../export-scene";

const box = (id: string, extra: SceneElement = {}): SceneElement => ({ id, type: "rectangle", x: 0, y: 0, width: 9, height: 9, version: 1, ...extra });
const label = (text: string, fontSize = 20, y = 0): SceneElement => ({ id: text, type: "text", text, fontSize, y });

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("stored values", () => {
  it.each(["{ broken", '{"a":1}', "null", '"text"', "[1,null,{}]"])("reads damaged canvas data %j as an empty canvas", (raw) => {
    localStorage.setItem(STORAGE_KEYS.elements, raw);
    localStorage.setItem(STORAGE_KEYS.earlier, raw);
    expect(readElements()).toEqual([]);
    expect(readEarlier()).toEqual([]);
  });

  it("keeps canvases saved by the previous version and drops deleted elements", () => {
    localStorage.setItem(STORAGE_KEYS.elements, JSON.stringify([box("a"), box("b", { isDeleted: true })]));
    expect(readElements().map((el) => el.id)).toEqual(["a"]);
  });

  it("accepts only known choices", () => {
    localStorage.setItem(STORAGE_KEYS.engine, '"device"');
    expect(readChoice(STORAGE_KEYS.engine, ["device", "claude"])).toBe("device");
    localStorage.setItem(STORAGE_KEYS.engine, '"other"');
    expect(readChoice(STORAGE_KEYS.engine, ["device", "claude"])).toBeNull();
  });
});

describe("earlier canvases", () => {
  it("finds the drawing that was just replaced, also when it had been kept before", () => {
    const list = keepEarlier([box("a", { x: 3 })]);
    expect(findEarlier(list, [box("again", { x: 3, version: 9 })])?.id).toBe(list[0].id);
    expect(findEarlier(list, [box("a", { x: 4 })])).toBeNull();
    expect(findEarlier(list, [])).toBeNull();
  });

  it("keeps the newest first, copies the elements and forgets on request", () => {
    const first = box("a");
    keepEarlier([first], [], 1);
    first.x = 99;
    const list = keepEarlier([box("b", { x: 5 })], [], 2);
    expect(list.map((entry) => entry.savedAt)).toEqual([2, 1]);
    expect(readEarlier()[1].elements[0].x).toBe(0);
    expect(forgetEarlier(list[0].id)).toHaveLength(1);
  });

  it("skips empty canvases and ones that look the same as a kept or incoming one", () => {
    expect(keepEarlier([])).toEqual([]);
    expect(keepEarlier([box("a")], [box("other", { seed: 7, version: 3 })])).toEqual([]);
    keepEarlier([box("a")]);
    expect(keepEarlier([box("again", { version: 8 })])).toHaveLength(1);
    expect(keepEarlier([box("a", { x: 1 })])).toHaveLength(2);
  });

  it("limits the list", () => {
    for (let i = 0; i < MAX_EARLIER + 3; i += 1) keepEarlier([box("a", { x: i })], [], i);
    expect(readEarlier()).toHaveLength(MAX_EARLIER);
    expect(readEarlier()[0].savedAt).toBe(MAX_EARLIER + 2);
  });

  it("drops the oldest entries when storage is full, and never the canvas at hand", () => {
    for (let i = 0; i < 4; i += 1) keepEarlier([box("a", { x: i })], [], i);
    const original = Storage.prototype.setItem;
    const quota = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      if ((JSON.parse(value) as unknown[]).length > 2) throw new DOMException("full", "QuotaExceededError");
      original.call(this, key, value);
    });
    expect(keepEarlier([box("a", { x: 50 })], [], 50).map((entry) => entry.savedAt)).toEqual([50, 3]);
    quota.mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    expect(keepEarlier([box("a", { x: 60 })], [], 60)[0].savedAt).toBe(60);
  });
});

describe("saving the canvas", () => {
  /** Lets the two keys together hold `limit` elements. */
  const limitStorage = (limit: number) => {
    const original = Storage.prototype.setItem;
    const size = (raw: string | null) => (raw?.match(/"type"/g) ?? []).length;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      const other = key === STORAGE_KEYS.elements ? STORAGE_KEYS.earlier : STORAGE_KEYS.elements;
      if (size(value) + size(localStorage.getItem(other)) > limit) throw new DOMException("full", "QuotaExceededError");
      original.call(this, key, value);
    });
  };

  it("drops only as many of the oldest earlier canvases as it needs", () => {
    for (let i = 0; i < 4; i += 1) keepEarlier([box("a", { x: i })], [], i);
    const oldest = readEarlier().slice(2).map((entry) => entry.id);
    limitStorage(5);
    expect(saveCanvas([box("a"), box("b"), box("c")])).toEqual({ saved: true, dropped: oldest });
    expect(readElements()).toHaveLength(3);
    expect(readEarlier().map((entry) => entry.savedAt)).toEqual([3, 2]);
  });

  it("keeps every earlier canvas when the canvas would not fit anyway", () => {
    for (let i = 0; i < 2; i += 1) keepEarlier([box("a", { x: i })], [], i);
    limitStorage(2);
    expect(saveCanvas([box("a"), box("b"), box("c")])).toEqual({ saved: false, dropped: [] });
    expect(readEarlier()).toHaveLength(2);
  });
});

describe("naming", () => {
  it("uses the largest text, then the topmost, and only its first line", () => {
    expect(sceneTitle([label("small", 16), label("Low", 28, 50), label("Top\nmore", 28, 10)])).toBe("Top");
    expect(sceneTitle([{ ...label("My long\ntitle"), originalText: "My long title" }])).toBe("My long title");
    expect(sceneTitle([box("a")])).toBe(UNTITLED);
  });

  it("makes safe file names in any script", () => {
    expect(exportFileName([label("My flow: v2/../x")], "png")).toBe("my-flow-v2-x.png");
    expect(exportFileName([label("결제 흐름")], "excalidraw")).toBe("결제-흐름.excalidraw");
    expect(exportFileName([label("???")], "svg")).toBe("diagram.svg");
  });
});

describe("clipboardScene", () => {
  it("holds live elements and only the files they use, in Excalidraw's own format", () => {
    const image = { id: "i", type: "image", fileId: "f1" };
    const copied = JSON.parse(clipboardScene([box("a"), box("b", { isDeleted: true }), image], { f1: 1, f2: 2 }));
    expect(copied).toMatchObject({ type: "excalidraw/clipboard", files: { f1: 1 } });
    expect(copied.elements.map((el: SceneElement) => el.id)).toEqual(["a", "i"]);
    expect(copied.files).not.toHaveProperty("f2");
  });
});
