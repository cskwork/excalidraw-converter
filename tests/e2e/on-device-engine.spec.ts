import { expect, test, type Page } from "@playwright/test";

/** The engine that runs without a server: input to canvas, exports, and earlier canvases. */

const detail = (page: Page) => page.getByTestId("status-detail");

async function open(page: Page) {
  await page.goto("/");
  await page.waitForSelector(".excalidraw", { timeout: 15_000 });
  await page.getByText("This device", { exact: true }).click();
}

async function draw(page: Page, text: string) {
  await page.locator("textarea").fill(text);
  await page.getByRole("button", { name: "Convert to Diagram" }).click();
}

test("draws arrow notation without calling the server", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/convert", (route) => {
    calls += 1;
    return route.abort();
  });
  await open(page);
  await draw(page, "Cart -> Paid?\nPaid? -> Receipt: yes");
  await expect(detail(page)).toHaveText("Drew 3 shapes and 2 connections from arrow notation.");
  expect(calls).toBe(0);
});

test("draws a Mermaid flowchart and explains a broken one", async ({ page }) => {
  await open(page);
  await draw(page, "flowchart LR\n  A[One] --> B{Two}\n  B --> C[Three]");
  await expect(detail(page)).toHaveText("Drew 3 shapes and 2 connections from Mermaid.");
  await draw(page, "graph\n  A[One] --> B{Two}");
  await expect(detail(page)).toHaveText("Drew 2 shapes and 1 connection from Mermaid.");
  await draw(page, "graph;\n  A-->B;");
  await expect(detail(page)).toHaveText("Drew 2 shapes and 1 connection from Mermaid.");
  await draw(page, "flowchart LR\n  A[One --> B");
  await expect(page.getByRole("alert").filter({ hasText: "Mermaid couldn't read this diagram" })).toContainText("Check that line and try again.");
});

