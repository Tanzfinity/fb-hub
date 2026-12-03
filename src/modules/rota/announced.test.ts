import { describe, expect, it } from "vitest";
import { asAnnounced } from "./announced";

describe("asAnnounced", () => {
  const row = {
    id: "s1",
    membership_id: "bob",
    starts_at: "2026-12-08T10:00:00+00:00",
    ends_at: "2026-12-08T18:00:00+00:00",
    role_label: "Bar",
    changed_since_publish: true,
    published_version: {
      membership_id: "ann",
      starts_at: "2026-12-08T09:00:00+00:00",
      ends_at: "2026-12-08T17:00:00+00:00",
      role_label: "Chef",
    },
  };
  it("shows the version people were told about until changes are published", () => {
    expect(asAnnounced(row)).toMatchObject({
      id: "s1",
      membership_id: "ann",
      starts_at: "2026-12-08T09:00:00.000Z",
      role_label: "Chef",
    });
  });
  it("leaves unchanged shifts alone", () => {
    const same = { ...row, changed_since_publish: false };
    expect(asAnnounced(same)).toBe(same);
    expect(asAnnounced(same).membership_id).toBe("bob");
  });
});
