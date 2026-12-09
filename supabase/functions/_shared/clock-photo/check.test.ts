import { describe, expect, it } from "vitest";
import { MAX_PHOTO_BYTES, checkPhoto, isTicket } from "./check";

const jpeg = (size: number) => {
  const b = new Uint8Array(size);
  b.set([0xff, 0xd8, 0xff, 0xe0], 0);
  b.set([0xff, 0xd9], size - 2);
  return b;
};

describe("isTicket", () => {
  it("accepts 48 hex characters only", () => {
    expect(isTicket("a".repeat(48))).toBe(true);
    expect(isTicket("A".repeat(48))).toBe(false);
    expect(isTicket("a".repeat(47))).toBe(false);
    expect(isTicket(null)).toBe(false);
  });
});

describe("checkPhoto", () => {
  it("accepts a small JPEG", () => {
    expect(checkPhoto(jpeg(20_000))).toBeNull();
  });
  it("refuses a file that is not a JPEG", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]);
    expect(checkPhoto(png)).toBe("not_jpeg");
  });
  it("refuses a JPEG at or over 300 KB", () => {
    expect(MAX_PHOTO_BYTES).toBe(307_200);
    expect(checkPhoto(jpeg(MAX_PHOTO_BYTES + 1))).toBe("too_large");
  });
  it("refuses an empty body", () => {
    expect(checkPhoto(new Uint8Array(0))).toBe("empty");
  });
});
