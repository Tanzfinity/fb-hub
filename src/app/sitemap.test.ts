import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/site-origin", () => ({ siteOrigin: async () => "https://hub.example" }));
const { default: sitemap } = await import("./sitemap");
const { default: robots, PRIVATE_PATHS } = await import("./robots");

const paths = (await sitemap()).map((e) => new URL(e.url).pathname);
const blocked = (path: string) => PRIVATE_PATHS.some((p) => path === p || path.startsWith(`${p}/`));

describe("what search engines are shown", () => {
  it("lists public pages only", () => {
    expect(paths).toContain("/");
    expect(paths.length).toBeGreaterThan(50);
    expect(paths.filter(blocked)).toEqual([]);
    expect(paths.filter((p) => /^\/(book|enquire|embed)\b/.test(p))).toEqual([]);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it("points to the sitemap and closes the private areas", async () => {
    const r = await robots();
    expect(r.sitemap).toBe("https://hub.example/sitemap.xml");
    expect(r.rules).toMatchObject({ allow: "/", disallow: PRIVATE_PATHS });
  });

  // A new page is public or private on purpose: it must be in one list or the other.
  it("every top-level page is listed, closed or marked noindex", () => {
    const app = join(process.cwd(), "src/app");
    const known = new Set(paths.map((p) => p.split("/")[1]));
    const open = ["sign-in", "sign-up", "forgot-password"]; // public, but not worth finding
    const found = readdirSync(app, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .flatMap((d) =>
        d.name.startsWith("(")
          ? readdirSync(join(app, d.name), { withFileTypes: true })
              .filter((x) => x.isDirectory())
              .map((x) => ({ name: x.name, dir: join(app, d.name, x.name) }))
          : [{ name: d.name, dir: join(app, d.name) }],
      );
    const noindex = (dir: string): boolean =>
      readdirSync(dir, { recursive: true })
        .map(String)
        .filter((f) => f.endsWith("page.tsx"))
        .every(
          (f) =>
            existsSync(join(dir, f)) && readFileSync(join(dir, f), "utf8").includes("index: false"),
        );
    for (const { name, dir } of found) {
      if (known.has(name) || blocked(`/${name}`) || open.includes(name)) continue;
      expect(noindex(dir), name).toBe(true);
    }
  });
});
