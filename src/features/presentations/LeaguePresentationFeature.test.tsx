// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import Feature from "./LeaguePresentationFeature";
const app = {
  session: null as { managerId: string; isAdmin: boolean } | null,
  isOnline: true,
};
vi.mock("../../app/providers", () => ({ useAppState: () => app }));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  app.session = null;
});
const links = {
  "fantasy-critic-2026": "https://example.test/critic.pptx",
  "fantasy-office-2026": "https://example.test/office.key",
};
function setup(
  admin: boolean,
  enabled: boolean,
  mode: "settings" | "present" = "present",
  authReady = true,
) {
  app.session = admin ? { managerId: "6", isAdmin: true } : null;
  if (authReady) window.boxThisLapGetManagerAccessToken = async () => "admin";
  else delete window.boxThisLapGetManagerAccessToken;
  const writes: Record<string, unknown>[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, options) => {
    if (options?.method === "PUT") {
      writes.push(JSON.parse(String(options.body)));
      return Response.json({ ok: true, ...writes.at(-1), revision: 2 });
    }
    return Response.json({
      ok: true,
      leaguePresentationsPublic: enabled,
      presentations: admin || enabled ? links : {},
      revision: 1,
    });
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      {mode === "settings" ? (
        <Feature mode="settings" />
      ) : (
        <Feature mode="present" presentationId="fantasy-critic-2026" />
      )}
    </QueryClientProvider>,
  );
  return writes;
}
it("lets admins open the direct file while publication is off", async () => {
  setup(true, false);
  const link = await screen.findByRole("link", { name: "Present" });
  expect(link.getAttribute("href")).toBe(links["fantasy-critic-2026"]);
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toContain("noopener");
});
it("hides Present from visitors until the shared flag is enabled", async () => {
  setup(false, false);
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  expect(screen.queryByRole("link", { name: "Present" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Present" })).toBeNull();
});
it("shows Present to signed-out visitors when the shared flag is enabled", async () => {
  setup(false, true);
  expect(await screen.findByRole("link", { name: "Present" })).toBeTruthy();
});
it("keeps public controls hidden if the service is unavailable", async () => {
  setup(false, false);
  vi.mocked(fetch).mockRejectedValue(new Error("offline"));
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  expect(screen.queryByRole("link", { name: "Present" })).toBeNull();
});
it("saves links and public visibility from admin-only Account Settings with a revision", async () => {
  const user = userEvent.setup();
  const writes = setup(true, false, "settings");
  const flag = screen.getByRole("checkbox", {
    name: "Show Present buttons to everyone",
  });
  await waitFor(() => expect((flag as HTMLInputElement).disabled).toBe(false));
  await user.click(flag);
  await user.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0]).toMatchObject({
    leaguePresentationsPublic: true,
    presentations: links,
    expectedRevision: 1,
  });
});
it("does not offer shared settings to regular users", () => {
  setup(false, false, "settings");
  expect(screen.queryByRole("checkbox")).toBeNull();
});

it("waits for the legacy sign-in bridge before loading admin presentation links", async () => {
  setup(true, false, "present", false);
  expect(fetch).not.toHaveBeenCalled();
  window.boxThisLapGetManagerAccessToken = async () => "admin";
  window.dispatchEvent(new Event("boxthislap:manager-auth-ready"));
  expect(await screen.findByRole("link", { name: "Present" })).toBeTruthy();
});
