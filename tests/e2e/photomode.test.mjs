import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
/** @param {number} i */
const makePhoto = (i) => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  gameId: "game",
  game: "A game with a long collection name",
  title: `Capture ${i}`,
  alt: `Test landscape ${i}`,
  platform: "PS5",
  captured: "2026-01-01",
  originalUrl: i % 2 === 0 ? "" : "https://www.icloud.com/iclouddrive/example",
  tags: ["landscape"],
  spoiler: i === 3,
  featured: true,
  state: "published",
  width: i === 2 ? 900 : 1600,
  height: i === 2 ? 1600 : 900,
  bytes: 1000,
});
const fixture = Array.from({ length: 80 }, (_, i) => makePhoto(i + 1));
/** @param {import("@playwright/test").Page} page */
async function setup(page, { owner = false, empty = false } = {}) {
  if (owner)
    await page.addInitScript(() =>
      localStorage.setItem(
        "boxThisLapManagerSession",
        JSON.stringify({
          isAdmin: true,
          manager: { id: "6", displayName: "Wyatt", isAdmin: true },
          managerId: "6",
          rankingAuth: {
            accessExpiresAt: "2099-01-01T00:00:00.000Z",
            accessToken: "test",
          },
        }),
      ),
    );
  /** @type {string[]} */
  const calls = [];
  const edited = new Map();
  await page.route("**/*", async (route) => {
    const u = new URL(route.request().url());
    if (u.origin === "http://127.0.0.1:4173") return route.continue();
    calls.push(u.pathname);
    if (u.pathname.startsWith("/media/photomode/"))
      return route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><defs><linearGradient id="a" x2="1" y2="1"><stop stop-color="#1c3645"/><stop offset="1" stop-color="#c58363"/></linearGradient></defs><path fill="url(#a)" d="M0 0h1600v900H0z"/><path fill="#203036" d="M0 900V650l400-300 300 230 500-400 400 400v320"/></svg>',
      });
    if (u.pathname === "/api/photomode/status")
      return route.fulfill({
        json: {
          uploadsEnabled: true,
          originalLinksEnabled: true,
          publicEnabled: true,
          budget: {
            storage: 1000,
            config: { enabled: true, initialized: true, storageLimit: 5000000 },
          },
        },
      });
    if (/\/api\/managers\/6\/rankings\/games$/.test(u.pathname))
      return route.fulfill({
        json: {
          ok: true,
          managerId: "6",
          rankingType: "games",
          revision: 1,
          items: [{ id: "linked-game", name: fixture[0].game, manualRank: 1 }],
          elo: [],
          exclusions: [],
          seeds: [],
          pairCounts: [],
          snapshots: [],
          snapshotItems: [],
        },
      });
    if (u.pathname === "/api/photomode/game-options")
      return route.fulfill({
        json: {
          games: [
            { id: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", name: "Game" },
            { id: "ranking:6:rdr2", name: "Red Dead Redemption II" },
            { id: "ranking:6:remake", name: "Red Dead Redemption" },
          ],
          rankingsAvailable: true,
        },
      });
    if (u.pathname === "/api/photomode/collections")
      return route.fulfill({
        json: {
          games: empty
            ? []
            : [
                { id: "game", name: fixture[0].game, cover: fixture[0] },
                {
                  id: "second",
                  name: "Red Dead Redemption II",
                  cover: fixture[1],
                },
                { id: "spoiler", name: "Spoiler game", cover: null },
              ],
        },
      });
    if (u.pathname === "/api/photomode/favorites")
      return route.fulfill({
        json: { photos: empty ? [] : [fixture[0], fixture[1]] },
      });
    if (u.pathname === "/api/photomode/games")
      return route.fulfill({
        json: { games: [{ id: "game", name: fixture[0].game }] },
      });
    if (u.pathname === "/api/photomode/pending")
      return route.fulfill({ json: { photos: [] } });
    if (u.pathname === "/api/photomode/photos") {
      if (route.request().method() === "POST")
        return route.fulfill({
          status: 201,
          json: { id: makePhoto(100).id, state: "preparing", duplicate: false },
        });
      const start = Number(u.searchParams.get("cursor") || 0),
        limit = Number(u.searchParams.get("limit") || 36);
      return route.fulfill({
        json: {
          photos:
            empty || u.searchParams.get("tag") === "absent"
              ? []
              : fixture
                  .slice(start, start + limit)
                  .map((p) => ({
                    ...p,
                    ...edited.get(p.id),
                    state:
                      u.searchParams.get("owner") === "1" &&
                      p.id === makePhoto(2).id
                        ? "private"
                        : p.state,
                  }))
                  .filter(
                    (p) =>
                      u.searchParams.get("owner") !== "1" ||
                      u.searchParams.get("original") !== "missing" ||
                      !p.originalUrl,
                  )
                  .filter(
                    (p) =>
                      u.searchParams.get("owner") !== "1" ||
                      !u.searchParams.has("visibility") ||
                      u.searchParams.get("visibility") === "all" ||
                      p.state === u.searchParams.get("visibility"),
                  ),
          next:
            !empty && start + limit < fixture.length
              ? String(start + limit)
              : null,
        },
      });
    }
    if (u.pathname.match(/\/api\/photomode\/photos\//)) {
      if (
        route.request().method() === "PUT" &&
        /\/photos\/[a-f0-9-]+$/.test(u.pathname)
      ) {
        const id = u.pathname.split("/").pop();
        const original = fixture.find((p) => p.id === id);
        const photo = {
          ...original,
          state: original?.id === fixture[1].id ? "private" : original?.state,
          ...edited.get(id),
          ...route.request().postDataJSON(),
        };
        edited.set(id, photo);
        return route.fulfill({ json: { ok: true, photo } });
      }
      if (route.request().method() !== "GET")
        return route.fulfill({ json: { ok: true } });
      const id = u.pathname.split("/").pop(),
        index = fixture.findIndex((p) => p.id === id);
      if (index < 0)
        return route.fulfill({
          status: 404,
          json: { error: "Photo unavailable" },
        });
      return route.fulfill({
        json: {
          photo: edited.get(id) || fixture[index],
          previous: fixture[index - 1],
          next: fixture[index + 1],
        },
      });
    }
    return route.fulfill({
      json: {
        ok: true,
        items: [],
        managers: [],
        notes: [],
        rosters: [],
        sets: [],
      },
    });
  });
  return calls;
}
test("signed-out discovery, spoiler guard, viewer history and filters", async ({
  page,
}, testInfo) => {
  const calls = await setup(page);
  await page.goto("/#profile");
  await expect(
    page.getByRole("heading", { name: "TheMonsterManiac", exact: true }),
  ).toBeVisible();
  await page.locator(".photomode-entry").click();
  const gallery = page.locator('[data-page="photomode"]');
  await expect(
    gallery.getByRole("heading", { name: "Photomode", exact: true }),
  ).toBeVisible();
  await gallery
    .getByRole("link", { name: `Photos for ${fixture[0].game}`, exact: true })
    .click();
  await expect(
    gallery.getByRole("button", { name: "Open Capture 1", exact: true }),
  ).toBeVisible();
  expect(calls.filter((p) => p.endsWith("/display"))).toHaveLength(0);
  expect(
    calls.some((p) => p.includes(fixture[2].id) && p.endsWith("/thumb")),
  ).toBe(false);
  await gallery
    .getByRole("button", { name: "Open Capture 1", exact: true })
    .click();
  const viewer = page.getByRole("dialog", { name: "Photomode", exact: true });
  await expect(viewer).toBeVisible();
  await expect(viewer.getByRole("img")).toHaveAttribute(
    "alt",
    "Test landscape 1",
  );
  await expect(viewer.getByText("PS5", { exact: true })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("viewer.png") });
  await viewer
    .getByRole("button", { name: "Photo details", exact: true })
    .click();
  await expect(viewer.getByText("PS5", { exact: true })).toBeVisible();
  await viewer.getByRole("button", { name: "Next photo", exact: true }).click();
  await expect(viewer.getByRole("img")).toHaveAttribute(
    "alt",
    "Test landscape 2",
  );
  await page.goBack();
  await expect(viewer).toHaveCount(0);
  await expect(page).toHaveURL(/#photomode\?game=game$/);
  await page.goForward();
  await expect(viewer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);
  await gallery
    .getByRole("button", { name: "Open Capture 1", exact: true })
    .click();
  await expect(viewer).toBeVisible();
  await viewer.getByRole("button", { name: "Close Photomode" }).click();
  await expect(viewer).toHaveCount(0);
  await gallery.getByRole("button", { name: "Filters", exact: true }).click();
  await gallery.getByLabel("Tag", { exact: true }).fill("absent");
  await gallery.getByLabel("Tag", { exact: true }).press("Enter");
  await expect(gallery.getByText("No matches", { exact: true })).toBeVisible();
  await page.reload();
  await expect(gallery.getByText("No matches", { exact: true })).toBeVisible();
  await gallery.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(
    gallery.getByRole("link", {
      name: `Photos for ${fixture[0].game}`,
      exact: true,
    }),
  ).toBeVisible();
});
test("cold links navigate beyond the first page and unavailable IDs return to gallery", async ({
  page,
}) => {
  await setup(page);
  await page.goto(`/#photomode?photo=${fixture[70].id}`);
  const viewer = page.getByRole("dialog", { name: "Photomode", exact: true });
  await expect(viewer).toBeVisible();
  await expect(viewer.getByRole("img")).toHaveAttribute(
    "alt",
    "Test landscape 71",
  );
  await viewer.getByRole("button", { name: "Next photo", exact: true }).click();
  await expect(viewer.getByRole("img")).toHaveAttribute(
    "alt",
    "Test landscape 72",
  );
  await viewer.getByRole("button", { name: "Close Photomode" }).click();
  await expect(page).toHaveURL(/#photomode$/);
  await page.goto("/#photomode?photo=unknown");
  await expect(
    page.getByRole("dialog", { name: "Photo unavailable" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Gallery", exact: true }).click();
  await expect(page).toHaveURL(/#photomode$/);
});
test("responsive gallery and management controls fit 320, 375 and desktop in both themes", async ({
  page,
}, testInfo) => {
  await setup(page, { owner: true });
  await page.goto("/#photomode");
  await page.evaluate(() => {
    /** @type {Window & {boxThisLapGetManagerAccessToken?: () => Promise<string>}} */ (
      window
    ).boxThisLapGetManagerAccessToken = async () => "test";
  });
  const gallery = page.locator('[data-page="photomode"]');
  await expect(
    gallery.getByRole("button", { name: "Manage photos", exact: true }),
  ).toBeVisible();
  await gallery
    .getByRole("button", { name: "Manage photos", exact: true })
    .click();
  await gallery
    .getByRole("combobox", { name: "Status", exact: true })
    .selectOption("all");
  await expect(
    gallery
      .locator("span")
      .filter({ hasText: /^Published$/ })
      .first(),
  ).toBeVisible();
  await expect(gallery.getByText("Private", { exact: true })).toBeVisible();
  await gallery.getByRole("button", { name: "Filters", exact: true }).click();
  for (const theme of ["dark", "light"])
    for (const width of [320, 375, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(
        (theme) => (document.documentElement.dataset.theme = theme),
        theme,
      );
      await expect(
        gallery.getByRole("button", { name: "Add photos", exact: true }),
      ).toBeVisible();
      await page.screenshot({
        path: testInfo.outputPath(`before-${theme}-${width}.png`),
      });

      await expect(gallery.getByLabel("Game", { exact: true })).toBeVisible();
      const bounds = await page.evaluate(() => ({
        width: document.documentElement.clientWidth,
        scroll: document.documentElement.scrollWidth,
      }));

      expect(bounds.scroll).toBeLessThanOrEqual(bounds.width + 1);
      await page.screenshot({
        path: testInfo.outputPath(`gallery-${theme}-${width}.png`),
        fullPage: false,
      });
    }
});
test("batch prepares actual pixels locally and uploads private variants without publishing", async ({
  page,
}, testInfo) => {
  await setup(page, { owner: true });
  let uploaded = false;
  await page.route("**/api/photomode/photos/**/assets*", async (route) => {
    uploaded = true;
    await route.fulfill({ json: { ok: true } });
  });
  await page.route("**/api/photomode/photos?**", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const url = new URL(route.request().url());
    await route.fulfill({
      json: {
        photos:
          uploaded &&
          url.searchParams.get("owner") === "1" &&
          !url.searchParams.has("tag")
            ? [{ ...makePhoto(100), state: "private", alt: "Green landscape" }]
            : [],
        next: null,
      },
    });
  });
  await page.goto("/#photomode?tag=absent&sort=oldest");
  await page.evaluate(() => {
    /** @type {Window & {boxThisLapGetManagerAccessToken?: () => Promise<string>}} */ (
      window
    ).boxThisLapGetManagerAccessToken = async () => "test";
  });
  await page.getByRole("button", { name: "Add photos", exact: true }).click();
  const bytes = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 360;
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.fillStyle = "#387060";
    ctx.fillRect(0, 0, 640, 360);
    return c.toDataURL("image/png").split(",")[1];
  });
  await page.locator('[data-page="photomode"] input[type=file]').setInputFiles({
    name: "capture.png",
    mimeType: "image/png",
    buffer: Buffer.from(bytes, "base64"),
  });
  const dialog = page.getByRole("dialog", { name: "Add photos", exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Game", { exact: true }).fill("Game");
  await dialog.getByRole("option", { name: "Game", exact: true }).click();
  await dialog
    .getByLabel("Description", { exact: true })
    .fill("Green landscape");
  await expect(dialog.getByText("Ready", { exact: true })).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Upload", exact: true }),
  ).toBeEnabled();
  await dialog.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(uploaded).toBe(true);
  await expect(
    page.getByRole("checkbox", { name: "Select Capture 100" }),
  ).toBeVisible();
  for (const width of [320, 375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({
      path: testInfo.outputPath(`after-upload-${width}.png`),
    });
  }
  await expect(
    page.getByRole("button", { name: "View gallery", exact: true }),
  ).toBeVisible();
});

test("failed uploads stay open and can be retried", async ({ page }) => {
  await setup(page, { owner: true });
  let attempts = 0;
  await page.route("**/api/photomode/photos/**/assets*", async (route) => {
    attempts++;
    await route.fulfill(
      attempts === 1
        ? { status: 503, json: { error: "Try again" } }
        : { json: { ok: true } },
    );
  });
  await page.goto("/#photomode");
  await page.evaluate(() => {
    /** @type {Window & {boxThisLapGetManagerAccessToken?: () => Promise<string>}} */ (
      window
    ).boxThisLapGetManagerAccessToken = async () => "test";
  });
  await page.getByRole("button", { name: "Add photos", exact: true }).click();
  const bytes = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 360;
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.fillStyle = "#387060";
    ctx.fillRect(0, 0, 640, 360);
    return c.toDataURL("image/png").split(",")[1];
  });
  await page.locator('[data-page="photomode"] input[type=file]').setInputFiles({
    name: "capture.png",
    mimeType: "image/png",
    buffer: Buffer.from(bytes, "base64"),
  });
  const dialog = page.getByRole("dialog", { name: "Add photos", exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Game", { exact: true }).fill("Game");
  await dialog.getByRole("option", { name: "Game", exact: true }).click();
  await dialog
    .getByLabel("Description", { exact: true })
    .fill("Green landscape");
  await expect(dialog.getByText("Ready", { exact: true })).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Upload", exact: true }),
  ).toBeEnabled();
  await dialog.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(dialog.getByText("Try again", { exact: true })).toBeVisible();
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Upload", exact: true }),
  ).toBeEnabled();
  await dialog.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(attempts).toBe(2);
});

for (const mode of ["png", "null", "throw"]) {
  test(`JPEG fallback uploads when WebP encoding returns ${mode}`, async ({
    page,
  }) => {
    await setup(page, { owner: true });
    await page.addInitScript((mode) => {
      const nativeFetch = window.fetch;
      window.fetch =
        /** @param {RequestInfo | URL} input @param {RequestInit} [init] */
        async function (input, init) {
          if (
            init?.body instanceof FormData &&
            String(input).includes("/assets")
          ) {
            const variants = [];
            for (const variant of ["thumb", "display"]) {
              const file = init.body.get(variant);
              if (file instanceof File)
                variants.push({
                  variant,
                  name: file.name,
                  mime: file.type,
                  bytes: Array.from(new Uint8Array(await file.arrayBuffer())),
                });
            }
            sessionStorage.setItem(
              "photomode-test-variants",
              JSON.stringify(variants),
            );
          }
          return nativeFetch(input, init);
        };
      const native = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob =
        /** @this {HTMLCanvasElement} @param {BlobCallback} callback @param {string} [type] @param {number} [quality] */
        function (callback, type, quality) {
          if (type === "image/webp") {
            if (mode === "null") {
              callback(null);
              return;
            }
            if (mode === "throw") throw new Error("Unsupported encoder");
            return native.call(this, callback, "image/png", quality);
          }
          return native.call(this, callback, type, quality);
        };
    }, mode);
    await page.goto("/#photomode");
    await page.evaluate(() => {
      /** @type {Window & {boxThisLapGetManagerAccessToken?: () => Promise<string>}} */ (
        window
      ).boxThisLapGetManagerAccessToken = async () => "test";
    });
    const bytes = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 1600;
      canvas.height = 900;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas unavailable");
      context.fillStyle = "#387060";
      context.fillRect(0, 0, 1600, 900);
      return canvas.toDataURL("image/png").split(",")[1];
    });
    await page
      .locator('[data-page="photomode"] input[type=file]')
      .setInputFiles({
        name: "capture.png",
        mimeType: "image/png",
        buffer: Buffer.from(bytes, "base64"),
      });
    const dialog = page.getByRole("dialog", {
      name: "Add photos",
      exact: true,
    });
    await dialog
      .getByLabel("Game", { exact: true })
      .fill("Red Dead Redemption II");
    await dialog
      .getByRole("option", { name: "Red Dead Redemption II", exact: true })
      .click();
    await expect(dialog.getByText("Ready", { exact: true })).toBeVisible();
    await expect(dialog.locator("img")).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Upload", exact: true }),
    ).toBeEnabled();
    const uploaded = page.waitForRequest(
      (request) =>
        new URL(request.url()).pathname.endsWith("/assets") &&
        request.method() === "PUT",
    );
    await dialog.getByRole("button", { name: "Upload", exact: true }).click();
    await uploaded;
    /** @type {{variant:string;name:string;mime:string;bytes:number[]}[]} */
    const variants = await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem("photomode-test-variants") || "[]"),
    );
    expect(variants).toHaveLength(2);
    for (const file of variants) {
      expect(file.mime).toBe("image/jpeg");
      expect(file.name).toBe(`${file.variant}.jpg`);
      expect(file.bytes.slice(0, 2)).toEqual([255, 216]);
      expect(
        new TextDecoder("latin1")
          .decode(new Uint8Array(file.bytes))
          .includes("ICC_PROFILE"),
      ).toBe(false);
      const dimensions = await page.evaluate(async (data) => {
        const image = await createImageBitmap(
          new Blob([new Uint8Array(data)], { type: "image/jpeg" }),
        );
        const result = [image.width, image.height];
        image.close();
        return result;
      }, file.bytes);
      expect(dimensions).toEqual(
        file.variant === "thumb" ? [960, 540] : [1600, 900],
      );
    }
    await expect(dialog).not.toBeVisible();
  });
}

