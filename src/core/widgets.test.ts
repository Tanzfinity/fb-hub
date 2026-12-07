import { describe, expect, it } from "vitest";
import { LISTED_WIDGETS, mergeWidgetSelection, recommendedWidgets } from "./widgets";

const templates = [
  {
    business_type: "restaurant",
    dashboard_widgets: ["action_centre", "todays_checks", "handovers"],
    sort_order: 10,
  },
  {
    business_type: "pub",
    dashboard_widgets: ["action_centre", "todays_checks", "maintenance"],
    sort_order: 40,
  },
  {
    business_type: "other",
    dashboard_widgets: ["action_centre", "todays_checks"],
    sort_order: 100,
  },
];

describe("recommendedWidgets", () => {
  it("always starts with the Action Centre and Getting started", () => {
    expect(recommendedWidgets(["pub"], templates).slice(0, 2)).toEqual([
      "action_centre",
      "getting_started",
    ]);
  });

  it("merges several business types without duplicates, in template order", () => {
    expect(recommendedWidgets(["pub", "restaurant"], templates)).toEqual([
      "action_centre",
      "getting_started",
      "todays_checks",
      "handovers",
      "maintenance",
    ]);
  });

  it("falls back to the 'other' template when no type is chosen", () => {
    expect(recommendedWidgets([], templates)).toEqual([
      "action_centre",
      "getting_started",
      "todays_checks",
    ]);
  });

  it("ignores unknown widget keys", () => {
    const withJunk = [{ business_type: "pub", dashboard_widgets: ["nope"], sort_order: 1 }];
    expect(recommendedWidgets(["pub"], withJunk)).toEqual(["action_centre", "getting_started"]);
  });
});

describe("mergeWidgetSelection", () => {
  it("follows the form for listed cards and keeps every other saved key", () => {
    expect(
      mergeWidgetSelection(
        ["action_centre", "todays_checks", "handovers"],
        ["getting_started"],
        LISTED_WIDGETS,
      ),
    ).toEqual(["action_centre", "getting_started", "todays_checks"]);
  });

  it("always keeps the Action Centre, first", () => {
    expect(mergeWidgetSelection([], [], LISTED_WIDGETS)).toEqual(["action_centre"]);
  });
});
