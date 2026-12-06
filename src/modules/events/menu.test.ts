import { describe, expect, it } from "vitest";
import {
  MAX_MENU_BYTES,
  checkMenuFile,
  menuUploadPath,
  menuVisibleTo,
  settleWithdraw,
} from "./menu";

describe("checkMenuFile", () => {
  it.each(["application/pdf", "image/jpeg", "image/png", "image/webp"])("accepts %s", (type) => {
    expect(checkMenuFile({ type, size: 1 })).toBe("ok");
    expect(checkMenuFile({ type, size: 10_485_760 })).toBe("ok");
  });
  it("rejects other types", () => {
    expect(checkMenuFile({ type: "image/gif", size: 100 })).toBe("type");
    expect(checkMenuFile({ type: "", size: 100 })).toBe("type");
  });
  it("rejects files over 10 MB", () => {
    expect(MAX_MENU_BYTES).toBe(10_485_760);
    expect(checkMenuFile({ type: "application/pdf", size: 10_485_761 })).toBe("size");
  });
  it("rejects empty files", () => {
    expect(checkMenuFile({ type: "application/pdf", size: 0 })).toBe("size");
  });
});

describe("menuUploadPath", () => {
  it("is org/event/user/uuid.ext (the file name is never part of the path)", () => {
    const p = menuUploadPath("o1", "e1", "u1", "application/pdf");
    expect(p).toMatch(/^o1\/e1\/u1\/[0-9a-f-]{36}\.pdf$/);
    expect(p.split("/")).toHaveLength(4);
  });
  it("takes the extension from the MIME type", () => {
    expect(menuUploadPath("o", "e", "u", "image/jpeg")).toMatch(/\.jpg$/);
    expect(menuUploadPath("o", "e", "u", "image/png")).toMatch(/\.png$/);
    expect(menuUploadPath("o", "e", "u", "image/webp")).toMatch(/\.webp$/);
  });
  it("is different each time", () => {
    expect(menuUploadPath("o", "e", "u", "application/pdf")).not.toBe(
      menuUploadPath("o", "e", "u", "application/pdf"),
    );
  });
});

describe("menuVisibleTo", () => {
  const menus = [
    { id: "a", version: 2, withdrawn_at: null },
    { id: "b", version: 1, withdrawn_at: "2026-12-01T10:00:00Z" },
  ];
  it("current and older split, newest current first", () => {
    const r = menuVisibleTo(menus);
    expect(r.current?.id).toBe("a");
    expect(r.older.map((m) => m.id)).toEqual(["b"]);
  });
  it("no current when all are withdrawn", () => {
    expect(menuVisibleTo([menus[1]]).current).toBeNull();
  });
});

describe("settleWithdraw", () => {
  it("reports success and the server's refusal", async () => {
    await expect(settleWithdraw(async () => ({ status: "success" as const }))).resolves.toEqual({
      ok: true,
      message: null,
    });
    await expect(
      settleWithdraw(async () => ({ status: "error" as const, message: "Already withdrawn." })),
    ).resolves.toEqual({ ok: false, message: "Already withdrawn." });
  });
  it("turns a network failure into a refusal instead of leaving the question busy", async () => {
    await expect(
      settleWithdraw(async () => {
        throw new Error("network");
      }),
    ).resolves.toEqual({ ok: false, message: null });
  });
});
