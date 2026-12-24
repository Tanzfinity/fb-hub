import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

/**
 * An address that matches no page falls to the root "Page not found", which has no menus.
 * The workspace's own catch-all sends it to the workspace's not-found page instead.
 */
describe("an unknown address inside a workspace", () => {
  it("is caught and shown as the workspace's own 'Page not found'", async () => {
    const page = await import("./[...unknown]/page");
    expect(() => page.default()).toThrow("NOT_FOUND");
  });
});