test("explains broken JSON and leaves the canvas alone", async ({ page }) => {
  await open(page);
  await draw(page, "# Kept\nA -> B");
  await expect(detail(page)).toContainText("Drew 2 shapes");
  await draw(page, '{\n  "name": "Shop",\n  "items": 3,\n}');
  await expect(page.getByRole("alert").filter({ hasText: "This isn't valid JSON" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Output" }).getByRole("status")).toContainText("2 shapes, 1 connection");
  await expect(page.getByRole("button", { name: "Earlier canvases, 0" })).toBeDisabled();
});

test("draws a CSV file as a table", async ({ page }) => {
  await open(page);
  await page.getByRole("tab", { name: "File" }).click();
  await page.locator("aside input[type=file]").setInputFiles({ name: "q.csv", mimeType: "text/csv", buffer: Buffer.from("Region,Q1\nNorth,12") });
  await page.getByRole("button", { name: "Convert to Diagram" }).click();
  await expect(detail(page)).toHaveText("Drew a table of 1 row and 2 columns.");
});

test("traces its own exported picture back into shapes and arrows", async ({ page }) => {
  await open(page);
  await draw(page, "Red -> Green -> Blue");
  await expect(detail(page)).toContainText("3 shapes and 2 connections");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PNG" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/\.png$/);
  const tray = page.getByRole("region", { name: "Output" }).getByRole("status");
  await expect(tray).toContainText("Downloaded");

  await page.getByRole("tab", { name: "Image" }).click();
  await page.locator("aside input[type=file]").setInputFiles({ name: "d.png", mimeType: "image/png", buffer: await readAll(download) });
  await page.getByRole("button", { name: "Convert to Diagram" }).click();
  await expect(detail(page)).toContainText("Drew 3 shapes and 2 connections from the image.");
  // The download belonged to the canvas that was just replaced.
  await expect(tray).toHaveText("3 shapes, 2 connections. Saved in this browser.", { timeout: 2_000 });
});

/** Every connection on the saved canvas as a pair of places, each named after the nearest reference point. */
async function connections(page: Page, reference?: Record<string, readonly [number, number]>) {
  return page.evaluate((known) => {
    interface Saved { id: string; type: string; x: number; y: number; width: number; height: number; containerId?: string; originalText?: string; startBinding?: { elementId: string }; endBinding?: { elementId: string } }
    const all: Saved[] = JSON.parse(localStorage.getItem("excalidraw-converter:elements") ?? "[]");
    const shapes = all.filter((e) => ["rectangle", "ellipse", "diamond"].includes(e.type));
    const [left, top] = [Math.min(...shapes.map((s) => s.x)), Math.min(...shapes.map((s) => s.y))];
    const wide = Math.max(...shapes.map((s) => s.x + s.width)) - left;
    const high = Math.max(...shapes.map((s) => s.y + s.height)) - top;
    const middle = (s: Saved) => [(s.x + s.width / 2 - left) / wide, (s.y + s.height / 2 - top) / high] as const;
    const places = known ?? Object.fromEntries(shapes.map((s) => [all.find((t) => t.containerId === s.id)?.originalText ?? s.id, middle(s)]));
    const name = (id?: string) => {
      const shape = shapes.find((s) => s.id === id);
      if (!shape) return "nothing";
      const [x, y] = middle(shape);
      const away = ([px, py]: readonly [number, number]) => Math.hypot(px - x, py - y);
      return Object.entries(places).sort((a, b) => away(a[1]) - away(b[1]))[0][0];
    };
    const pairs = all.filter((e) => e.type === "arrow" || e.type === "line").map((e) => [name(e.startBinding?.elementId), name(e.endBinding?.elementId)].sort().join(" - "));
    return { places, pairs: pairs.sort() };
  }, reference);
}

test("follows each line through a crossing when it traces the first example", async ({ page }) => {
  await open(page);
  await draw(page, "Web app, Mobile app -> API gateway\nAPI gateway -> Orders, Payments, Catalog\nOrders, Payments, Catalog -> Shared database\nPayments -> Card provider: charge");
  const tray = page.getByRole("region", { name: "Output" }).getByRole("status");
  await expect(tray).toHaveText("8 shapes, 9 connections. Saved in this browser.");
  const drawn = await connections(page);
  expect(drawn.pairs).toContain("Card provider - Payments");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PNG" }).click();
  const picture = await readAll(await downloading);

  await page.getByRole("tab", { name: "Image" }).click();
  await page.locator("aside input[type=file]").setInputFiles({ name: "d.png", mimeType: "image/png", buffer: picture });
  await page.getByRole("button", { name: "Convert to Diagram" }).click();
  await expect(detail(page)).toContainText("Drew 8 shapes and 9 connections from the image.");
  await expect.poll(async () => (await connections(page, drawn.places)).pairs, { timeout: 5_000 }).toEqual(drawn.pairs);
});

async function readAll(download: { createReadStream(): Promise<NodeJS.ReadableStream> }): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

test("a replaced canvas can be brought back, also after a reload", async ({ page }) => {
  await open(page);
  await draw(page, "# First\nA -> B");
  await expect(detail(page)).toContainText("Drew 2 shapes");
  await draw(page, "# Second\nA -> B -> C");
  await expect(detail(page)).toContainText("Drew 3 shapes");
  await page.reload();
  await page.waitForSelector(".excalidraw", { timeout: 15_000 });
  await page.getByRole("button", { name: "Earlier canvases, 1" }).click();
  await page.getByRole("button", { name: /^First/ }).click();
  const tray = page.getByRole("region", { name: "Output" });
  await expect(tray.getByRole("status")).toHaveText("Brought back: First");
  await expect(tray.getByRole("status")).toHaveText("2 shapes, 1 connection. Saved in this browser.", { timeout: 10_000 });
  await page.getByRole("button", { name: "Earlier canvases, 1" }).click();
  await page.getByRole("button", { name: /^Second/ }).click();
  await expect(detail(page)).not.toContainText("Drew");

  // Right after a conversion the message must appear as well.
  await draw(page, "# Third\nA -> B");
  await expect(detail(page)).toContainText("Drew 2 shapes");
  await page.getByRole("button", { name: "Earlier canvases, 2" }).click();
  await page.getByRole("button", { name: /^Second/ }).click();
  await expect(tray.getByRole("status")).toHaveText("Brought back: Second");
});

test("an unreachable Claude engine offers to draw the same input on the device", async ({ page }) => {
  await page.route("**/api/convert", (route) =>
    route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Internal server error" }) }),
  );
  await page.goto("/");
  await page.waitForSelector(".excalidraw", { timeout: 15_000 });
  await draw(page, "A -> B");
  await page.getByRole("button", { name: "Draw it on this device" }).click();
  await expect(detail(page)).toContainText("Drew 2 shapes and 1 connection");
});
