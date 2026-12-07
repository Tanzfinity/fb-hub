import { describe, expect, it } from "vitest";
import {
  checksLeft,
  firstUnchecked,
  largestKind,
  outOfRange,
  overdue,
  publishState,
  stockHeroShown,
  cappedTotal,
  unreadBriefings,
  urgentCount,
  allLoaded,
  firstToRead,
  urgentFigure,
  queueFigures,
} from "./hero-figures";

describe("checksLeft", () => {
  it("is the checklists not yet completed today", () => {
    expect(checksLeft({ done: 3, total: 8, problem: 2 })).toBe(5);
    expect(checksLeft({ done: 0, total: 0, problem: 0 })).toBe(0);
  });
});

describe("largestKind", () => {
  it("names the kind with the most items, the first listed on a tie", () => {
    expect(largestKind({ sops: 1, leave: 6, swaps: 6 })).toEqual({ kind: "leave", count: 6 });
  });
  it("is null when nothing is waiting", () => {
    expect(largestKind({ sops: 0, leave: 0 })).toBeNull();
  });
});

describe("firstUnchecked", () => {
  const equipment = [{ id: "a" }, { id: "b" }, { id: "c" }];
  it("counts equipment with no reading today and finds the first one", () => {
    expect(firstUnchecked(equipment, new Set(["a"]))).toEqual({ count: 2, firstId: "b" });
  });
  it("is zero with no first id when everything has a reading", () => {
    expect(firstUnchecked(equipment, new Set(["a", "b", "c"]))).toEqual({
      count: 0,
      firstId: null,
    });
  });
});

describe("outOfRange", () => {
  it("counts readings outside the limits", () => {
    expect(outOfRange([{ in_range: true }, { in_range: false }, { in_range: false }])).toBe(2);
    expect(outOfRange([])).toBe(0);
  });
});

describe("overdue", () => {
  const today = "2026-12-07";
  it("keeps active rows due before today, in order (the row badges' rule)", () => {
    const rows = [
      { id: "a", due: "2026-12-06", active: true },
      { id: "b", due: "2026-12-07", active: true },
      { id: "c", due: "2026-12-01", active: false },
      { id: "d", due: null, active: true },
      { id: "e", due: "2026-11-30", active: true },
    ];
    expect(overdue(rows, today, (r) => r).map((r) => r.id)).toEqual(["a", "e"]);
  });
});

describe("publishState", () => {
  it("counts new, changed and removed shifts as changes to publish", () => {
    expect(publishState({ drafts: 2, changed: 1, removed: 1, published: 9 })).toEqual({
      state: "changes",
      count: 4,
    });
  });
  it("says the week is published when nothing is left and something was published", () => {
    expect(publishState({ drafts: 0, changed: 0, removed: 0, published: 9 })).toEqual({
      state: "published",
      count: 0,
    });
  });
  it("says the week is empty when it has no shifts at all", () => {
    expect(publishState({ drafts: 0, changed: 0, removed: 0, published: 0 })).toEqual({
      state: "empty",
      count: 0,
    });
  });
});

describe("stockHeroShown", () => {
  it("shows the low-stock figure only for live items that loaded", () => {
    expect(stockHeroShown({ archived: false, failed: false })).toBe(true);
    // Archived items are not stock on hand, and a failed load would read as "nothing is low".
    expect(stockHeroShown({ archived: true, failed: false })).toBe(false);
    expect(stockHeroShown({ archived: false, failed: true })).toBe(false);
  });
});

describe("cappedTotal", () => {
  it("adds the kinds up, with a plus when any list stopped at its limit", () => {
    expect(cappedTotal({ leave: 3, swaps: 2 }, { leave: 50, swaps: 50 })).toBe(5);
    expect(cappedTotal({ leave: 50, swaps: 2 }, { leave: 50, swaps: 50 })).toBe("52+");
    expect(cappedTotal({ leave: 0, swaps: 0 }, { leave: 50, swaps: 50 })).toBe(0);
  });
});

