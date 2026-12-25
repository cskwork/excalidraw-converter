import { expect, test, type Page } from "@playwright/test";

/** What people met on the live site: lost edits, a picture instead of shapes, unread words, English only. */

async function open(page: Page) {
  await page.goto("/");
  await page.waitForSelector(".excalidraw", { state: "attached", timeout: 15_000 });
  await page.getByText("This device", { exact: true }).click();
}

async function draw(page: Page, text: string) {
  await page.locator("textarea").fill(text);
  await page.getByRole("button", { name: "Convert to Diagram" }).click();
}

const detail = (page: Page) => page.getByTestId("status-detail");
const tray = (page: Page) => page.getByRole("region", { name: "Output" });

interface Saved { id: string; type: string; y: number; originalText?: string; containerId?: string; groupIds: string[] }
const saved = (page: Page): Promise<Saved[]> => page.evaluate(() => JSON.parse(localStorage.getItem("excalidraw-converter:elements") ?? "[]"));

test("a saved drawing is not called unfinished, and a replaced one comes back in one press", async ({ page }) => {
  await open(page);
  await draw(page, "A -> B");
  await expect(detail(page)).toContainText("Drew 2 shapes");
  await page.reload();
  await expect(detail(page)).toContainText("Your drawing is saved");
  await draw(page, "A -> B -> C");
  await expect(detail(page)).toContainText("Drew 3 shapes");
  await tray(page).getByRole("button", { name: "Previous drawing" }).click();
  await expect(tray(page).getByRole("status")).toHaveText("Brought back: A");
  await expect.poll(async () => (await saved(page)).filter((el) => el.type === "rectangle").length).toBe(2);
  await expect(tray(page).getByRole("button", { name: "Previous drawing" })).toHaveCount(0);
});

test("copies shapes that Excalidraw can edit", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page);
  await draw(page, "A -> B");
  await expect(detail(page)).toContainText("Drew 2 shapes");
  await tray(page).getByRole("button", { name: "Copy for Excalidraw" }).click();
  await expect(tray(page).getByRole("status")).toContainText("Paste it into Excalidraw");
  const copied = JSON.parse(await page.evaluate(() => navigator.clipboard.readText())) as { type: string; elements: Saved[] };
  expect(copied.type).toBe("excalidraw/clipboard");
  expect(copied.elements.filter((el) => el.type === "rectangle")).toHaveLength(2);
});

test("asks for the words of a traced picture and writes them in the right shapes", async ({ page }) => {
  await open(page);
  // Tall, so the order from top to bottom is the reading order.
  await draw(page, "Red -> Green -> Blue");
  await expect(detail(page)).toContainText("3 shapes and 2 connections");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PNG" }).click();
  const chunks: Buffer[] = [];
  for await (const chunk of await (await downloading).createReadStream()) chunks.push(Buffer.from(chunk));

  await page.getByRole("tab", { name: "Image" }).click();
  await page.locator("aside input[type=file]").setInputFiles({ name: "d.png", mimeType: "image/png", buffer: Buffer.concat(chunks) });
  await page.getByRole("button", { name: "Convert to Diagram" }).click();
  const name = page.getByRole("textbox", { name: "What does this one say?" });
  for (const word of ["First", "Second", "Third"]) {
    await name.fill(word);
    await name.press("Enter");
  }
  await expect(name).toHaveCount(0);
  await expect
    .poll(async () => {
      const all = await saved(page);
      return all
        .filter((el) => el.containerId)
        .sort((a, b) => a.y - b.y)
        .map((el) => el.originalText);
    })
    .toEqual(["First", "Second", "Third"]);
});

test("a hand-drawn box with open corners is kept, and words beside an arrow are reported", async ({ page }) => {
  await open(page);
  const picture = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 600, height: 800 });
    const pen = canvas.getContext("2d") as CanvasRenderingContext2D;
    pen.fillStyle = "#ece8dc";
    pen.fillRect(0, 0, 600, 800);
    pen.lineWidth = 4;
    pen.font = "28px sans-serif";
    const line = (...at: number[]) => {
      pen.beginPath();
      pen.moveTo(at[0], at[1]);
      for (let i = 2; i < at.length; i += 2) pen.lineTo(at[i], at[i + 1]);
      pen.stroke();
    };
    pen.fillStyle = "#222";
    for (const y of [60, 340, 620]) {
      line(200, y, 392, y);
      line(400, y, 400, y + 92);
      line(400, y + 100, 208, y + 100);
      line(200, y + 100, 200, y + 8);
      pen.fillText("Step", 270, y + 60);
    }
    for (const y of [168, 448]) line(300, y, 300, y + 164, 284, y + 140, 300, y + 164, 316, y + 140);
    pen.fillText("yes", 340, 260);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.getByRole("tab", { name: "Image" }).click();
  await page.locator("aside input[type=file]").setInputFiles({ name: "note.png", mimeType: "image/png", buffer: Buffer.from(picture, "base64") });
  await page.getByRole("button", { name: "Convert to Diagram" }).click();
  await expect(detail(page)).toContainText("Drew 3 shapes and 2 connections");
  await expect(detail(page)).toContainText("1 line or word in the picture could not be copied");
  // The warning outlives the strip that asks for the words.
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(detail(page)).toContainText("1 line or word in the picture could not be copied");
});

test("a database is a cylinder, and a Mermaid area does not hold its shapes together", async ({ page }) => {
  await open(page);
  await draw(page, "flowchart LR\n  subgraph back [Backend]\n    api[API] --> db[(Orders)]\n  end");
  await expect(detail(page)).toHaveText("Drew 3 shapes and 1 connection from Mermaid.");
  await expect.poll(async () => (await saved(page)).some((el) => el.type === "line")).toBe(true);
  const all = await saved(page);
  const groups = (label: string) => all.find((el) => el.originalText === label)?.groupIds;
  expect(groups("API")).toEqual([]);
  expect(groups("Backend")).toEqual([]);
  expect(groups("Orders")).toEqual(["database_db"]);
});

test.describe("in a Korean browser", () => {
  test.use({ locale: "ko-KR" });

  test("speaks Korean from the first paint, and English when asked", async ({ page }) => {
    const response = await page.goto("/");
    expect(await response?.text()).toContain('lang="ko"');
    await expect(page.getByRole("button", { name: "도표로 변환" })).toBeVisible();
    await page.getByText("이 기기", { exact: true }).click();
    await page.locator("textarea").fill("메일을 보낸다. 인증이 되면 가입이 끝난다. 실패하면 다시 보낸다.");
    await page.getByRole("button", { name: "도표로 변환" }).click();
    await expect(detail(page)).toContainText("갈림길로 그렸습니다");
    await page.getByRole("button", { name: "View in English" }).click();
    await expect(page.getByRole("button", { name: "Convert to Diagram" })).toBeVisible();
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });
});
