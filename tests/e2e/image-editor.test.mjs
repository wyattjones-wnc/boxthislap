import { expect, test } from "@playwright/test";
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({
        isAdmin: true,
        manager: { id: "6", displayName: "Wyatt", isAdmin: true },
        managerId: "6",
        rankingAuth: {
          accessExpiresAt: "2099-01-01T00:00:00.000Z",
          accessToken: "test-access-token",
        },
      }),
    );
  });
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === "http://127.0.0.1:4173") return route.continue();
    if (url.hostname.includes("workers.dev")) {
      const value = url.pathname.endsWith("/presets")
        ? { presets: [] }
        : url.pathname.endsWith("/catalog")
          ? { content: [], files: [] }
          : {
              ok: true,
              items: [],
              managers: [{ id: "6", isAdmin: true, name: "Wyatt" }],
              sessions: [],
              rosters: [],
              notes: [],
              sets: [],
              config: {
                enabled: false,
                initialized: false,
                billingDay: 1,
                storageLimit: 512000000,
                readLimit: 100000,
                writeLimit: 2500,
                dailyLimit: 2000,
              },
              storage: 0,
              reads: 0,
              writes: 0,
              daily: 0,
            };
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(value),
      });
    }
    return route.fulfill({ status: 200, contentType: "text/plain", body: "" });
  });
});
test("layered editor exports exact cropped pixels and reopens local project transforms", async ({
  page,
}) => {
  await page.goto("/#image-editor");
  await expect(
    page.getByRole("heading", { name: "Image Studio", exact: true }),
  ).toBeVisible();
  const editor = page.locator("[data-image-editor]");
  await editor.getByText("Canvas size & background", { exact: true }).click();
  await editor.getByLabel("Canvas width", { exact: true }).fill("80");
  await editor.getByLabel("Canvas height", { exact: true }).fill("60");
  await editor
    .getByRole("button", { name: "Resize canvas", exact: true })
    .click();
  const image = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 20;
    c.height = 20;
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.fillStyle = "#ff0000";
    ctx.fillRect(0, 0, 20, 20);
    return c.toDataURL().split(",")[1];
  });
  await editor
    .locator("input[type=file]")
    .first()
    .setInputFiles({
      name: "red.png",
      mimeType: "image/png",
      buffer: Buffer.from(image, "base64"),
    });
  await expect(editor.getByLabel("Layer name", { exact: true })).toHaveValue(
    "red.png",
  );
  await editor.getByText("Scale percentages", { exact: true }).click();
  await editor.getByLabel("Scale (%)", { exact: true }).fill("100");
  await editor.getByLabel("X", { exact: true }).fill("-10");
  await editor.getByLabel("Y", { exact: true }).fill("0");
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const c = document.querySelector("[data-image-editor] canvas"),
          ctx = c instanceof HTMLCanvasElement ? c.getContext("2d") : null;
        if (!ctx) throw new Error("Canvas unavailable");
        return [...ctx.getImageData(5, 5, 1, 1).data];
      }),
    )
    .toEqual([255, 0, 0, 255]);
  expect(
    await page.evaluate(() => {
      const c = document.querySelector("[data-image-editor] canvas");
      if (!(c instanceof HTMLCanvasElement))
        throw new Error("Canvas unavailable");
      const ctx = c.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable");
      return [c.width, c.height, [...ctx.getImageData(15, 5, 1, 1).data]];
    }),
  ).toEqual([80, 60, [0, 0, 0, 0]]);
  const projectDownload = page.waitForEvent("download");
  await editor
    .getByRole("button", { name: "Save project", exact: true })
    .click();
  const downloaded = await projectDownload;
  const path = await downloaded.path();
  await editor.getByLabel("X", { exact: true }).fill("10");
  await editor.locator("input[type=file]").nth(1).setInputFiles(path);
  await expect(editor.getByLabel("X", { exact: true })).toHaveValue("-10");
  const exportDownload = page.waitForEvent("download");
  await editor
    .getByRole("button", { name: "Export image", exact: true })
    .click();
  expect((await exportDownload).suggestedFilename()).toBe("image.png");
});
/** @param {import('@playwright/test').Page} page */
async function pixel(page) {
  return page.evaluate(() => {
    const c = document.querySelector("[data-image-editor] canvas");
    if (!(c instanceof HTMLCanvasElement))
      throw new Error("Canvas unavailable");
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    return [...ctx.getImageData(20, 20, 1, 1).data];
  });
}
test("paint tools, selections, text, and history work on a real canvas", async ({
  page,
}) => {
  await page.goto("/#image-editor");
  const editor = page.locator("[data-image-editor]");
  await expect(editor).toBeVisible();
  await editor.getByText("Canvas size & background", { exact: true }).click();
  await editor.getByLabel("Canvas width", { exact: true }).fill("80");
  await editor.getByLabel("Canvas height", { exact: true }).fill("60");
  await editor
    .getByRole("button", { name: "Resize canvas", exact: true })
    .click();
  await editor
    .getByRole("button", { name: "Paint layer", exact: true })
    .click();
  await editor.getByRole("button", { name: "Fill", exact: true }).click();
  await editor.locator("canvas").click({ position: { x: 10, y: 10 } });
  await expect.poll(() => pixel(page)).toEqual([255, 255, 255, 255]);
  await editor.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(async () => (await pixel(page))[3]).toBe(0);
  await editor.getByRole("button", { name: "Redo", exact: true }).click();
  await editor.getByRole("button", { name: "Eraser", exact: true }).click();
  await editor.locator("canvas").click({ position: { x: 10, y: 10 } });
  await expect.poll(async () => (await pixel(page))[3]).toBe(0);
  await editor.getByRole("button", { name: "Brush", exact: true }).click();
  await editor.locator("canvas").click({ position: { x: 10, y: 10 } });
  await expect.poll(() => pixel(page)).toEqual([255, 255, 255, 255]);
  await editor
    .getByRole("button", { name: "Rectangle selection", exact: true })
    .click();
  await editor.locator("canvas").scrollIntoViewIfNeeded();
  const box = await editor.locator("canvas").boundingBox();
  if (!box) throw new Error("Canvas unavailable");
  await page.mouse.move(box.x + 2, box.y + 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 15, box.y + 15);
  await page.mouse.up();
  await expect(
    editor.getByRole("button", {
      name: "Move selection to layer",
      exact: true,
    }),
  ).toBeVisible();
  await editor
    .getByRole("button", { name: "Move selection to layer", exact: true })
    .click();
  await expect(editor.getByLabel("Layer name", { exact: true })).toHaveValue(
    "Paint layer selection",
  );
  await editor.getByRole("button", { name: "Text layer", exact: true }).click();
  await editor
    .getByRole("textbox", { name: "Text", exact: true })
    .fill("Hello");
  await editor.getByText("Adjustments & raster tools", { exact: true }).click();
  await editor
    .getByRole("button", { name: "Rasterize layer", exact: true })
    .click();
  await expect(
    editor.getByRole("textbox", { name: "Text", exact: true }),
  ).toHaveCount(0);
});
test("embedded crop remains available when cloud settings fail", async ({
  page,
}) => {
  await page.goto("/#image-editor");
  await expect(
    page.getByRole("heading", { name: "Image Studio", exact: true }),
  ).toBeVisible();
  await page.route("**/api/images/presets", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "Cloud unavailable" }),
    }),
  );
  await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 20;
    c.height = 20;
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.fillStyle = "#ff0000";
    ctx.fillRect(0, 0, 20, 20);
    const bytes = Uint8Array.from(atob(c.toDataURL().split(",")[1]), (char) =>
      char.charCodeAt(0),
    );
    const open = /** @type {unknown} */ (window);
    const tools =
      /** @type {{ boxThisLapOpenImageEditor: (request: object) => Promise<{width:number,height:number} | null>; croppedResult?: object | null }} */ (
        open
      );
    void tools
      .boxThisLapOpenImageEditor({
        file: new File([bytes], "red.png", { type: "image/png" }),
        limited: true,
        width: 80,
        height: 60,
        context: "footy-card",
      })
      .then((result) => {
        tools.croppedResult = result
          ? { width: result.width, height: result.height }
          : null;
      });
  });
  const dialog = page.getByRole("dialog", {
    name: "Position image",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Layer name", { exact: true })).toHaveValue(
    "red.png",
  );
  await expect(dialog.getByText(/You can still edit locally/)).toBeVisible();
  await dialog
    .getByRole("button", { name: "Use cropped image", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  expect(
    await page.evaluate(
      () =>
        /** @type {{croppedResult?: object | null}} */ (
          /** @type {unknown} */ (window)
        ).croppedResult,
    ),
  ).toEqual({ width: 80, height: 60 });
});

test("brush and eraser hardness produces feathered edges", async ({ page }) => {
  await page.goto("/#image-editor");
  const editor = page.locator("[data-image-editor]");
  await expect(editor).toBeVisible();
  await editor.getByText("Canvas size & background", { exact: true }).click();
  await editor.getByLabel("Canvas width", { exact: true }).fill("80");
  await editor.getByLabel("Canvas height", { exact: true }).fill("60");
  await editor
    .getByRole("button", { name: "Resize canvas", exact: true })
    .click();
  await editor
    .getByRole("button", { name: "Paint layer", exact: true })
    .click();
  await editor.getByRole("button", { name: "Brush", exact: true }).click();
  await editor.getByLabel("Tool hardness", { exact: true }).fill("0");
  await editor.locator("canvas").click({ position: { x: 10, y: 10 } });
  await expect.poll(async () => (await pixel(page))[3]).toBeGreaterThan(0);
  expect((await pixel(page))[3]).toBeLessThan(255);
  await editor.getByRole("button", { name: "Undo", exact: true }).click();
  await editor.getByLabel("Tool hardness", { exact: true }).fill("100");
  await editor.locator("canvas").click({ position: { x: 10, y: 10 } });
  await expect.poll(async () => (await pixel(page))[3]).toBe(255);
  await editor.getByRole("button", { name: "Eraser", exact: true }).click();
  await editor.getByLabel("Tool hardness", { exact: true }).fill("0");
  await editor.locator("canvas").click({ position: { x: 10, y: 10 } });
  await expect.poll(async () => (await pixel(page))[3]).toBeLessThan(255);
  expect((await pixel(page))[3]).toBeGreaterThan(0);
});

test("resize mode scales the selected image with handles and exact dimensions", async ({
  page,
}) => {
  await page.goto("/#image-editor");
  const editor = page.locator("[data-image-editor]");
  await expect(editor).toBeVisible();
  await editor.getByText("Canvas size & background", { exact: true }).click();
  await editor.getByLabel("Canvas width", { exact: true }).fill("80");
  await editor.getByLabel("Canvas height", { exact: true }).fill("60");
  await editor
    .getByRole("button", { name: "Resize canvas", exact: true })
    .click();
  await editor
    .getByRole("button", { name: "Paint layer", exact: true })
    .click();
  await editor
    .getByRole("button", { name: "Resize layer", exact: true })
    .click();
  const handle = editor.locator('[aria-label="Resize layer corner 3"]');
  await handle.scrollIntoViewIfNeeded();
  const box = await handle.boundingBox();
  if (!box) throw new Error("Resize handle unavailable");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    box.x + box.width / 2 + 10,
    box.y + box.height / 2 + 10,
    { steps: 5 },
  );
  await page.mouse.up();
  await expect
    .poll(async () =>
      Number(
        await editor
          .getByLabel("Image width (px)", { exact: true })
          .inputValue(),
      ),
    )
    .toBeGreaterThan(80);
  await editor.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(
    editor.getByLabel("Image width (px)", { exact: true }),
  ).toHaveValue("80");
  await editor.getByLabel("Image width (px)", { exact: true }).fill("40");
  await expect(
    editor.getByLabel("Image height (px)", { exact: true }),
  ).toHaveValue("30");
  await expect(editor.getByLabel("Canvas width", { exact: true })).toHaveValue(
    "80",
  );
  await editor.getByText("Layer properties", { exact: true }).click();
  await editor.getByRole("button", { name: "Move layer", exact: true }).click();
  await editor.locator("canvas").scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -150));
  await editor.locator("canvas").dblclick({ position: { x: 15, y: 10 } });
  await expect(
    editor.getByLabel("Image width (px)", { exact: true }),
  ).toBeVisible();
});

