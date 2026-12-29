import { afterEach, expect, it, vi } from "vitest";
import { preparePhoto } from "./prepare";

const fixtures = import.meta.glob<string>(
  "../../../tests/fixtures/photomode/*.jpg",
  { eager: true, query: "?inline", import: "default" },
);

afterEach(() => vi.unstubAllGlobals());

it("passes the selected file date through preparation without replacing embedded dates", async () => {
  const close = vi.fn();
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn().mockResolvedValue({ width: 1, height: 1, close }),
  );
  const context = { drawImage: vi.fn(), fillRect: vi.fn() };
  vi.stubGlobal("document", {
    createElement: () => ({
      width: 1,
      height: 1,
      getContext: () => context,
      toBlob: (callback: (blob: Blob) => void) =>
        callback(
          new Blob([new Uint8Array([255, 216, 255, 217])], {
            type: "image/jpeg",
          }),
        ),
    }),
  });
  for (const [fixture, expected] of [
    ["embedded-srgb.jpg", "2018-09-10"],
    ["capture-date.jpg", "2018-11-20"],
  ]) {
    const data = fixtures[`../../../tests/fixtures/photomode/${fixture}`];
    const bytes = Uint8Array.from(
      atob(data.slice(data.indexOf(",") + 1)),
      (char) => char.charCodeAt(0),
    );
    const file = new File([bytes], fixture, {
      type: "image/jpeg",
      lastModified: new Date(2018, 8, 10, 9, 47, 55).getTime(),
    });
    expect((await preparePhoto(file)).captured).toBe(expected);
  }
  expect(close).toHaveBeenCalledTimes(2);
});
