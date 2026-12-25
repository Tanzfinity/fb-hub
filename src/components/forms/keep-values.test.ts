import { describe, expect, it, vi } from "vitest";
import { clearPasswords, makeResetGuard } from "./keep-values";

function fakeEvent() {
  return { preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() };
}

describe("makeResetGuard", () => {
  it("cancels React's reset after a refused submit, so typed values stay", () => {
    const guard = makeResetGuard();
    guard.keepNext();
    const e = fakeEvent();
    guard.onReset(e);
    expect(e.preventDefault).toHaveBeenCalled();
    expect(e.stopImmediatePropagation).toHaveBeenCalled();
  });

  it("lets the reset through after a successful submit", () => {
    const guard = makeResetGuard();
    const e = fakeEvent();
    guard.onReset(e);
    expect(e.preventDefault).not.toHaveBeenCalled();
  });

  it("guards one reset only", () => {
    const guard = makeResetGuard();
    guard.keepNext();
    guard.onReset(fakeEvent());
    const e = fakeEvent();
    guard.onReset(e);
    expect(e.preventDefault).not.toHaveBeenCalled();
  });

  it("a new submit clears a guard that was never used", () => {
    const guard = makeResetGuard();
    guard.keepNext();
    guard.clear();
    const e = fakeEvent();
    guard.onReset(e);
    expect(e.preventDefault).not.toHaveBeenCalled();
  });
});

describe("clearPasswords", () => {
  it("empties password fields only", () => {
    const fields = [
      { type: "password", value: "secret" },
      { type: "text", value: "Ana" },
    ];
    clearPasswords(fields);
    expect(fields.map((f) => f.value)).toEqual(["", "Ana"]);
  });
});
