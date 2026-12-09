import { describe, expect, it } from "vitest";
import { safeReturnTo } from "./return-to";

const base = "/app/oak-inn";

describe("safeReturnTo", () => {
  it("accepts a plain path inside this workspace", () => {
    const room = "/app/oak-inn/housekeeping/rooms/2b1c0e7a-5d1f-4c1e-9a7b-0f3e2d1c4b5a";
    expect(safeReturnTo(room, base)).toBe(room);
  });

  it.each([
    ["empty", ""],
    ["the workspace root itself", "/app/oak-inn"],
    ["another workspace", "/app/other-inn/housekeeping"],
    ["a workspace whose slug starts the same", "/app/oak-inn-2/housekeeping"],
    ["a protocol-relative URL", "//evil.example/app/oak-inn/x"],
    ["an absolute URL", "https://evil.example/app/oak-inn/x"],
    ["a scheme inside the path", "/app/oak-inn/javascript:alert(1)"],
    ["dot segments", "/app/oak-inn/../../evil"],
    ["a single dot segment", "/app/oak-inn/./housekeeping"],
    ["a query string", "/app/oak-inn/housekeeping?next=//evil.example"],
    ["a fragment", "/app/oak-inn/housekeeping#x"],
    ["a backslash", "/app/oak-inn/\\evil.example"],
    ["a double slash inside", "/app/oak-inn//evil.example"],
    ["an encoded slash", "/app/oak-inn/%2F%2Fevil.example"],
    ["a trailing slash", "/app/oak-inn/housekeeping/"],
  ])("refuses %s", (_, value) => {
    expect(safeReturnTo(value, base)).toBeNull();
  });
});
