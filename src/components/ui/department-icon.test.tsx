import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DepartmentIcon, departmentIcon } from "./department-icon";

describe("department icons", () => {
  it.each([
    ["bar", "glass"],
    ["events", "calendar"],
    ["housekeeping", "spray"],
    ["kitchen", "pot"],
    ["maintenance", "spanner"],
    ["reception", "bell"],
    ["foh", "plate"],
    ["management", "people"],
    ["other", "people"],
    ["constructor", "people"],
    ["__proto__", "people"],
    ["", "people"],
  ])("%s has %s", (kind, icon) => {
    expect(departmentIcon(kind, false)).toBe(icon);
  });

  it("a spa is known by its setting, whatever its kind", () => {
    expect(departmentIcon("other", true)).toBe("flower");
    expect(departmentIcon("kitchen", true)).toBe("flower");
    expect(departmentIcon("spa", false)).toBe("people");
    expect(departmentIcon("Spa", false)).toBe("people");
  });

  it("is a picture beside a name, so it says nothing itself", () => {
    const html = renderToStaticMarkup(<DepartmentIcon kind="bar" spa={false} className="size-4" />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("size-4");
    expect(html).toContain('stroke="currentColor"');
    expect(html).not.toMatch(/<title|undefined/);
  });
});
