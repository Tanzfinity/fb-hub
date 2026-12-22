import { describe, expect, it } from "vitest";
import { coverFrom } from "@/core/department-cover";
import type { Workspace } from "@/core/tenancy";
import { eventsWorkspace } from "./access";

const person = (...keys: string[]) => ({ permissions: new Set(keys) }) as unknown as Workspace;
const inEvents = coverFrom({
  rows: [{ kind: "events", location_id: "a", department_absent: false }],
});

describe("eventsWorkspace", () => {
  it("leaves the events team alone at its property and limits it elsewhere", () => {
    const ws = person("events.manage", "events.sheets");
    expect(eventsWorkspace(ws, inEvents, "a")).toEqual({ ws, limited: false });
    const other = eventsWorkspace(ws, inEvents, "b");
    expect(other.limited).toBe(true);
    expect([...other.ws.permissions]).toEqual(["events.view"]);
  });

  it("keeps attaching menus for people who hold that permission in another department", () => {
    const { ws } = eventsWorkspace(
      person("events.manage", "events.menu"),
      coverFrom({ rows: [] }),
      "a",
    );
    expect(ws.permissions.has("events.menu")).toBe(true);
    expect(ws.permissions.has("events.manage")).toBe(false);
  });

  it("does not call viewers and sheet readers limited", () => {
    const none = coverFrom({ rows: [] });
    expect(eventsWorkspace(person("events.view"), none, "a").limited).toBe(false);
    const reader = eventsWorkspace(person(), none, "a");
    expect(reader.limited).toBe(false);
    expect(reader.ws.permissions.size).toBe(0);
  });
});