test("cloud cards explain disconnection and presets recover after reconnecting", async ({
  page,
}) => {
  await page.route("**/api/images/**", (route) => route.abort("failed"));
  await page.goto("/#image-editor");
  await expect(page.locator("[data-image-editor]")).toBeVisible();
  for (const name of [
    "Crop presets",
    "Cloud usage and hard stops",
    "Shared image library",
  ]) {
    await page
      .locator("summary")
      .filter({ hasText: new RegExp(`^${name}$`) })
      .click();
  }
  const presets = page
    .getByRole("heading", { name: "Crop presets", exact: true })
    .locator("..");
  await expect(presets.getByRole("status")).toContainText(
    "Cloud image features are not connected",
  );
  await expect(
    presets.getByRole("button", { name: "Add preset", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Retry connection", exact: true }),
  ).toHaveCount(3);
  let saved = false;
  await page.route("**/api/images/presets", async (route) => {
    if (route.request().method() === "PUT") saved = true;
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        presets: saved
          ? [
              {
                id: "preset-one",
                version: 1,
                name: "Landscape",
                context: "movies",
                width: 32,
                height: 24,
                is_default: 0,
              },
            ]
          : [],
      }),
    });
  });
  await presets
    .getByRole("button", { name: "Retry connection", exact: true })
    .click();
  await expect(
    presets.getByRole("button", { name: "Add preset", exact: true }),
  ).toBeEnabled();
  await presets.getByLabel("Preset name", { exact: true }).fill("Landscape");
  await presets.getByLabel("Width (pixels)", { exact: true }).fill("32");
  await presets.getByLabel("Height (pixels)", { exact: true }).fill("24");
  await presets
    .getByRole("button", { name: "Add preset", exact: true })
    .click();
  await expect(presets.getByRole("status")).toHaveText("Preset saved.");
  await expect(presets.getByText("Landscape", { exact: true })).toBeVisible();
});

