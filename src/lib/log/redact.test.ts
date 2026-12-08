import { describe, expect, it } from "vitest";
import { isSensitiveKey, redact, REDACTED, scrubString } from "./redact";

describe("isSensitiveKey", () => {
  it.each([
    "password",
    "newPassword",
    "access_token",
    "refreshToken",
    "client_secret",
    "Authorization",
    "cookie",
    "set-cookie",
    "apiKey",
    "ni_number",
    "niNumber",
    "national_insurance_number",
    "date_of_birth",
    "dateOfBirth",
    "dob",
    "health",
    "health_notes",
    "consultation",
    "consultationAnswers",
    "privateKey",
    "bank_account",
    "sort_code",
    "run_key",
    "runKey",
    "p_run_key",
    "serverProof",
    "p_server_proof",
  ])("treats %s as sensitive", (key) => {
    expect(isSensitiveKey(key)).toBe(true);
  });

  it.each(["requestId", "organisationId", "action", "code", "status", "count", "module"])(
    "leaves %s alone",
    (key) => {
      expect(isSensitiveKey(key)).toBe(false);
    },
  );
});

describe("redact", () => {
  it("replaces sensitive values at any depth, whatever their type", () => {
    const out = redact({
      action: "hr.save",
      password: "hunter2",
      user: { id: "u1", dateOfBirth: "1990-01-01", profile: { ni_number: "QQ123456C" } },
      headers: { authorization: "Bearer abc", cookie: { session: "x" } },
      list: [{ token: 123 }, { ok: true }],
      consultation: { allergies: ["nuts"] },
    });
    expect(out).toEqual({
      action: "hr.save",
      password: REDACTED,
      user: { id: "u1", dateOfBirth: REDACTED, profile: { ni_number: REDACTED } },
      headers: { authorization: REDACTED, cookie: REDACTED },
      list: [{ token: REDACTED }, { ok: true }],
      consultation: REDACTED,
    });
  });

  it("does not mutate the input", () => {
    const input = { password: "x", nested: { secret: "y" } };
    redact(input);
    expect(input).toEqual({ password: "x", nested: { secret: "y" } });
  });

  it("serialises errors without losing name, message and code", () => {
    const error = Object.assign(new Error("boom for ops@example.com"), { code: "23505" });
    const out = redact({ error }) as { error: Record<string, unknown> };
    expect(out.error.name).toBe("Error");
    expect(out.error.message).toBe("boom for [email]");
    expect(out.error.code).toBe("23505");
  });

  it("drops other error properties, which can quote row values", () => {
    const error = Object.assign(new Error("duplicate"), { details: "Key (ni)=(QQ123456C)" });
    const out = redact({ error }) as { error: Record<string, unknown> };
    expect(out.error.details).toBeUndefined();
    expect(JSON.stringify(out)).not.toContain("QQ123456C");
  });

  it("logs only the field names of FormData, never values", () => {
    const fd = new FormData();
    fd.set("orgSlug", "acme");
    fd.set("password", "hunter2");
    fd.set("note", "private text");
    const out = redact({ input: fd });
    expect(out).toEqual({ input: { formDataKeys: ["orgSlug", "password", "note"] } });
    expect(JSON.stringify(out)).not.toContain("hunter2");
    expect(JSON.stringify(out)).not.toContain("private text");
  });

  it("copes with circular references, deep nesting, dates, bigints and functions", () => {
    const a: Record<string, unknown> = { name: "a" };
    a.self = a;
    let deep: Record<string, unknown> = { leaf: 1 };
    for (let i = 0; i < 10; i++) deep = { next: deep };
    const out = redact({
      a,
      deep,
      at: new Date("2026-12-08T10:00:00Z"),
      big: BigInt(10),
      fn: () => 1,
    });
    expect((out.a as Record<string, unknown>).self).toBe("[circular]");
    expect(JSON.stringify(out.deep)).toContain("[truncated]");
    expect(out.at).toBe("2026-12-08T10:00:00.000Z");
    expect(out.big).toBe("10");
    expect("fn" in out).toBe(false);
  });

  it("caps long arrays", () => {
    const out = redact({ ids: Array.from({ length: 60 }, (_, i) => i) });
    expect(out.ids).toHaveLength(51);
    expect((out.ids as unknown[])[50]).toBe("[+10 more]");
  });
});

describe("scrubString", () => {
  it("removes bearer tokens, JWTs and email addresses from free text", () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl";
    const s = scrubString(`Bearer abc.def-123 failed for a.person@example.co.uk with ${jwt}`);
    expect(s).toBe(`Bearer ${REDACTED} failed for [email] with ${REDACTED}`);
  });

  it("truncates very long strings", () => {
    expect(scrubString("x".repeat(3000)).length).toBe(2001);
  });
});
