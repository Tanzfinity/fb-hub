import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { afterCodePath } from "./after-code";

describe("where the code page goes afterwards", () => {
  it("is the page asked for", () => {
    for (const p of ["/app/oak/rota?week=1", "/account/security?next=/app", "/admin", "/invite/x"])
      expect(afterCodePath(p)).toBe(p);
  });

  it("is the business's home for a download or data address, which would leave the code page stuck", () => {
    expect(afterCodePath("/app/oak/reports/export?type=x")).toBe("/app/oak");
    expect(afterCodePath("/app/oak/reports/sales/download")).toBe("/app/oak");
    expect(afterCodePath("/app/oak/settings/people/1/requests-export")).toBe("/app/oak");
    expect(afterCodePath("/app/oak/reports/export/")).toBe("/app/oak");
    expect(afterCodePath("/app/oak/reports/%65xport")).toBe("/app/oak");
    expect(afterCodePath("/app/oak/needs")).toBe("/app/oak");
    expect(afterCodePath("/app/oak/tab-counts")).toBe("/app/oak");
    expect(afterCodePath("/api/integrations/webhooks/x/y")).toBe("/app");
    expect(afterCodePath("/verify?next=/verify")).toBe("/app");
    expect(afterCodePath("/app/oak/%E0%A4%A")).toBe("/app/oak/%E0%A4%A");
  });

  it("never leaves the site", () => {
    for (const p of ["//evil.test", "/\\evil.test", "https://evil.test/x", undefined, 7])
      expect(afterCodePath(p)).toBe("/app");
  });

  it("knows every address of a business that is not a page", () => {
    const root = join(process.cwd(), "src/app");
    const routes = readdirSync(join(root, "app"), { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith("route.ts"))
      .map((f) => join(root, "app", f));
    expect(routes.length).toBeGreaterThan(10);
    for (const file of routes) {
      const path = `/${relative(root, file)}`.replace(/\/route\.ts$/, "").replace(/\[\w+\]/g, "x");
      // A route that only sends the browser on to a page is fine to come back to.
      const goesOn = /NextResponse\.redirect|status: 303/.test(readFileSync(file, "utf8"));
      expect(afterCodePath(path), path).toBe(goesOn ? path : "/app/x");
    }
  });
});
