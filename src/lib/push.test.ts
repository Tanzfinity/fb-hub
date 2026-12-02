import { describe, expect, it } from "vitest";
import { base64UrlToBytes, VAPID_PUBLIC_KEY } from "./push";

describe("push key", () => {
  it("is an uncompressed P-256 public key (65 bytes starting with 0x04)", () => {
    const bytes = base64UrlToBytes(VAPID_PUBLIC_KEY);
    expect(bytes.length).toBe(65);
    expect(bytes[0]).toBe(4);
  });
});