test("preparation failures use the full row width on mobile and desktop", async ({
  page,
}, testInfo) => {
  await setup(page, { owner: true });
  await page.addInitScript(() => {
    const native = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob =
      /** @this {HTMLCanvasElement} @param {BlobCallback} callback @param {string} [_type] @param {number} [quality] */
      function (callback, _type, quality) {
        return native.call(this, callback, "image/png", quality);
      };
  });
  await page.goto("/#photomode");
  await page.evaluate(() => {
    /** @type {Window & {boxThisLapGetManagerAccessToken?: () => Promise<string>}} */ (
      window
    ).boxThisLapGetManagerAccessToken = async () => "test";
  });
  const bytes = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = 9;
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.locator('[data-page="photomode"] input[type=file]').setInputFiles({
    name: "capture-with-a-long-filename.png",
    mimeType: "image/png",
    buffer: Buffer.from(bytes, "base64"),
  });
  const dialog = page.getByRole("dialog", { name: "Add photos", exact: true });
  const error = dialog.getByText("This browser cannot create display images", {
    exact: true,
  });
  await expect(error).toBeVisible();
  for (const width of [320, 375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const field = await dialog
      .getByLabel("Description", { exact: true })
      .boundingBox();
    const row = await dialog
      .locator('[data-has-preview="false"]')
      .boundingBox();
    expect(field?.width).toBeGreaterThan(200);
    expect(row?.width).toBeLessThan(width);
    await page.screenshot({
      path: testInfo.outputPath(`upload-error-${width}.png`),
    });
  }
  await expect(
    dialog.getByRole("button", { name: "Upload", exact: true }),
  ).toBeDisabled();
});

test("upload game picker searches rankings, reuses saved IDs and supports new games", async ({
  page,
}, testInfo) => {
  await setup(page, { owner: true });
  await page.goto("/#photomode");
  await page.evaluate(() => {
    /** @type {Window & {boxThisLapGetManagerAccessToken?: () => Promise<string>}} */ (
      window
    ).boxThisLapGetManagerAccessToken = async () => "test";
  });
  const image = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 20;
    c.height = 10;
    return c.toDataURL("image/png").split(",")[1];
  });
  await page.locator('[data-page="photomode"] input[type=file]').setInputFiles({
    name: "capture.png",
    mimeType: "image/png",
    buffer: Buffer.from(image, "base64"),
  });
  const dialog = page.getByRole("dialog", { name: "Add photos", exact: true }),
    game = dialog.getByRole("combobox", { name: "Game", exact: true });
  await game.fill("red dead");
  await expect(
    dialog.getByRole("option", { name: "Red Dead Redemption II", exact: true }),
  ).toBeVisible();
  for (const width of [320, 375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    // Safari can blur the field on resize; reopen before measuring the menu.
    await game.press("ArrowDown");
    await page.screenshot({
      path: testInfo.outputPath(`game-picker-${width}.png`),
    });
    const option = await dialog
      .getByRole("option", { name: "Red Dead Redemption II", exact: true })
      .boundingBox();
    expect(option?.x).toBeGreaterThanOrEqual(0);
    expect((option?.x || 0) + (option?.width || 0)).toBeLessThanOrEqual(width);
  }
  await game.fill("Red Dead Redemption II");
  await game.press("ArrowDown");
  await game.press("Enter");
  await expect(game).toHaveValue("Red Dead Redemption II");
  await expect(game).toHaveAttribute("aria-expanded", "false");
  await game.fill("A new game");
  await expect(
    dialog.getByRole("button", { name: "Upload", exact: true }),
  ).toBeDisabled();
  await dialog
    .getByRole("option", { name: "Add “A new game”", exact: true })
    .click();
  await expect(game).toHaveValue("A new game");
  await game.fill("Game");
  await dialog.getByRole("option", { name: "Game", exact: true }).click();
  const reserved = page.waitForRequest(
    (r) =>
      r.method() === "POST" &&
      new URL(r.url()).pathname === "/api/photomode/photos",
  );
  await dialog.getByRole("button", { name: "Upload", exact: true }).click();
  expect((await reserved).postDataJSON().gameId).toBe(
    "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  );
  await expect(dialog).not.toBeVisible();
});

test("ranking camera links open the matching public gallery without per-row requests", async ({
  page,
}, testInfo) => {
  const calls = await setup(page, { owner: true });
  await page.goto("/#rankings");
  await expect(
    page.getByRole("heading", { name: "Rankings", exact: true }),
  ).toBeVisible();
  await page.evaluate(
    (name) =>
      window.dispatchEvent(
        new CustomEvent("boxthislap:ranking-list:games", {
          detail: {
            canAdd: false,
            emptyLabel: "",
            itemLabel: "game",
            loading: false,
            messages: [],
            rows: [
              {
                archived: false,
                canEdit: false,
                canArchive: false,
                draggable: false,
                guideLinks: [],
                id: "linked-game",
                meta: [],
                movement: "",
                name,
                rankLabel: "1",
              },
            ],
          },
        }),
      ),
    fixture[0].game,
  );
  const link = page.getByRole("link", {
    name: `Photos for ${fixture[0].game}`,
    exact: true,
  });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", "#photomode?game=game");
  for (const width of [320, 375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const box = await link.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    const bounds = await page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      scroll: document.documentElement.scrollWidth,
    }));
    expect(bounds.scroll).toBeLessThanOrEqual(bounds.width + 1);
    await page.screenshot({
      path: testInfo.outputPath(`ranking-photo-link-${width}.png`),
    });
  }
  expect(calls.filter((path) => path === "/api/photomode/games")).toHaveLength(
    1,
  );
  await link.click();
  await expect(page).toHaveURL(/#photomode\?game=game$/);
  await expect(
    page.getByRole("heading", { name: "Photomode", exact: true }),
  ).toBeVisible();
});

