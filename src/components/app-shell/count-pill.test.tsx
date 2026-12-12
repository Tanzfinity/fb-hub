import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CountPill, countText } from "./count-pill";

describe("countText", () => {
  it("caps counts above 99", () => {
    expect(countText(1)).toBe("1");
    expect(countText(99)).toBe("99");
    expect(countText(100)).toBe("99+");
    expect(countText(1234)).toBe("99+");
  });
});

describe("CountPill", () => {
  it("is a red pill hidden from screen readers (the link says the count in words)", () => {
    const html = renderToStaticMarkup(<CountPill count={13} />);
    expect(html).toMatch(/^<span aria-hidden="true" class="[^"]*bg-danger-solid[^"]*">13<\/span>$/);
    expect(html).toContain("text-danger-solid-foreground");
  });

  it("shows nothing for no count", () => {
    expect(renderToStaticMarkup(<CountPill count={0} />)).toBe("");
    expect(renderToStaticMarkup(<CountPill />)).toBe("");
  });

  it("is an ink pill on the light page lists (More, Me)", () => {
    const html = renderToStaticMarkup(<CountPill count={4} tone="ink" />);
    expect(html).toContain("bg-ink text-ink-foreground");
    expect(html).not.toContain("bg-danger-solid");
    expect(renderToStaticMarkup(<CountPill count={250} tone="ink" />)).toContain(">99+<");
  });

  it("sits on an icon's corner when asked", () => {
    const html = renderToStaticMarkup(<CountPill count={120} corner className="-top-1 -right-1" />);
    expect(html).toContain("absolute");
    expect(html).toContain("-top-1 -right-1");
    expect(html).toContain(">99+<");
  });

  it("has a grey tone for the sub-menu tabs and a soft red one for late items (Option A)", () => {
    const grey = renderToStaticMarkup(<CountPill count={4} tone="neutral" />);
    expect(grey).toContain("bg-neutral-tint text-foreground");
    expect(grey).not.toContain("danger");
    const late = renderToStaticMarkup(<CountPill count={4} tone="late" />);
    expect(late).toContain("bg-danger-tint text-danger");
    expect(late).not.toContain("bg-danger-solid");
  });
});
