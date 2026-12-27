import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Card } from "@/components/ui/card";
import { contrastRatio } from "@/lib/contrast";
import messages from "@/messages/en-GB.json";

/*
 * What `raised.css` really gives an element that has several classes at once, or a page: the rules
 * are applied in order of strength, as a browser does (27/12/2026, after the rota review).
 */
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/modules/rota/board-actions", () => ({}));

const read = (f: string) =>
  readFileSync(join(process.cwd(), f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

type El = { classes?: string[]; attrs?: Record<string, string>; states?: string[] };
type Mode = "plain" | "dark" | "more" | "forced";
const LOOK: El = { attrs: { "data-look": "sunrise" } };

const split = (text: string, by: RegExp) => {
  const out = [""];
  let depth = 0;
  for (const c of text) {
    if (c === "(" || c === "[") depth++;
    if (c === ")" || c === "]") depth--;
    if (depth === 0 && by.test(c)) out.push("");
    else out[out.length - 1] += c;
  }
  return out.map((s) => s.trim()).filter(Boolean);
};
type Rule = { selector: string; at: string[]; body: string };
const rules: Rule[] = [];
{
  const css = read("src/app/raised.css");
  const open: { prelude: string; from: number }[] = [];
  let start = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === "{") {
      open.push({ prelude: css.slice(start, i).replace(/\s+/g, " ").trim(), from: i + 1 });
      start = i + 1;
    } else if (css[i] === "}") {
      const top = open.pop()!;
      const body = css.slice(top.from, i);
      const at = open.map((o) => o.prelude);
      if (!body.includes("{"))
        for (const selector of split(top.prelude, /,/)) rules.push({ selector, at, body });
      start = i + 1;
    }
  }
}

