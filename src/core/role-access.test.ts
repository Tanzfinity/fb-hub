import { describe, expect, it } from "vitest";
import { copiedPermissions, mayTick, roleAccess } from "./role-access";

const role = (id: string, key = id, is_system = false) => ({
  id,
  key,
  is_system,
  archived_at: null as string | null,
});
const OWNER = role("o", "owner", true);
const roles = [OWNER, role("money"), role("cook")];
const perms = new Map([
  ["o", ["roles.manage", "finance.view", "finance.wage_totals", "billing.manage"]],
  ["money", ["finance.view", "finance.wage_totals"]],
  ["cook", ["finance.view"]],
]);
const of = (held: string[], list = roles) =>
  Object.fromEntries(
    roleAccess(list, perms, new Set(held)).map((r) => [
      r.id,
      [r.holdsAll, r.assignable, r.mayGiveOwnerOnly],
    ]),
  );

describe("who may give a role that shows wage totals", () => {
  it("only somebody who holds everything the owner role holds", () => {
    expect(of(perms.get("o")!)).toEqual({
      o: [true, true, true],
      money: [true, true, true],
      cook: [true, true, true],
    });
    // Holding the permission itself is not enough to pass it on.
    expect(of(["roles.manage", "finance.view", "finance.wage_totals"])).toEqual({
      o: [false, false, false],
      money: [true, false, false],
      cook: [true, true, false],
    });
  });
  it("a role called owner that isn't the standard one gives nothing", () => {
    expect(of(["finance.view", "finance.wage_totals"], [role("money", "owner")]).money).toEqual([
      true,
      false,
      false,
    ]);
  });
  it("an archived role is given to nobody", () => {
    expect(of(["finance.view"], [{ ...role("cook"), archived_at: "2026-01-01" }]).cook[1]).toBe(
      false,
    );
  });
});

it("a new role that starts from another one never brings wage totals along unseen", () => {
  expect(
    copiedPermissions(
      ["finance.view", "finance.wage_totals", "pay.manage", "made.up"],
      new Set(["finance.view", "finance.wage_totals"]),
    ),
  ).toEqual(["finance.view"]);
});

it("somebody who holds wage totals can take them off a role, but only full owner access can give them", () => {
  const may = (granted: string[], held: string[], owner = false) =>
    mayTick(
      "finance.wage_totals",
      { permissionKeys: granted, mayGiveOwnerOnly: owner },
      new Set(held),
    );
  expect(may(["finance.wage_totals"], ["finance.wage_totals"])).toBe(true);
  expect(may([], ["finance.wage_totals"])).toBe(false);
  expect(may([], ["finance.wage_totals"], true)).toBe(true);
  expect(may(["finance.wage_totals"], [])).toBe(false);
  expect(
    mayTick(
      "finance.view",
      { permissionKeys: [], mayGiveOwnerOnly: false },
      new Set(["finance.view"]),
    ),
  ).toBe(true);
});