test("Ranking item shows saved images, reopens them, and confirms a replacement", async ({
  page,
}) => {
  const content = {
    id: "paddington",
    kind: "movies",
    title: "Paddington",
    year: "2014",
  };
  const preset = {
    id: "movie",
    context: "movies",
    label: "Square",
    width: 80,
    height: 80,
    version: 1,
    is_default: true,
  };
  let file = {
    id: "original",
    content_id: content.id,
    path: "/media/library/test.png",
    location: "r2",
    bucket: "library",
    width: 80,
    height: 80,
    byte_size: 100,
    preset_id: preset.id,
  };
  let uploaded = false;
  let imageBase64 = "";
  await page.route("**/api/images/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let value = {};
    if (path.endsWith("/resolve"))
      value = {
        matches: [{ candidates: [content], files: [file], linked: true }],
      };
    else if (path.endsWith("/presets")) value = { presets: [preset] };
    else if (path.endsWith("/catalog"))
      value = { content: [content], files: [file] };
    else if (path.includes("/content/"))
      value = { content, aliases: [], files: [file] };
    else if (path.endsWith("/files") && route.request().method() === "POST") {
      expect(route.request().postDataBuffer()?.toString() || "").toContain(
        'name="replaceFileId"',
      );
      expect(route.request().postDataBuffer()?.toString() || "").toContain(
        "original",
      );
      file = { ...file, id: "edited" };
      uploaded = true;
      value = { file };
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(value),
    });
  });
  await page.route("**/media/library/test.png", (route) =>
    route.fulfill({
      contentType: "image/png",
      body: Buffer.from(imageBase64, "base64"),
    }),
  );
  await page.goto("/#image-editor");
  await expect(page.locator("[data-image-editor]")).toBeVisible();
  imageBase64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 80;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    context.fillStyle = "red";
    context.fillRect(0, 0, 80, 80);
    return canvas.toDataURL().split(",")[1];
  });
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent("boxthislap:ranking-images", {
        detail: { kind: "movies", itemId: "movie-1", title: "Paddington" },
      }),
    ),
  );
  const dialog = page.getByRole("dialog").filter({
    has: page.getByRole("heading", { name: "Images for Paddington" }),
  });
  await expect(
    dialog.getByRole("heading", { name: "Saved images (1)" }),
  ).toBeVisible();
  await dialog
    .getByRole("button", { name: "Edit image 1", exact: true })
    .click();
  await expect(dialog.getByLabel("Layer name", { exact: true })).toHaveValue(
    "saved-image.webp",
  );
  await dialog
    .getByRole("button", { name: "Save image changes", exact: true })
    .click();
  await expect(
    dialog.getByText(
      "Image changes saved for Paddington. It is now available in Compare.",
      { exact: true },
    ),
  ).toBeVisible();
  expect(uploaded).toBe(true);
  await expect(
    dialog.getByRole("heading", { name: "Saved images (1)" }),
  ).toBeVisible();
});