test("game collections and three-photo showcase are the default discovery view", async ({
  page,
}, testInfo) => {
  const calls = await setup(page);
  await page.goto("/#photomode");
  const games = page.getByRole("region", { name: "Games", exact: true });
  const favorites = page.getByRole("region", {
    name: "Favorites",
    exact: true,
  });
  await expect(games.getByRole("link")).toHaveCount(3);
  await expect(
    games
      .getByRole("link", { name: "Photos for Spoiler game", exact: true })
      .getByRole("img"),
  ).toHaveCount(0);
  await expect(games.getByText("No preview", { exact: true })).toBeVisible();
  await expect(favorites.getByRole("button")).toHaveCount(2);
  for (const width of [320, 375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({
      path: testInfo.outputPath(`collections-${width}.png`),
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth + 1,
      ),
    ).toBe(true);
  }
  expect(calls.filter((p) => p === "/api/photomode/photos")).toHaveLength(0);
  await games
    .getByRole("link", {
      name: "Photos for Red Dead Redemption II",
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/game=second/);
  await page.getByRole("link", { name: "← Games", exact: true }).click();
  await expect(games).toBeVisible();
  await page.getByRole("searchbox", { name: "Find a game" }).fill("Red Dead");
  await expect(games.getByRole("link")).toHaveCount(1);
  await favorites.getByRole("button").first().click();
  await expect(
    page.getByRole("dialog", { name: "Photomode", exact: true }),
  ).toBeVisible();
});

test("management stars save favorites and show the three-photo limit", async ({
  page,
}) => {
  await setup(page, { owner: true });
  await page.route("**/api/photomode/photos?**", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    return route.fulfill({
      json: { photos: [{ ...fixture[0], featured: false }], next: null },
    });
  });
  let favorite = false;
  await page.route(
    `**/api/photomode/photos/${fixture[0].id}?**`,
    async (route) => {
      favorite = route.request().postDataJSON().featured;
      return route.fulfill({
        status: 409,
        json: { error: "Choose up to 3 favorites. Remove one first." },
      });
    },
  );
  await page.goto("/#photomode");
  await page.evaluate(() => {
    /** @type {Window & {boxThisLapGetManagerAccessToken?: () => Promise<string>}} */ (
      window
    ).boxThisLapGetManagerAccessToken = async () => "test";
  });
  await page
    .getByRole("button", { name: "Manage photos", exact: true })
    .click();
  await page
    .getByRole("combobox", { name: "Status", exact: true })
    .selectOption("published");
  await page
    .getByRole("button", { name: "Favorite Capture 1", exact: true })
    .click();
  await expect(
    page.getByText("Choose up to 3 favorites. Remove one first.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(favorite).toBe(true);
});

test("management defaults to unpublished and select loaded toggles off", async ({
  page,
}) => {
  await setup(page, { owner: true });
  await page.goto("/#photomode");
  await page.evaluate(() => {
    /** @type {Window & {boxThisLapGetManagerAccessToken?: () => Promise<string>}} */ (
      window
    ).boxThisLapGetManagerAccessToken = async () => "test";
  });
  await page
    .getByRole("button", { name: "Manage photos", exact: true })
    .click();
  const status = page.getByRole("combobox", { name: "Status", exact: true });
  await expect(status).toHaveValue("private");
  await expect(
    page.getByRole("checkbox", { name: "Select Capture 2", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Select Capture 1", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Select loaded", exact: true })
    .click();
  await expect(
    page.getByRole("checkbox", { name: "Select Capture 2", exact: true }),
  ).toBeChecked();
  await page
    .getByRole("button", { name: "Unselect loaded", exact: true })
    .click();
  await expect(
    page.getByRole("checkbox", { name: "Select Capture 2", exact: true }),
  ).not.toBeChecked();
  await status.selectOption("published");
  await expect(
    page.getByRole("checkbox", { name: "Select Capture 1", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Select Capture 2", exact: true }),
  ).toHaveCount(0);
  await status.selectOption("all");
  await expect(
    page.getByRole("checkbox", { name: "Select Capture 2", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "View gallery", exact: true }).click();
  await page
    .getByRole("button", { name: "Manage photos", exact: true })
    .click();
  await expect(status).toHaveValue("private");
});

for (const format of ["jpg", "png", "webp"]) {
  test(`embedded sRGB ${format} sources convert and upload without manual export`, async ({
    page,
  }) => {
    await setup(page, { owner: true });
    await page.addInitScript(() => {
      const native = window.fetch;
      window.fetch = async (input, init) => {
        if (
          init?.body instanceof FormData &&
          String(input).includes("/assets")
        ) {
          const result = [];
          for (const key of ["thumb", "display"]) {
            const blob = init.body.get(key);
            if (!(blob instanceof File))
              throw new Error("Missing prepared image");
            const header = new TextDecoder("latin1").decode(
              await blob.arrayBuffer(),
            );
            const image = await createImageBitmap(blob);
            const canvas = document.createElement("canvas");
            canvas.width = image.width;
            canvas.height = image.height;
            const ctx = canvas.getContext("2d", { colorSpace: "srgb" });
            if (!ctx) throw new Error("Canvas unavailable");
            ctx.drawImage(image, 0, 0);
            result.push({
              mime: blob.type,
              profile:
                header.includes("ICC_PROFILE") || header.includes("ICCP"),
              pixel: Array.from(ctx.getImageData(12, 12, 1, 1).data),
            });
            image.close();
          }
          sessionStorage.setItem("profile-conversion", JSON.stringify(result));
        }
        return native(input, init);
      };
    });
    await page.goto("/#photomode");
    await page.evaluate(() => {
      /** @type {Window & {boxThisLapGetManagerAccessToken?: () => Promise<string>}} */ (
        window
      ).boxThisLapGetManagerAccessToken = async () => "test";
    });
    await page
      .locator('[data-page="photomode"] input[type=file]')
      .setInputFiles(`tests/fixtures/photomode/embedded-srgb.${format}`);
    const dialog = page.getByRole("dialog", {
      name: "Add photos",
      exact: true,
    });
    await expect(dialog.getByText("Ready", { exact: true })).toBeVisible();
    await dialog
      .getByRole("combobox", { name: "Game", exact: true })
      .fill("Game");
    await dialog.getByRole("option", { name: "Game", exact: true }).click();
    await dialog.getByRole("button", { name: "Upload", exact: true }).click();
    await expect(dialog).not.toBeVisible();
    const variants = await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem("profile-conversion") || "[]"),
    );
    expect(variants).toHaveLength(2);
    for (const v of variants) {
      expect(["image/webp", "image/jpeg"]).toContain(v.mime);
      expect(v.profile).toBe(false);
      for (const [index, expected] of [56, 112, 96].entries())
        expect(Math.abs(v.pixel[index] - expected)).toBeLessThan(10);
    }
  });
}

for (const format of ["png", "webp"]) {
  test(`animated ${format} sources stay rejected`, async ({ page }) => {
    await setup(page, { owner: true });
    await page.goto("/#photomode");
    await page.evaluate(() => {
      /** @type {Window & {boxThisLapGetManagerAccessToken?: () => Promise<string>}} */ (
        window
      ).boxThisLapGetManagerAccessToken = async () => "test";
    });
    await page
      .locator('[data-page="photomode"] input[type=file]')
      .setInputFiles(`tests/fixtures/photomode/animated.${format}`);
    const dialog = page.getByRole("dialog", {
      name: "Add photos",
      exact: true,
    });
    await expect(
      dialog.getByText("Choose a still image, not an animation", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Upload", exact: true }),
    ).toBeDisabled();
  });
}

test("upload queue removal during preparation keeps the correct remaining photo", async ({
  page,
}, testInfo) => {
  await setup(page, { owner: true });
  await page.addInitScript(() => {
    const native = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = /** @this {File} */ async function () {
      if (this.name === "embedded-srgb.jpg")
        await new Promise((resolve) => {
          /** @type {Window & {releasePhoto?: () => void}} */ (
            window
          ).releasePhoto = () => resolve(undefined);
        });
      return native.call(this);
    };
  });
  await page.goto("/#photomode");
  await page.evaluate(() => {
    /** @type {Window & {boxThisLapGetManagerAccessToken?: () => Promise<string>}} */ (
      window
    ).boxThisLapGetManagerAccessToken = async () => "test";
  });
  await page
    .locator('[data-page="photomode"] input[type=file]')
    .setInputFiles([
      "tests/fixtures/photomode/embedded-srgb.jpg",
      "tests/fixtures/photomode/embedded-srgb.png",
    ]);
  const dialog = page.getByRole("dialog", { name: "Add photos", exact: true });
  await dialog
    .getByRole("textbox", { name: "Description", exact: true })
    .nth(1)
    .fill("Keep this photo");
  await dialog
    .getByRole("button", { name: "Remove embedded-srgb.jpg", exact: true })
    .click();
  await expect(
    dialog.getByRole("textbox", { name: "Description", exact: true }),
  ).toHaveValue("Keep this photo");
  await page.evaluate(() =>
    /** @type {Window & {releasePhoto?: () => void}} */ (
      window
    ).releasePhoto?.(),
  );
  await expect(dialog.getByText("Ready", { exact: true })).toBeVisible();
  for (const width of [320, 375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const box = await dialog
      .getByRole("button", { name: "Remove embedded-srgb.png", exact: true })
      .boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    await page.screenshot({
      path: testInfo.outputPath(`remove-photo-${width}.png`),
    });
  }
  await dialog
    .getByRole("combobox", { name: "Game", exact: true })
    .fill("Game");
  await dialog.getByRole("option", { name: "Game", exact: true }).click();
  const reserved = page.waitForRequest(
    (r) =>
      r.method() === "POST" &&
      new URL(r.url()).pathname === "/api/photomode/photos",
  );
  await dialog.getByRole("button", { name: "Upload", exact: true }).click();
  const data = (await reserved).postDataJSON();
  expect(data.hash).toBe(
    createHash("sha256")
      .update(await readFile("tests/fixtures/photomode/embedded-srgb.png"))
      .digest("hex"),
  );
  expect(data.alt).toBe("Keep this photo");
  await expect(dialog).not.toBeVisible();
});

test("removing the final queued photo closes the dialog and releases its preview", async ({
  page,
}) => {
  await setup(page, { owner: true });
  await page.addInitScript(() => {
    const native = URL.revokeObjectURL;
    URL.revokeObjectURL = (url) => {
      const urls = JSON.parse(
        sessionStorage.getItem("removed-photo-previews") || "[]",
      );
      urls.push(url);
      sessionStorage.setItem("removed-photo-previews", JSON.stringify(urls));
      native(url);
    };
  });
  await page.goto("/#photomode");
  await page.evaluate(() => {
    /** @type {Window & {boxThisLapGetManagerAccessToken?: () => Promise<string>}} */ (
      window
    ).boxThisLapGetManagerAccessToken = async () => "test";
  });
  await page
    .locator('[data-page="photomode"] input[type=file]')
    .setInputFiles("tests/fixtures/photomode/embedded-srgb.png");
  const dialog = page.getByRole("dialog", { name: "Add photos", exact: true });
  await expect(dialog.getByText("Ready", { exact: true })).toBeVisible();
  const preview = await dialog.locator("img").getAttribute("src");
  await dialog
    .getByRole("button", { name: "Remove embedded-srgb.png", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  expect(
    await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem("removed-photo-previews") || "[]"),
    ),
  ).toContain(preview);
});

test("upload prefers embedded dates and falls back to file dates", async ({
  page,
}, testInfo) => {
  await setup(page, { owner: true });
  /** @type {string[]} */
  const dates = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/api/photomode/photos"
    )
      dates.push(request.postDataJSON().captured);
  });
  await page.goto("/#photomode");
  await page.evaluate(() => {
    /** @type {Window & {boxThisLapGetManagerAccessToken?: () => Promise<string>}} */ (
      window
    ).boxThisLapGetManagerAccessToken = async () => "test";
  });
  await page
    .locator('[data-page="photomode"] input[type=file]')
    .setInputFiles([
      "tests/fixtures/photomode/capture-date.jpg",
      "tests/fixtures/photomode/capture-text.png",
      "tests/fixtures/photomode/embedded-srgb.png",
    ]);
  const dialog = page.getByRole("dialog", { name: "Add photos", exact: true });
  await expect(dialog.getByText("Ready", { exact: true })).toHaveCount(3);
  await expect(
    dialog.getByLabel("Captured for capture-date.jpg", { exact: true }),
  ).toHaveValue("2018-11-20");
  await expect(
    dialog.getByLabel("Captured for capture-text.png", { exact: true }),
  ).toHaveValue("2020-06-05");
  const missing = dialog.getByLabel("Captured for embedded-srgb.png", {
    exact: true,
  });
  await expect(missing).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  await expect(
    dialog.getByText("Date not detected", { exact: true }),
  ).toHaveCount(0);
  await missing.fill("2017-04-30");
  await dialog
    .getByLabel("Captured for capture-text.png", { exact: true })
    .fill("2020-06-06");
  await expect(
    dialog.getByLabel("Captured for capture-date.jpg", { exact: true }),
  ).toHaveValue("2018-11-20");
  for (const width of [320, 375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await missing.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: testInfo.outputPath(`batch-capture-${width}.png`),
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await dialog
    .getByRole("combobox", { name: "Game", exact: true })
    .fill("Game");
  await dialog.getByRole("option", { name: "Game", exact: true }).click();
  await dialog.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(dates).toEqual(["2018-11-20", "2020-06-06", "2017-04-30"]);
});

test("detected capture date can be overridden and restored", async ({
  page,
}, testInfo) => {
  await setup(page, { owner: true });
  await page.goto("/#photomode");
  await page.evaluate(() => {
    /** @type {Window & {boxThisLapGetManagerAccessToken?: () => Promise<string>}} */ (
      window
    ).boxThisLapGetManagerAccessToken = async () => "test";
  });
  await page
    .locator('[data-page="photomode"] input[type=file]')
    .setInputFiles("tests/fixtures/photomode/capture-date.jpg");
  const dialog = page.getByRole("dialog", { name: "Add photos", exact: true });
  const captured = dialog.getByLabel("Captured", { exact: true });
  await expect(captured).toHaveValue("2018-11-20");
  await captured.fill("2019-02-03");
  await dialog
    .getByRole("button", { name: "Use photo date", exact: true })
    .click();
  await expect(captured).toHaveValue("2018-11-20");
  await captured.fill("2019-02-03");
  for (const width of [320, 375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({
      path: testInfo.outputPath(`capture-date-${width}.png`),
    });
  }
  await dialog
    .getByRole("combobox", { name: "Game", exact: true })
    .fill("Game");
  await dialog.getByRole("option", { name: "Game", exact: true }).click();
  const reserved = page.waitForRequest(
    (r) =>
      r.method() === "POST" &&
      new URL(r.url()).pathname === "/api/photomode/photos",
  );
  await dialog.getByRole("button", { name: "Upload", exact: true }).click();
  expect((await reserved).postDataJSON().captured).toBe("2019-02-03");
  await expect(dialog).not.toBeVisible();
});

test("original links appear only on linked revealed photos", async ({
  page,
}, testInfo) => {
  await setup(page, { empty: true });
  await page.route("**/api/photomode/photos/*", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/").pop();
    const photo = fixture.find((p) => p.id === id);
    if (!photo) return route.fallback();
    await route.fulfill({
      json: {
        photo: {
          ...photo,
          originalUrl:
            photo.id === fixture[1].id
              ? ""
              : "https://www.icloud.com/iclouddrive/example",
        },
        next: fixture[1],
      },
    });
  });
  await page.goto(`/#photomode?photo=${fixture[0].id}`);
  const viewer = page.getByRole("dialog", { name: "Photomode", exact: true });
  const link = viewer.getByRole("link", { name: "View original" });
  await expect(link).toHaveAttribute(
    "href",
    "https://www.icloud.com/iclouddrive/example",
  );
  await expect(link).toHaveAttribute("target", "_blank");
  for (const width of [320, 375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({
      path: testInfo.outputPath(`original-viewer-${width}.png`),
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await viewer.getByRole("button", { name: "Next photo", exact: true }).click();
  await expect(link).toHaveCount(0);
  await page.goto(`/#photomode?photo=${fixture[2].id}`);
  await expect(
    viewer.getByRole("button", { name: "Spoiler · Reveal" }),
  ).toBeVisible();
  await expect(link).toHaveCount(0);
  await viewer.getByRole("button", { name: "Spoiler · Reveal" }).click();
  await expect(link).toBeVisible();
});

test("original links can be added during upload and removed in management", async ({
  page,
}, testInfo) => {
  await setup(page, { owner: true });
  await page.goto("/#photomode");
  await page.evaluate(() => {
    /** @type {Window & {boxThisLapGetManagerAccessToken?: () => Promise<string>}} */ (
      window
    ).boxThisLapGetManagerAccessToken = async () => "test";
  });
  await page
    .locator('[data-page="photomode"] input[type=file]')
    .setInputFiles("tests/fixtures/photomode/capture-date.jpg");
  const upload = page.getByRole("dialog", { name: "Add photos", exact: true });
  await expect(upload.getByText("Ready", { exact: true })).toBeVisible();
  await upload
    .getByLabel("Original link", { exact: true })
    .fill("https://www.icloud.com/iclouddrive/example");
  await upload
    .getByRole("combobox", { name: "Game", exact: true })
    .fill("Game");
  await upload.getByRole("option", { name: "Game", exact: true }).click();
  for (const width of [320, 375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({
      path: testInfo.outputPath(`original-upload-${width}.png`),
    });
  }
  const reserve = page.waitForRequest(
    (r) =>
      r.method() === "POST" &&
      new URL(r.url()).pathname === "/api/photomode/photos",
  );
  await upload.getByRole("button", { name: "Upload", exact: true }).click();
  expect((await reserve).postDataJSON().originalUrl).toBe(
    "https://www.icloud.com/iclouddrive/example",
  );
  await expect(upload).not.toBeVisible();
  await page
    .getByRole("checkbox", { name: "Select Capture 2", exact: true })
    .check();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Edit photo", exact: true });
  const input = edit.getByLabel("Original link", { exact: true });
  await input.fill("https://www.icloud.com/iclouddrive/updated");
  for (const width of [320, 375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await input.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: testInfo.outputPath(`original-edit-${width}.png`),
    });
  }
  const save = page.waitForRequest(
    (r) =>
      r.method() === "PUT" && new URL(r.url()).pathname.endsWith(fixture[1].id),
  );
  await edit.getByRole("button", { name: "Save", exact: true }).click();
  expect((await save).postDataJSON().originalUrl).toBe(
    "https://www.icloud.com/iclouddrive/updated",
  );
  await expect(edit).not.toBeVisible();
  await page
    .getByRole("checkbox", { name: "Select Capture 2", exact: true })
    .check();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(input).toHaveValue("https://www.icloud.com/iclouddrive/updated");
  await input.fill("");
  const removal = page.waitForRequest(
    (r) =>
      r.method() === "PUT" && new URL(r.url()).pathname.endsWith(fixture[1].id),
  );
  await edit.getByRole("button", { name: "Save", exact: true }).click();
  expect((await removal).postDataJSON().originalUrl).toBe("");
  await expect(edit).not.toBeVisible();
  await expect(page.getByText("0 selected", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Select Capture 2", exact: true }),
  ).not.toBeChecked();
});

test("management can isolate missing original links across publication states", async ({
  page,
}, testInfo) => {
  await setup(page, { owner: true });
  await page.goto("/#photomode");
  await page
    .getByRole("button", { name: "Manage photos", exact: true })
    .click();
  const toggle = page.getByRole("button", {
    name: "Missing originals",
    exact: true,
  });
  await page
    .getByRole("checkbox", { name: "Select Capture 2", exact: true })
    .check();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Status", { exact: true })).toHaveValue("all");
  await expect(page.getByText("0 selected", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Select Capture 2", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Select Capture 4", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Select Capture 1", exact: true }),
  ).toHaveCount(0);
  for (const width of [320, 375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({
      path: testInfo.outputPath(`missing-originals-${width}.png`),
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.getByLabel("Status", { exact: true }).selectOption("published");
  await expect(
    page.getByRole("checkbox", { name: "Select Capture 2", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("checkbox", { name: "Select Capture 4", exact: true }),
  ).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(
    page.getByRole("checkbox", { name: "Select Capture 1", exact: true }),
  ).toBeVisible();
});

test("saving edits updates the loaded list without metadata or thumbnail refetches", async ({
  page,
}) => {
  await setup(page, { owner: true });
  await page.route("**/api/photomode/photos?**", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    return route.fulfill({
      json: {
        photos: [{ ...fixture[1], state: "private" }, fixture[3]],
        next: null,
      },
    });
  });
  await page.goto("/#photomode");
  await page
    .getByRole("button", { name: "Manage photos", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Missing originals", exact: true })
    .click();
  await page
    .getByRole("checkbox", { name: "Select Capture 2", exact: true })
    .check();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Edit photo", exact: true });
  await edit
    .getByLabel("Original link", { exact: true })
    .fill("https://www.icloud.com/iclouddrive/original");
  await page.waitForLoadState("networkidle");
  /** @type {string[]} */
  const requests = [];
  page.on("request", (r) => {
    if (/\/(api|media)\/photomode\//.test(new URL(r.url()).pathname))
      requests.push(`${r.method()} ${new URL(r.url()).pathname}`);
  });
  await edit.getByRole("button", { name: "Save", exact: true }).click();
  await expect(edit).not.toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Select Capture 2", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("checkbox", { name: "Select Capture 4", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("0 selected", { exact: true })).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(requests).toEqual([`PUT /api/photomode/photos/${fixture[1].id}`]);
  await page
    .getByRole("checkbox", { name: "Select Capture 4", exact: true })
    .check();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.waitForLoadState("networkidle");
  requests.length = 0;
  await edit.getByRole("button", { name: "Save", exact: true }).click();
  await expect(edit).not.toBeVisible();
  await expect(page.getByText("0 selected", { exact: true })).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(requests).toEqual([]);
});

test("image safety limit is shown on thumbnails and viewer without automatic retries", async ({
  page,
}, testInfo) => {
  await setup(page, { owner: true });
  await page.route("**/api/photomode/status?**", (route) =>
    route.fulfill({
      json: {
        uploadsEnabled: true,
        originalLinksEnabled: true,
        publicEnabled: true,
        budget: {
          storage: 1000,
          daily: 2000,
          reads: 2500,
          config: {
            enabled: true,
            initialized: true,
            storageLimit: 5000000,
            dailyLimit: 2000,
            readLimit: 100000,
          },
        },
      },
    }),
  );
  let imageRequests = 0;
  await page.route("**/media/photomode/**", (route) => {
    imageRequests++;
    return route.fulfill({
      status: 429,
      json: {
        error:
          "Cloud image safety limit reached. Cached images remain available.",
      },
    });
  });
  await page.goto(`/#photomode?game=game`);
  const gallery = page.locator('[data-page="photomode"]');
  await expect(
    gallery.getByText("Image usage limit reached", { exact: true }).first(),
  ).toBeVisible();
  await gallery
    .getByRole("button", { name: "Open Capture 1", exact: true })
    .click();
  let viewer = page.getByRole("dialog", { name: "Photomode", exact: true });
  await expect(
    viewer.getByText("Image usage limit reached", { exact: true }),
  ).toBeVisible();
  await expect(
    viewer.getByRole("button", { name: "Retry", exact: true }),
  ).toHaveCount(0);
  await viewer
    .getByRole("button", { name: "Close Photomode", exact: true })
    .click();
  await gallery
    .getByRole("button", { name: "Manage photos", exact: true })
    .click();
  await expect(
    gallery.getByText(
      "Image loads paused · 2,000 / 2,000 daily operations · resets at 00:00 UTC",
      { exact: true },
    ),
  ).toBeVisible();
  for (const width of [320, 375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await gallery.getByText(/Image loads paused ·/).scrollIntoViewIfNeeded();
    await page.screenshot({
      path: testInfo.outputPath(`usage-paused-${width}.png`),
    });
  }
  await gallery
    .getByRole("button", { name: "Open Capture 2", exact: true })
    .click();
  viewer = page.getByRole("dialog", { name: "Photomode", exact: true });
  await expect(
    viewer.getByText("Image usage limit reached", { exact: true }),
  ).toBeVisible();
  await expect(
    viewer.getByText("Photo unavailable", { exact: true }),
  ).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  const count = imageRequests;
  await page.setViewportSize({ width: 375, height: 850 });
  await page.waitForLoadState("networkidle");
  expect(imageRequests).toBe(count);
});

test("IPTC and compressed PNG dates populate individual photo cards automatically", async ({
  page,
}) => {
  await setup(page, { owner: true });
  const original = await readFile("tests/fixtures/photomode/embedded-srgb.jpg");
  const record = Buffer.concat([
    Buffer.from([0x1c, 2, 55, 0, 8]),
    Buffer.from("20170430"),
  ]);
  const resource = Buffer.alloc(12 + record.length + (record.length % 2));
  resource.write("8BIM");
  resource.writeUInt16BE(0x0404, 4);
  resource.writeUInt32BE(record.length, 8);
  record.copy(resource, 12);
  const metadata = Buffer.concat([Buffer.from("Photoshop 3.0\0"), resource]);
  const marker = Buffer.from([0xff, 0xed, 0, 0]);
  marker.writeUInt16BE(metadata.length + 2, 2);
  await page.goto("/#photomode");
  await page.evaluate(() => {
    /** @type {Window & {boxThisLapGetManagerAccessToken?: () => Promise<string>}} */ (
      window
    ).boxThisLapGetManagerAccessToken = async () => "test";
  });
  await page.locator('[data-page="photomode"] input[type=file]').setInputFiles([
    {
      name: "iptc-capture.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.concat([
        original.subarray(0, 2),
        marker,
        metadata,
        original.subarray(2),
      ]),
    },
    {
      name: "compressed.png",
      mimeType: "image/png",
      buffer: await readFile("tests/fixtures/photomode/capture-compressed.png"),
    },
  ]);
  const dialog = page.getByRole("dialog", { name: "Add photos", exact: true });
  await expect(
    dialog.getByLabel("Captured for iptc-capture.jpg", { exact: true }),
  ).toHaveValue("2017-04-30");
  await expect(
    dialog.getByText("Date not detected", { exact: true }),
  ).toHaveCount(0);
  await expect(
    dialog.getByLabel("Captured for compressed.png", { exact: true }),
  ).toHaveValue("2018-11-20");
  await dialog
    .getByRole("combobox", { name: "Game", exact: true })
    .fill("Game");
  await dialog.getByRole("option", { name: "Game", exact: true }).click();
  const reserved = page.waitForRequest(
    (r) =>
      r.method() === "POST" &&
      new URL(r.url()).pathname === "/api/photomode/photos",
  );
  await dialog.getByRole("button", { name: "Upload", exact: true }).click();
  expect((await reserved).postDataJSON().captured).toBe("2017-04-30");
  await expect(dialog).not.toBeVisible();
});

test("capture-date sorting defaults earliest first and offers newest first", async ({
  page,
}, testInfo) => {
  await setup(page, { owner: true });
  const photos = [
    { ...makePhoto(1), captured: "2020-06-05" },
    { ...makePhoto(2), captured: "2018-11-20" },
  ];
  /** @type {string[]} */
  const sorts = [];
  await page.route("**/api/photomode/photos?**", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const sort = params.get("sort") || "";
    sorts.push(sort);
    const sorted = [...photos].sort(
      (a, b) =>
        (sort === "oldest" ? 1 : -1) * a.captured.localeCompare(b.captured),
    );
    await route.fulfill({ json: { photos: sorted, next: null } });
  });
  await page.goto("/#photomode?tag=landscape");
  const sort = page.getByLabel("Sort", { exact: true });
  const cards = page.locator(
    '[data-page="photomode"] button[aria-label^="Open Capture"]',
  );
  await expect(sort).toHaveValue("oldest");
  // Read the complete order rather than relying on upload order in the fixture.
  await expect
    .poll(() =>
      cards.evaluateAll((elements) =>
        elements.map((element) => element.getAttribute("aria-label")),
      ),
    )
    .toEqual(["Open Capture 2", "Open Capture 1"]);
  await sort.selectOption("newest");
  await expect
    .poll(() =>
      cards.evaluateAll((elements) =>
        elements.map((element) => element.getAttribute("aria-label")),
      ),
    )
    .toEqual(["Open Capture 1", "Open Capture 2"]);
  await sort.selectOption("oldest");
  await expect
    .poll(() =>
      cards.evaluateAll((elements) =>
        elements.map((element) => element.getAttribute("aria-label")),
      ),
    )
    .toEqual(["Open Capture 2", "Open Capture 1"]);
  await page
    .getByRole("button", { name: "Manage photos", exact: true })
    .click();
  await expect(sort).toHaveValue("oldest");
  expect(sorts[0]).toBe("oldest");
  expect(sorts).toContain("newest");
  for (const width of [320, 375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await sort.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: testInfo.outputPath(`capture-sort-${width}.png`),
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});

for (const owner of [false, true]) {
  test(`footer profile opens collections and formats controls for ${owner ? "admin" : "visitors"}`, async ({
    page,
  }, testInfo) => {
    await setup(page, { owner });
    await page.route("**/api/photomode/favorites", (route) =>
      route.fulfill({ json: { photos: [] } }),
    );
    await page.route("https://visitor-badge.laobi.icu/**", (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="18"><rect width="100" height="18" fill="#444"/><text x="5" y="13" fill="white" font-size="12">visitors 8608</text></svg>',
      }),
    );
    await page.goto("/#photomode?tag=landscape");
    const footer = page.locator(".site-footer");
    await footer.scrollIntoViewIfNeeded();
    await footer
      .getByRole("link", { name: "TheMonsterManiac", exact: true })
      .click();
    await expect(page).toHaveURL(/#profile$/);
    const profile = page.locator('[data-page="profile"]');
    await expect(
      profile.getByRole("heading", { name: "TheMonsterManiac", exact: true }),
    ).toBeVisible();
    await expect(
      profile.getByText("No favorites yet", { exact: true }),
    ).toBeVisible();
    await expect(
      profile.getByRole("link", {
        name: `Photos for ${fixture[0].game}`,
        exact: true,
      }),
    ).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    for (const width of [320, 375, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await footer.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: testInfo.outputPath(`footer-${width}.png`),
      });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      const links = await footer.locator("a").evaluateAll((elements) =>
        elements.map((element) => {
          const r = element.getBoundingClientRect();
          return { height: r.height, width: r.width };
        }),
      );
      expect(links.every((link) => link.height >= 44 && link.width >= 44)).toBe(
        true,
      );
    }
  });
}

test("upload spoiler flags stay with each photo through removal and retry", async ({
  page,
}, testInfo) => {
  await setup(page, { owner: true });
  /** @type {boolean[]} */
  const spoilers = [];
  let attempt = 0;
  await page.route("**/api/photomode/photos?*", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    spoilers.push(route.request().postDataJSON().spoiler);
    attempt++;
    if (attempt === 2)
      return route.fulfill({
        status: 503,
        json: { error: "Retry this photo" },
      });
    return route.fulfill({
      status: 201,
      json: { id: makePhoto(100).id, state: "preparing", duplicate: false },
    });
  });
  await page.goto("/#photomode");
  await page.evaluate(() => {
    /** @type {Window & {boxThisLapGetManagerAccessToken?: () => Promise<string>}} */ (
      window
    ).boxThisLapGetManagerAccessToken = async () => "test";
  });
  const bytes = await readFile("tests/fixtures/photomode/embedded-srgb.png");
  const markedName = "spoiler-photo-with-a-long-filename.png";
  await page.locator('[data-page="photomode"] input[type=file]').setInputFiles(
    ["remove.png", markedName, "safe.png"].map((name) => ({
      name,
      mimeType: "image/png",
      buffer: bytes,
    })),
  );
  const dialog = page.getByRole("dialog", { name: "Add photos", exact: true });
  await expect(dialog.getByText("Ready", { exact: true })).toHaveCount(3);
  const removed = dialog.getByRole("checkbox", {
    name: "Spoiler for remove.png",
    exact: true,
  });
  const marked = dialog.getByRole("checkbox", {
    name: `Spoiler for ${markedName}`,
    exact: true,
  });
  const safe = dialog.getByRole("checkbox", {
    name: "Spoiler for safe.png",
    exact: true,
  });
  await expect(marked).not.toBeChecked();
  await expect(safe).not.toBeChecked();
  await removed.check();
  await marked.check();
  await dialog
    .getByRole("button", { name: "Remove remove.png", exact: true })
    .click();
  await expect(removed).toHaveCount(0);
  await expect(marked).toBeChecked();
  await safe.check();
  await safe.uncheck();
  await expect(marked).toBeChecked();
  for (const width of [320, 375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await marked.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: testInfo.outputPath(`upload-spoilers-${width}.png`),
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await dialog
    .getByRole("combobox", { name: "Game", exact: true })
    .fill("Game");
  await dialog.getByRole("option", { name: "Game", exact: true }).click();
  await dialog.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(
    dialog.getByText("Retry this photo", { exact: true }),
  ).toBeVisible();
  await expect(marked).toBeChecked();
  await expect(marked).toBeDisabled();
  await expect(safe).not.toBeChecked();
  await expect(safe).toBeEnabled();
  expect(spoilers).toEqual([true, false]);
  await dialog.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(spoilers).toEqual([true, false, false]);
});
