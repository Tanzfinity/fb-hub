import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import type { HaccpDraft } from "./template";

/** A draft is saved from what the page showed, and the builder gets the new time for its next save. */
const state = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/core/tenancy", () => ({
  getWorkspace: async () => ({
    organisation: { id: "org-1", slug: "acme" },
    enabledModules: new Set(["food_safety"]),
  }),
  requirePermission: () => {},
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc: state.rpc }) }));

const { publishVersion, saveDraft } = await import("./actions");
const draft: HaccpDraft = {
  scope: "Hot food",
  guide: "none",
  prerequisites: { cleaning: true, training: true, equipment: false, pest_control: "" },
  steps: [
    {
      name: "Delivery",
      description: "",
      hazards: [{ type: "allergen", description: "Wrong label", control: "Check it" }],
      ccp: null,
    },
  ],
};
const input = { orgSlug: "acme", versionId: "11111111-1111-4111-8111-111111111111", draft };
const opened = "2026-12-29T09:00:00.123456+00:00";
const saved = "2026-12-29T09:05:00.654321+00:00";

beforeEach(() => state.rpc.mockReset());

describe("HACCP draft", () => {
  it("sends the time the page showed and returns the new one", async () => {
    state.rpc.mockResolvedValue({ data: saved, error: null });
    expect(await saveDraft({ ...input, seen: opened })).toMatchObject({
      status: "success",
      seen: saved,
    });
    expect(state.rpc.mock.calls[0][1].p_seen).toBe(opened);
    // A page from before the check has none: the database refuses it.
    await saveDraft(input);
    expect(state.rpc.mock.calls[1][1].p_seen).toBeNull();
  });

  it("publishes what was just saved, and can try again when publishing is refused", async () => {
    state.rpc
      .mockResolvedValueOnce({ data: saved, error: null })
      .mockResolvedValueOnce({ error: { code: "P0001", message: "invalid_review_date" } });
    const result = await publishVersion({ ...input, seen: opened, reviewDueOn: "2027-12-29" });
    expect(state.rpc.mock.calls[1][0]).toBe("fs_haccp_publish");
    expect(state.rpc.mock.calls[1][1].p_seen).toBe(saved);
    expect(result).toMatchObject({
      status: "error",
      message: messages.foodSafety.haccp.errors.reviewDate,
      seen: saved,
    });
  });
});