test("Ranking bundled images stay visible without a shared title and unrelated library previews stay out of the item gallery", async ({
  page,
}) => {
  await page.route("**/api/images/resolve", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        matches: [{ id: "other", candidates: [], files: [], linked: false }],
      }),
    }),
  );
  await page.route("**/api/images/catalog**", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        content: [{ id: "keeper", kind: "games", title: "Keeper", year: "" }],
        files: [
          {
            id: "saved",
            content_id: "keeper",
            path: "/media/library/keeper.webp",
            location: "r2",
            width: 400,
            height: 268,
            byte_size: 100,
          },
        ],
      }),
    }),
  );
  await page.goto("/#image-editor");
  await expect(page.locator("[data-image-editor]")).toBeVisible();
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent("boxthislap:ranking-images", {
        detail: {
          kind: "games",
          itemId: "other",
          title: "Another game",
          bundledPaths: [
            "assets/ranking/games/other/example.webp",
            "assets/ranking/games/other/example.webp",
          ],
        },
      }),
    ),
  );
  const dialog = page.getByRole("dialog").filter({
    has: page.getByRole("heading", { name: "Images for Another game" }),
  });
  await expect(
    dialog.getByRole("heading", { name: "Bundled images (1)" }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("img", {
      name: "Another game, bundled image 1",
      exact: true,
    }),
  ).toHaveAttribute("src", "assets/ranking/games/other/example.webp");
  await expect(dialog.getByRole("img", { name: /Keeper/ })).toHaveCount(0);
  await dialog
    .getByText("Choose or correct shared content", { exact: true })
    .click();
  await expect(
    dialog.getByRole("button", { name: "Keeper · games", exact: true }),
  ).toBeVisible();
  await expect(dialog.getByRole("img", { name: /Keeper/ })).toHaveCount(0);
});

test("R2 limits expose independent ceilings without a combined daily control", async ({
  page,
}, testInfo) => {
  await page.goto("/#image-editor");
  await page.getByText("Cloud usage and hard stops", { exact: true }).click();
  const section = page
    .getByRole("heading", { name: "R2 image limits", exact: true })
    .locator("..");
  await expect(
    section.getByLabel("Class B reads / period", { exact: true }),
  ).toHaveAttribute("max", "9000000");
  await expect(
    section.getByLabel("Class A writes/lists / period", {
      exact: true,
    }),
  ).toHaveAttribute("max", "900000");
  await expect(
    section.getByLabel("Storage cap (bytes)", { exact: true }),
  ).toHaveAttribute("max", "9000000000");
  await expect(
    section.getByLabel("Operations per day", { exact: true }),
  ).toHaveCount(0);
  for (const width of [320, 375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await section.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: testInfo.outputPath(`r2-limits-${width}.png`),
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});
