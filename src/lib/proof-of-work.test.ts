import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hasLeadingZeroBits, solveChallenge } from "./proof-of-work";

describe("hasLeadingZeroBits", () => {
  it("counts whole and partial bytes", () => {
    expect(hasLeadingZeroBits(new Uint8Array([0, 0, 0x7f]), 17)).toBe(true);
    expect(hasLeadingZeroBits(new Uint8Array([0, 0, 0x80]), 17)).toBe(false);
    expect(hasLeadingZeroBits(new Uint8Array([0, 1, 0]), 16)).toBe(false);
    expect(hasLeadingZeroBits(new Uint8Array([0, 0, 0xff]), 16)).toBe(true);
    expect(hasLeadingZeroBits(new Uint8Array([0x0f]), 4)).toBe(true);
    expect(hasLeadingZeroBits(new Uint8Array([0x10]), 4)).toBe(false);
  });
});

describe("solveChallenge", () => {
  it("finds an answer the server's rule accepts", async () => {
    const challenge = "v1.1764892800.00112233445566778899aabbccddeeff";
    const answer = await solveChallenge({ challenge, bits: 10 });
    expect(answer).not.toBeNull();
    const hash = createHash("sha256").update(`${challenge}:${answer}`).digest();
    expect(hasLeadingZeroBits(hash, 10)).toBe(true);
  });

  it("stops when cancelled", async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    expect(await solveChallenge({ challenge: "x", bits: 30 }, ctrl.signal)).toBeNull();
  });
});
