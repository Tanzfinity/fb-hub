import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { removeHeaderPhotos } = await import("./header-photos");

function fakeClient(names: string[], listError: unknown = null) {
  const list = vi.fn().mockResolvedValue({
    data: listError ? null : names.map((name) => ({ name })),
    error: listError,
  });
  const remove = vi.fn().mockResolvedValue({ data: [], error: null });
  const from = vi.fn(() => ({ list, remove }));
  return { client: { storage: { from } } as never, from, list, remove };
}

describe("removeHeaderPhotos", () => {
  it("removes every photo in the person's folder of this business", async () => {
    const f = fakeClient(["a.jpg", "b.webp"]);
    await removeHeaderPhotos(f.client, "org-1", "user-1");
    expect(f.from).toHaveBeenCalledWith("header-photos");
    expect(f.list).toHaveBeenCalledWith("org-1/user-1", { limit: 100 });
    expect(f.remove).toHaveBeenCalledWith(["org-1/user-1/a.jpg", "org-1/user-1/b.webp"]);
  });

  it("does nothing when the folder is empty or cannot be listed", async () => {
    const empty = fakeClient([]);
    await removeHeaderPhotos(empty.client, "org-1", "user-1");
    expect(empty.remove).not.toHaveBeenCalled();
    const failed = fakeClient([], { message: "x" });
    await removeHeaderPhotos(failed.client, "org-1", "user-1");
    expect(failed.remove).not.toHaveBeenCalled();
  });
});
