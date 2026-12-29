import { describe, expect, it } from "vitest";
import { publishButton, reviewWait } from "./publish-state";

const week = { toPublish: 0, published: 12, dirty: false, locked: false };

describe("publishButton", () => {
  it("an empty week never reads as all published: it says what to do first", () => {
    expect(publishButton({ ...week, published: 0 })).toEqual({ label: "publish", wait: "empty" });
  });
  it("a week with nothing new is all published, and needs no reason", () => {
    expect(publishButton(week)).toEqual({ label: "allPublished", wait: null });
  });
  it("can be pressed when there is something to publish", () => {
    expect(publishButton({ ...week, toPublish: 3 })).toEqual({ label: "publish", wait: null });
    expect(publishButton({ ...week, toPublish: 3, published: 0 }).wait).toBeNull();
  });
  it("says that changes are saved first, also for a week not built before", () => {
    expect(publishButton({ ...week, dirty: true })).toEqual({ label: "publish", wait: "dirty" });
    expect(publishButton({ ...week, published: 0, dirty: true }).wait).toBe("dirty");
  });
  it("says that the week is locked, before anything else", () => {
    expect(publishButton({ ...week, toPublish: 2, dirty: true, locked: true }).wait).toBe("locked");
    expect(publishButton({ ...week, locked: true })).toEqual({ label: "allPublished", wait: null });
  });
});

describe("reviewWait", () => {
  const ready = { blocked: false, noOverride: false, missing: false, unticked: false };
  it("names the first thing still to do", () => {
    expect(reviewWait(ready)).toBeNull();
    expect(reviewWait({ ...ready, unticked: true })).toBe("tick");
    expect(reviewWait({ ...ready, missing: true, unticked: true })).toBe("reasons");
    expect(reviewWait({ blocked: true, noOverride: true, missing: true, unticked: true })).toBe(
      "blocked",
    );
  });
  it("leaves it to the warning above when the person may not override", () => {
    expect(reviewWait({ ...ready, noOverride: true, missing: true, unticked: true })).toBeNull();
  });
});
