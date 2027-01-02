import { beforeEach, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({ user: null as null | string, uploads: 0 }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getSession: async () => ({ data: { session: s.user && { user: { id: s.user } } } }) },
    storage: {
      from: () => ({
        upload: async () => {
          s.uploads += 1;
          return { error: s.user === "anna" ? null : { status: 403 } };
        },
      }),
    },
  }),
}));
const { uploadPage } = await import("./components/bill-pages-field");
const page = { blob: new Blob(["x"]), kind: "jpg" as const };
beforeEach(() => void (s.uploads = 0));

it("a bill of somebody who isn't signed in now waits: it isn't refused", async () => {
  s.user = "ben";
  await expect(uploadPage("o", "anna", page)).rejects.toThrow("OTHER_PERSON");
  s.user = null;
  await expect(uploadPage("o", "anna", page)).rejects.toThrow("SIGNED_OUT");
  expect(s.uploads).toBe(0);
  s.user = "anna";
  await expect(uploadPage("o", "anna", page)).resolves.toMatch(/^o\/anna\//);
});
