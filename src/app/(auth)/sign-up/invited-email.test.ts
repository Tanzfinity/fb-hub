import { beforeEach, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));
const { invitedEmail } = await import("./invited-email");
const token = "t".repeat(40);

beforeEach(() => rpc.mockReset());

it("fills in the address the invitation was sent to", async () => {
  rpc.mockResolvedValue({ data: [{ email: "zoe@example.test", status: "valid" }] });
  expect(await invitedEmail(`/invite/${token}`)).toBe("zoe@example.test");
  expect(rpc).toHaveBeenCalledWith("get_invitation", { p_token: token });
});

it("fills in nothing for a used invitation, an unknown one or a failed lookup", async () => {
  for (const answer of [
    { data: [{ email: "zoe@example.test", status: "used" }] },
    { data: [] },
    { data: null, error: { code: "57014" } },
  ]) {
    rpc.mockResolvedValue(answer);
    expect(await invitedEmail(`/invite/${token}`)).toBe("");
  }
});

it("asks nothing without an invitation", async () => {
  for (const next of [
    "/onboarding",
    "/invite/short",
    `/invite/${token}/x`,
    `/app?x=/invite/${token}`,
  ])
    expect(await invitedEmail(next)).toBe("");
  expect(rpc).not.toHaveBeenCalled();
});
