import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";

type Reply = { data?: unknown; error?: { code: string; message?: string } | null };
const h = vi.hoisted(() => ({
  replies: {} as Record<string, Reply>,
  calls: [] as { name: string; args: Record<string, unknown> }[],
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (n: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: n as "app" }),
}));
vi.mock("@/core/server-action", () => {
  class ActionError extends Error {}
  return {
    ActionError,
    invalidInput: () => ({ status: "error" }),
    throwDbError: async (e: { code: string }) => {
      throw new ActionError(e.code);
    },
    runAction: async (_fd: unknown, _o: unknown, fn: (ctx: unknown) => Promise<object>) => {
      const row = { data: { starts_on: "2027-03-03" }, error: null };
      const query = { select: () => query, eq: () => query, maybeSingle: async () => row };
      const supabase = {
        rpc: async (name: string, args: Record<string, unknown>) => {
          h.calls.push({ name, args });
          return { data: null, error: null, ...h.replies[name] };
        },
        from: () => query,
      };
      const t = createTranslator({ locale: "en-GB", messages, namespace: "requests" });
      return { status: "success", ...(await fn({ supabase, t, base: "/app/x" })) };
    },
  };
});
import { approveLeaveRequests, decideRequest } from "./actions";

const ID1 = "11111111-1111-4111-8111-111111111111";
const ID2 = "22222222-2222-4222-8222-222222222222";
const approve = (over: Record<string, string> = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({
    kind: "leave",
    requestId: ID1,
    decision: "approve",
    note: "Enjoy",
    ...over,
  }))
    fd.set(k, v);
  return decideRequest({} as never, fd);
};
const several = () => {
  const fd = new FormData();
  fd.append("requestId", ID1);
  fd.append("requestId", ID2);
  return approveLeaveRequests({} as never, fd);
};
const missing: Reply = { data: null, error: { code: "PGRST202" } };

beforeEach(() => {
  h.replies = {};
  h.calls = [];
});

describe("approving leave", () => {
  it("says when shifts remain in a department the manager cannot see", async () => {
    h.replies.decide_leave_with_shifts = { data: { opened: 1, kept: 0, elsewhere: 1 } };
    expect((await approve({ overlap: "vacate" })).message).toMatch(
      /1 shift is now an open shift\. They also have 1 shift in another department\. Tell that manager\.$/,
    );
    h.replies.decide_leave_with_shifts = { data: { opened: 0, kept: 0, elsewhere: 2 } };
    expect((await approve()).message).toMatch(
      /They also have 2 shifts in another department\. Tell that manager\.$/,
    );
  });

  it("says it after approving several", async () => {
    h.replies.decide_leave_with_shifts = { data: { opened: 0, kept: 0, elsewhere: 1 } };
    expect((await several()).message).toMatch(
      /2 people have shifts in another department\. Tell that manager\.$/,
    );
  });

  it("still approves before the new database function is there", async () => {
    h.replies.decide_leave_with_shifts = missing;
    const kept = await approve();
    expect(kept.status).toBe("success");
    expect(h.calls.at(-1)).toEqual({
      name: "decide_request",
      args: {
        p_kind: "leave",
        p_id: ID1,
        p_approve: true,
        p_note: "Enjoy",
        p_internal_note: null,
      },
    });
    // It cannot open the shifts, so it must not pass over that in silence.
    expect((await approve({ overlap: "vacate" })).message).toMatch(
      /Their shifts were not changed\. Look at the rota\.$/,
    );
    expect((await several()).data).toMatchObject({ done: 2, failed: [] });
  });

  it("does not try the old way when the new one refuses", async () => {
    h.replies.decide_leave_with_shifts = { data: null, error: { code: "42501" } };
    await expect(approve()).rejects.toThrow("42501");
    expect(h.calls.map((c) => c.name)).toEqual(["decide_leave_with_shifts"]);
  });
});

describe("declining a request", () => {
  beforeEach(() => {
    h.replies = {};
    h.calls = [];
  });
  const noteSent = () => h.calls.find((c) => c.name === "decide_request")?.args.p_note;

  it("sends the reason, which the person sees", async () => {
    await approve({ decision: "decline", note: "", declineReason: "Two people are already off" });
    expect(noteSent()).toBe("Two people are already off");
  });
  it("needs no reason", async () => {
    await approve({ decision: "decline", note: "", declineReason: "" });
    expect(noteSent()).toBeNull();
  });
  it("keeps the note when the form has no reason box", async () => {
    await approve({ decision: "decline", note: "Busy week" });
    expect(noteSent()).toBe("Busy week");
  });
  it("never sends a reason for declining with an approval", async () => {
    await approve({ kind: "unavailability", note: "Fine", declineReason: "Too busy" });
    expect(noteSent()).toBe("Fine");
  });
});
