import { describe, expect, it } from "vitest";
import { assigneeStatuses, isOpen, isOwnPhotoPath } from "./constants";

describe("maintenance constants", () => {
  it("treats reported, assigned and waiting as open", () => {
    expect(isOpen("reported")).toBe(true);
    expect(isOpen("waiting")).toBe(true);
    expect(isOpen("fixed")).toBe(false);
    expect(isOpen("cancelled")).toBe(false);
  });

  it("lets the person assigned move only open jobs, never cancel", () => {
    expect(assigneeStatuses("assigned")).toEqual(["assigned", "waiting", "fixed"]);
    expect(assigneeStatuses("fixed")).toEqual([]);
    expect(assigneeStatuses("assigned")).not.toContain("cancelled");
  });

  it("accepts photos only in the reporter's own folder", () => {
    const org = "11111111-1111-1111-1111-111111111111";
    const user = "22222222-2222-2222-2222-222222222222";
    const file = "33333333-3333-3333-3333-333333333333.jpg";
    expect(isOwnPhotoPath(`${org}/${user}/${file}`, org, user)).toBe(true);
    expect(isOwnPhotoPath(`${org}/someone-else/${file}`, org, user)).toBe(false);
    expect(isOwnPhotoPath(`${org}/${user}/../x.jpg`, org, user)).toBe(false);
  });
});
