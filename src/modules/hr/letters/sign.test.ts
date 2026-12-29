import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  signIn: vi.fn(),
  signOut: vi.fn(async () => ({})),
  rpc: vi.fn(),
  options: [] as { auth: { persistSession: boolean } }[],
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: (_u: string, _k: string, o: { auth: { persistSession: boolean } }) => {
    h.options.push(o);
    return { auth: { signInWithPassword: h.signIn, signOut: h.signOut }, rpc: h.rpc };
  },
}));
const { signWithPassword } = await import("./sign");

const w = { incomplete: "I", password: "P", wrongPassword: "W", failed: "F", done: "D" };
const fd = (over: Record<string, string> = {}) => {
  const f = new FormData();
  const all = { letterId: "l", fingerprint: "f", name: "Ben Asher", agree: "on", password: "x" };
  for (const [k, v] of Object.entries({ ...all, ...over })) f.set(k, v);
  return f;
};
const run = (over?: Record<string, string>) => signWithPassword(fd(over), "a@b.example", w);

beforeEach(() => {
  h.signIn.mockReset().mockResolvedValue({ error: null });
  h.rpc.mockReset().mockResolvedValue({ data: {}, error: null });
  h.signOut.mockClear();
});

describe("signWithPassword", () => {
  it("signs with the new session and ends only that session", async () => {
    expect(await run()).toMatchObject({ status: "success", message: "D" });
    expect(h.rpc).toHaveBeenCalledWith("hr_sign_letter", {
      p_id: "l",
      p_seen_fingerprint: "f",
      p_name: "Ben Asher",
    });
    expect(h.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(h.options.at(-1)?.auth.persistSession).toBe(false);
  });
  it("a wrong password signs nothing", async () => {
    h.signIn.mockResolvedValue({ error: { code: "invalid_credentials" } });
    expect(await run()).toMatchObject({ status: "error", message: "W" });
    expect(h.rpc).not.toHaveBeenCalled();
  });
  it.each([
    [{ name: " " }, "I"],
    [{ agree: "" }, "I"],
    [{ password: "" }, "P"],
  ])("asks for what is missing before signing in: %o", async (over, message) => {
    expect(await run(over)).toMatchObject({ status: "error", message });
    expect(h.signIn).not.toHaveBeenCalled();
  });
  it("shows our own database words, hides any other, and still ends the session", async () => {
    h.rpc.mockResolvedValue({ error: { code: "P0001", message: "Not any more." } });
    expect((await run()).message).toBe("Not any more.");
    h.rpc.mockResolvedValue({ error: { code: "XX000", message: "inner detail" } });
    expect((await run()).message).toBe("F");
    expect(h.signOut).toHaveBeenCalledTimes(2);
  });
});
