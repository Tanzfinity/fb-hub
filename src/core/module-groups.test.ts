import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { groupModules, MODULE_GROUPS } from "./module-groups";

const keys = Object.keys(messages.moduleNames).map((key) => ({ key }));

describe("groupModules", () => {
  it("puts every module under one menu's name, in the menus' order", () => {
    const groups = groupModules(keys);
    expect(groups.flatMap((g) => g.modules.map((m) => m.key)).sort()).toEqual(
      keys.map((k) => k.key).sort(),
    );
    const menus = Object.keys(messages.app.menus.names);
    expect(groups.map((g) => g.group)).toEqual([...menus, "everywhere"]);
  });

  it("files the modules where their pages are", () => {
    const at = (key: string) => groupModules([{ key }])[0].group;
    expect(at("finance")).toBe("finance");
    expect(at("stock")).toBe("fnb");
    expect(at("allergens")).toBe("fnb");
    expect(at("pms")).toBe("rooms");
    expect(at("time_attendance")).toBe("people");
    expect(at("regulatory_intelligence")).toBe("safety");
    expect(at("assistant")).toBe("everywhere");
  });

  it("leaves out empty groups, keeps the order given and never loses a new module", () => {
    expect(
      groupModules([{ key: "tasks" }, { key: "brand_new" }, { key: "daily_operations" }]),
    ).toEqual([
      { group: "operations", modules: [{ key: "tasks" }, { key: "daily_operations" }] },
      { group: "everywhere", modules: [{ key: "brand_new" }] },
    ]);
  });

  it("names no module that does not exist", () => {
    for (const key of Object.keys(MODULE_GROUPS)) expect(messages.moduleNames).toHaveProperty(key);
  });
});
