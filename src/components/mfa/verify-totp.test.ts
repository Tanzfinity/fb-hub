import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { verifyAnyTotp } from "./verify-totp";

const client = (answers: Record<string, string | null>) => {
  const check = vi.fn(async ({ factorId }: { factorId: string }) => ({
    error: answers[factorId] ? { code: answers[factorId] } : null,
  }));
  return {
    check,
    supabase: { auth: { mfa: { challengeAndVerify: check } } } as unknown as SupabaseClient,
  };
};

describe("a code at sign-in", () => {
  it("may come from the backup device", async () => {
    const { supabase, check } = client({ lost: "mfa_verification_failed", backup: null });
    expect(await verifyAnyTotp(supabase, ["lost", "backup"], "123456")).toBeNull();
    expect(check).toHaveBeenCalledTimes(2);
  });

  it("is refused when no device made it", async () => {
    const { supabase } = client({ a: "mfa_verification_failed", b: "mfa_verification_failed" });
    expect((await verifyAnyTotp(supabase, ["a", "b"], "1"))?.code).toBe("mfa_verification_failed");
  });

  it("does not go on trying once Supabase says there were too many", async () => {
    const { supabase, check } = client({ a: "over_request_rate_limit", b: null });
    expect((await verifyAnyTotp(supabase, ["a", "b"], "1"))?.code).toBe("over_request_rate_limit");
    expect(check).toHaveBeenCalledTimes(1);
  });
});
