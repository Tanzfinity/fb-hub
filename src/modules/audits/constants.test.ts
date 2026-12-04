import { describe, expect, it } from "vitest";
import { EXAMPLE_TEMPLATES, groupBySection, isOwnPhotoPath, scoreAudit } from "./constants";

describe("scoreAudit", () => {
  it("scores passes over passes plus fails, by weight, leaving out N/A", () => {
    const s = scoreAudit(
      [
        { result: "pass", weight: 3, critical: false },
        { result: "fail", weight: 1, critical: false },
        { result: "na", weight: 5, critical: false },
      ],
      70,
    );
    expect(s).toMatchObject({
      possible: 4,
      scored: 3,
      pct: 75,
      passed: true,
      criticalFailed: false,
    });
  });

  it("fails the audit when a critical point fails, whatever the score", () => {
    const s = scoreAudit(
      [
        { result: "pass", weight: 10, critical: false },
        { result: "fail", weight: 1, critical: true },
      ],
      50,
    );
    expect(s.pct).toBe(90.91);
    expect(s.criticalFailed).toBe(true);
    expect(s.passed).toBe(false);
  });

  it("has no score when every point is N/A", () => {
    const s = scoreAudit([{ result: "na", weight: 2, critical: true }], 0);
    expect(s.pct).toBeNull();
    expect(s.passed).toBe(false);
  });

  it("passes exactly at the pass mark", () => {
    const s = scoreAudit(
      [
        { result: "pass", weight: 4, critical: false },
        { result: "fail", weight: 1, critical: false },
      ],
      80,
    );
    expect(s.pct).toBe(80);
    expect(s.passed).toBe(true);
  });
});

describe("groupBySection", () => {
  it("keeps the written order and starts a new group when the section changes", () => {
    const groups = groupBySection([
      { section: "A", id: 1 },
      { section: "A", id: 2 },
      { section: "B", id: 3 },
      { section: "A", id: 4 },
    ]);
    expect(groups.map((g) => [g.section, g.items.map((i) => i.id)])).toEqual([
      ["A", [1, 2]],
      ["B", [3]],
      ["A", [4]],
    ]);
  });
});

describe("isOwnPhotoPath", () => {
  const org = "11111111-1111-1111-1111-111111111111";
  const user = "22222222-2222-2222-2222-222222222222";
  const file = "33333333-3333-3333-3333-333333333333.jpg";
  it("accepts a photo in the person's own folder", () => {
    expect(isOwnPhotoPath(`${org}/${user}/${file}`, org, user)).toBe(true);
  });
  it("refuses other folders and odd names", () => {
    expect(isOwnPhotoPath(`${org}/other/${file}`, org, user)).toBe(false);
    expect(isOwnPhotoPath(`${org}/${user}/../x.jpg`, org, user)).toBe(false);
    expect(isOwnPhotoPath(`${org}/${user}/${file}.png`, org, user)).toBe(false);
  });
});

describe("example templates", () => {
  it("fit the limits the database checks", () => {
    for (const ex of Object.values(EXAMPLE_TEMPLATES)) {
      expect(ex.questions.length).toBeGreaterThan(0);
      for (const q of ex.questions) {
        expect(q.section.length).toBeLessThanOrEqual(80);
        expect(q.label.length).toBeGreaterThanOrEqual(2);
        expect(q.label.length).toBeLessThanOrEqual(300);
        expect(q.weight).toBeGreaterThanOrEqual(1);
        expect(q.weight).toBeLessThanOrEqual(10);
      }
    }
  });
});
