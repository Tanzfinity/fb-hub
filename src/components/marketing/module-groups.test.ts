import { describe, expect, it } from "vitest";

import messages from "@/messages/en-GB.json";

import { MODULE_GROUPS } from "./module-groups";

describe("MODULE_GROUPS", () => {
  it("puts every module in exactly one group, 20 in total", () => {
    const all = MODULE_GROUPS.flatMap((g) => g.modules);
    expect(all).toHaveLength(20);
    expect(new Set(all).size).toBe(20);
    expect(new Set(all)).toEqual(new Set(Object.keys(messages.marketing.modules.items)));
  });

  it("has a label for every group", () => {
    for (const g of MODULE_GROUPS) {
      expect(messages.marketing.modules.groups[g.id]).toBeTruthy();
    }
    expect(messages.marketing.modules.kicker).toBe("Twenty modules, five jobs");
  });
});