describe("unreadBriefings", () => {
  const b = (id: string, requires_ack = true) => ({ id, requires_ack });
  it("is zero with no briefings", () => {
    expect(unreadBriefings([], new Set())).toEqual([]);
  });
  it("keeps the briefings that need confirming and are not read, in page order", () => {
    const list = [b("a"), b("b"), b("c"), b("d")];
    expect(unreadBriefings(list, new Set(["b"])).map((x) => x.id)).toEqual(["a", "c", "d"]);
  });
  it("is empty when every briefing is read", () => {
    expect(unreadBriefings([b("a"), b("b")], new Set(["a", "b"]))).toEqual([]);
  });
  it("ignores briefings that do not need confirming", () => {
    expect(unreadBriefings([b("a", false), b("b")], new Set()).map((x) => x.id)).toEqual(["b"]);
  });
});

describe("urgentCount", () => {
  it("counts urgent items only", () => {
    expect(urgentCount([])).toBe(0);
    expect(
      urgentCount([{ severity: "urgent" }, { severity: "important" }, { severity: "urgent" }]),
    ).toBe(2);
    expect(urgentCount([{ severity: "normal" }])).toBe(0);
  });
});

describe("unreadBriefings: the person's own briefings", () => {
  it("leaves out briefings the person published (they cannot confirm their own)", () => {
    const list = [
      { id: "a", requires_ack: true, published_by: "me" },
      { id: "b", requires_ack: true, published_by: "boss" },
    ];
    expect(unreadBriefings(list, new Set(), "me").map((x) => x.id)).toEqual(["b"]);
  });
});

describe("allLoaded", () => {
  it("is true only when every read came back without an error", () => {
    expect(allLoaded([{ error: null }, { error: null }])).toBe(true);
    expect(allLoaded([{ error: null }, { error: { message: "x" } }])).toBe(false);
    expect(allLoaded([])).toBe(true);
  });
});

describe("firstToRead", () => {
  const b = (id: string, briefing_date: string) => ({ id, briefing_date });
  const today = "2026-12-07";
  it("picks today's briefing before earlier and upcoming ones", () => {
    const list = [
      b("next-week", "2026-12-14"),
      b("tomorrow", "2026-12-08"),
      b("today", today),
      b("yesterday", "2026-12-06"),
    ];
    expect(firstToRead(list, today)?.id).toBe("today");
  });
  it("then the most recent earlier one", () => {
    const list = [
      b("tomorrow", "2026-12-08"),
      b("yesterday", "2026-12-06"),
      b("last-week", "2026-11-30"),
    ];
    expect(firstToRead(list, today)?.id).toBe("yesterday");
  });
  it("then the soonest upcoming one", () => {
    const list = [b("next-week", "2026-12-14"), b("tomorrow", "2026-12-08")];
    expect(firstToRead(list, today)?.id).toBe("tomorrow");
  });
  it("is null when there is nothing to read", () => {
    expect(firstToRead([], today)).toBeNull();
  });
});

describe("urgentFigure", () => {
  const items = (n: number, urgent: number) =>
    Array.from({ length: n }, (_, i) => ({ severity: i < urgent ? "urgent" : "normal" }));
  it("is the urgent count below the list's limit", () => {
    expect(urgentFigure(items(10, 3), 50)).toBe(3);
  });
  it("reads N+ when the list is at its limit, as more may be urgent", () => {
    expect(urgentFigure(items(50, 12), 50)).toBe("12+");
  });
});

describe("queueFigures", () => {
  const items = [
    { id: "a", sev: 2 },
    { id: "b", sev: 1 },
    { id: "c", sev: 1 },
  ];
  it("counts every item and the urgent ones, and finds the first urgent in list order", () => {
    const f = queueFigures(items, (i) => i.sev === 1);
    expect(f.count).toBe(3);
    expect(f.urgent).toBe(2);
    expect(f.firstUrgent?.id).toBe("b");
    expect(f.first?.id).toBe("a");
  });
  it("is empty and has no links for an empty list", () => {
    expect(queueFigures([], () => true)).toEqual({
      count: 0,
      urgent: 0,
      first: null,
      firstUrgent: null,
    });
  });
  it("has no first urgent when nothing is urgent", () => {
    expect(queueFigures(items, () => false).firstUrgent).toBeNull();
  });
});