const TOKEN = /::?[\w-]+(\((?:[^()]|\([^()]*\))*\))?|\.[\w-]+|\[[^\]]+\]|[a-z]+/g;
/** How strong a compound selector is (classes and the like), or null when it does not match. */
function compound(text: string, el: El, root: boolean, dark: boolean): number | null {
  let strength = 0;
  for (const [token, brackets] of text.matchAll(TOKEN)) {
    const inner = brackets ? split(brackets.slice(1, -1), /,/) : [];
    const hits = () => inner.map((s) => compound(s, el, root, dark));
    if (token === ":root") {
      if (!root) return null;
      strength++;
    } else if (token[0] === ".") {
      if (!el.classes?.includes(token.slice(1))) return null;
      strength++;
    } else if (token[0] === "[") {
      const [, name, , value] = /^\[([\w-]+)(="([^"]*)")?\]$/.exec(token)!;
      const own = root && name === "data-theme" ? (dark ? "dark" : "light") : el.attrs?.[name];
      if (own === undefined || (value !== undefined && own !== value)) return null;
      strength++;
    } else if (/^:(is|where)\(/.test(token)) {
      const found = hits().filter((h) => h !== null);
      if (!found.length) return null;
      if (token.startsWith(":is")) strength += Math.max(...found);
    } else if (token.startsWith(":not(")) {
      if (hits().some((h) => h !== null)) return null;
      strength += Math.max(...inner.map((s) => (s.match(TOKEN) ?? []).length));
    } else if (/^:[a-z-]+$/.test(token)) {
      if (!el.states?.includes(token.slice(1))) return null;
      strength++;
    } else return null; // a tag, ::after, :has()
  }
  return strength;
}
const matches = (selector: string, path: El[], dark: boolean) => {
  const wanted = split(selector.replace(/ [>+] /g, " "), / /);
  const go = (w: number, e: number): number | null => {
    if (w < 0) return 0;
    for (let i = e; i >= 0; i--) {
      const own = compound(wanted[w], path[i], i === 0, dark);
      const rest = own === null ? null : go(w - 1, i - 1);
      if (own !== null && rest !== null) return own + rest;
      if (w === wanted.length - 1) return null;
    }
    return null;
  };
  return go(wanted.length - 1, path.length - 1);
};
/** The declarations that win for the last of `path` (its parents first, after the page itself). */
function computed(path: El[], mode: Mode = "plain", suffix = "", width = 1440) {
  const on = (at: string) =>
    at.split(/, (?=\()/).some((q) => {
      if (/prefers-contrast: more/.test(q)) return mode === "more";
      if (/forced-colors: active/.test(q)) return mode === "forced";
      if (/prefers-color-scheme/.test(q)) return false;
      const max = /max-width: ([\d.]+)rem/.exec(q);
      return max ? width <= Number(max[1]) * 16 : true;
    });
  const won: Record<string, { value: string; rank: number }> = {};
  for (const r of rules) {
    if (!r.at.every(on) || r.selector.endsWith("::after") !== (suffix === "::after")) continue;
    const rank = matches(r.selector.replace(/::after$/, ""), [{}, ...path], mode === "dark");
    if (rank === null) continue;
    for (const [, name, value] of r.body.matchAll(/([\w-]+)\s*:\s*([^;]+);/g))
      if (!won[name] || rank >= won[name].rank)
        won[name] = { value: value.replace(/\s+/g, " ").trim(), rank };
  }
  return Object.fromEntries(Object.entries(won).map(([k, v]) => [k, v.value]));
}
const shift = (...states: string[]) => [
  LOOK,
  { classes: ["block-3d", "block-cell", "dept-violet", ...states.map((s) => `block-3d-${s}`)] },
];

describe("two states at once on a shift", () => {
  it.each(["changed", "unsaved", "lit"])("a draft keeps its dashes with a ring (%s)", (ring) => {
    const c = computed(shift("draft", ring));
    expect(c.outline).toBe("2px dashed var(--block-dash)");
    expect(c["box-shadow"]).toBe("0 0 0 2.5px var(--block-ring)");
    expect(c.background).toBe("var(--block-band)");
  });

  it.each(["more", "forced"] as const)("every state has its own lines (%s)", (mode) => {
    const states = [[], ["draft"], ["changed"], ["unsaved"], ["lit"]].concat(
      ["changed", "unsaved", "lit"].map((s) => ["draft", s]),
    );
    // Only the kind and width of a line count: forced colours paint them all in one colour.
    const looks = states.map((s) => {
      const line = (v = "none") => v.replace(/ (var\(.*\)|#\w+)$/, "");
      const inside = computed(shift(...s), mode, "::after");
      expect(computed(shift(...s), mode)["box-shadow"]).toBe("none");
      return `${line(computed(shift(...s), mode).outline)} / ${line(inside.border)}`;
    });
    expect(new Set(looks).size, looks.join("\n")).toBe(states.length);
    for (const [i, s] of states.entries())
      if (s[0] === "draft") expect(looks[i]).toContain("dashed");
  });
});

describe("the same faults, looked for elsewhere", () => {
  it("a draft has no solid line under its dashes in forced colours", () => {
    // Forced colours paint a see-through border solid; a system colour is kept as it is.
    for (const s of [["draft"], ["draft", "changed"], ["draft", "unsaved"], ["draft", "lit"]])
      expect(computed(shift(...s), "forced")["border-color"]).toBe("Canvas");
    expect(computed(shift(), "forced")["border-color"]).not.toBe("Canvas");
  });

  it.each(["more", "forced"] as const)(
    "a clash in the spa diary has a second line (%s)",
    (mode) => {
      for (const tone of ["tone-booked", "tone-confirmed", "dept-green", "tone-completed"]) {
        const booking = (...more: string[]) => [
          LOOK,
          { classes: ["block-3d", "block-3d-inset", tone, ...more] },
        ];
        expect(computed(booking("block-3d-clash"), mode).outline).toBe("2px solid");
        expect(computed(booking(), mode).outline).toBeUndefined();
      }
    },
  );
});

describe("the ⋯ menu over a shift", () => {
  const globals = read("src/app/globals.css");
  const token = (start: string, name: string) => {
    const from = globals.indexOf(start);
    return new RegExp(`${name}: (#[0-9a-f]{6})`).exec(globals.slice(from))![1];
  };
  const wrap = [LOOK, { classes: ["cell-dots"] }];
  const button = (...states: string[]) => [...wrap, { classes: ["rota-icon-btn"], states }];

  it.each([
    ["plain", ':root:has([data-look="sunrise"]) {'],
    ["dark", ':root[data-theme="dark"]:has([data-look="sunrise"]) {'],
  ] as const)(
    "has dots on a square of the page's colour, whatever is under it (%s)",
    (mode, at) => {
      for (const states of [[], ["hover"], ["focus-visible"]]) {
        const dots = computed([...button(...states), { classes: ["cell-dots-face"] }], mode);
        expect(dots.background).toBe("var(--surface)");
        expect(dots.color).toBe("var(--foreground)");
        // The button itself stays clear, so the time under it is not covered.
        expect(computed(button(...states), mode).background).toBe("none");
      }
      expect(
        contrastRatio(token(at, "--foreground"), token(at, "--surface")),
      ).toBeGreaterThanOrEqual(3);
    },
  );

  it("is whole on a touch screen, not see-through", () => {
    const touch = rules.filter((r) => r.at.includes("@media (pointer: coarse)"));
    expect(touch.map((r) => `${r.selector} ${r.body.trim()}`).join()).toMatch(
      /\.cell-dots \.rota-icon-btn opacity: 1/,
    );
  });

  it("keeps its 24 px and its corner, and has the square only over something", async () => {
    const { CellMenu } = await import("@/modules/rota/components/cell-menu");
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
        <CellMenu
          variant="dots"
          membershipId="p1"
          name="Sam"
          date="2026-12-21"
          dateLabel="Mon"
          hasShifts
          dayOff={false}
          onLeave={false}
          isSelf={false}
          leaveTypes={[]}
          departments={[]}
          defaultDepartment={null}
          requireDepartment={false}
          onDraft={() => {}}
          onRecordLeave={() => {}}
        />
      </NextIntlClientProvider>,
    );
    expect(html).toMatch(/<button[^>]*class="[^"]*\bsize-6\b/);
    expect(html).toMatch(/<span[^>]*class="[^"]*\bcell-dots-face\b[^>]*>⋯/);
    expect(read("src/modules/rota/components/rota-board.tsx")).toContain(
      '<div className="cell-dots absolute right-0.5 bottom-0.5">{menu("dots")}</div>',
    );
  });
});

describe("training and warning marks together", () => {
  it.each([1440, 1360, 1200, 1024, 768])("leave the time clear at %s px", (width) => {
    const cell = { classes: ["block-3d", "block-cell"] };
    const mark = { classes: ["block-mark"], states: ["pair"] };
    const c = computed([LOOK, cell, mark], "plain", "", width);
    const pair = rules.filter(
      (r) =>
        /block-mark:has\(\+ \.block-mark\)|:has\(\.block-mark \+ \.block-mark\)/.test(r.selector) &&
        r.at.some((a) => width <= Number(/max-width: ([\d.]+)rem/.exec(a)?.[1] ?? 0) * 16),
    );
    // In the corner, above the words: 5 px or less into a block whose words begin at 11 px.
    expect(pair.length).toBeGreaterThan(0);
    const decl = { ...c };
    for (const r of pair)
      for (const [, k, v] of r.body.matchAll(/([\w-]+)\s*:\s*([^;]+);/g)) decl[k] = v.trim();
    const px = (v: string) => Number(/^(-?[\d.]+)px$/.exec(v)![1]);
    const edge = Number(/0 0 0 (\d+)px #ffffff/.exec(decl["box-shadow"])![1]);
    expect(decl.position).toBe("absolute");
    expect(px(decl.top) + px(decl.height) + edge).toBeLessThanOrEqual(6);
  });
});

describe("where the soft 3D shows", () => {
  const card = { attrs: { "data-raised": "plain" } };
  const raised = (path: El[]) => /0 6px 0 0/.test(computed(path)["box-shadow"] ?? "");

  it("only in the workspace and on the account pages, whichever stylesheets are loaded", () => {
    expect(raised([LOOK, card])).toBe(true);
    // Sign-in, onboarding, legal, guest links and the rest have this one, or none.
    expect(raised([{ attrs: { "data-look": "sunrise-colours" } }, card])).toBe(false);
    expect(raised([card])).toBe(false);
    // Not one rule may reach a page without the marker; the page's own variables do no harm.
    for (const r of rules)
      if (!/^:root[^ ]*$/.test(r.selector))
        expect(r.selector).toContain(':where([data-look="sunrise"]) ');
  });

  it.each([
    "src/app/app/[orgSlug]/layout.tsx",
    "src/app/account/security/page.tsx",
    "src/app/account/terms/page.tsx",
  ])("%s has the marker and brings the styles itself", (file) => {
    expect(read(file)).toContain('data-look="sunrise"');
    expect(read(file)).toContain('import "@/app/raised.css";');
  });
});

describe("a card with a coloured line", () => {
  it("clocked in keeps its green line when raised", () => {
    const html = renderToStaticMarkup(<Card line="success">x</Card>);
    expect(html).toContain('data-line="success"');
    expect(html).toContain("border-success/40"); // phones
    const c = computed([LOOK, { attrs: { "data-raised": "plain", "data-line": "success" } }]);
    expect(c["border-color"]).toBe("color-mix(in srgb, var(--success) 40%, transparent)");
    expect(c["box-shadow"]).toMatch(/0 6px 0 0/);
    expect(read("src/components/staff-home/staff-cards.tsx")).toContain(
      '<Card line={state.state === "out" ? undefined : "success"}>',
    );
  });
});

it("a bar lying down keeps its dark edge to a quarter of its height, 5 px at most", () => {
  const row = /\[data-bar3d="row"\]::after \{([^}]*)\}/.exec(read("src/app/raised.css"));
  expect(row![1].match(/calc\(100% - min\(5px, 25%\)\)/g)).toHaveLength(2);
});
