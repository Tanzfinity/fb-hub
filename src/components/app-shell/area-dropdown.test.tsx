import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AreaDropdown } from "./area-dropdown";
import { headerAreas, type HeaderAreaKey } from "./header-areas";
import { HEADER_LABELS } from "./test-header-labels";
import { NAV_FIXTURES, buildNavFixture } from "./test-nav-model";

const model = buildNavFixture(NAV_FIXTURES["(a) everything on, owner"]);
const people = headerAreas(model, HEADER_LABELS.names as Record<HeaderAreaKey, string>).find(
  (a) => a.key === "people",
)!;
const render = (needsYou: Parameters<typeof AreaDropdown>[0]["needsYou"]) =>
  renderToStaticMarkup(
    <AreaDropdown area={people} labels={HEADER_LABELS} needsYou={needsYou} onRetry={() => {}} />,
  );

describe("AreaDropdown", () => {
  it("is a labelled dialog in the area's colour", () => {
    const markup = render({ status: "loading" });
    expect(markup).toContain('role="dialog"');
    expect(markup).toContain('aria-label="People &amp; Pay pages"');
    expect(markup).toContain("area-people");
    expect(markup).not.toContain('role="menu"');
  });

  it("lists the area's pages with icon, bold name and grey line", () => {
    const markup = render({ status: "loading" });
    for (const p of people.pages) expect(markup).toContain(`href="${p.href}"`);
    expect(markup).toContain("Plan and publish shifts");
    expect(markup).toContain("font-bold");
    expect(markup).toContain("text-muted-foreground");
  });

  it("urgent Needs you items use the alert colour; others do not", () => {
    const markup = render({
      status: "ready",
      items: [
        { title: "Leave request", detail: "Due today", href: "/app/x/approvals", urgent: true },
        { title: "Swap", detail: "Next week", href: "/app/x/requests", urgent: false },
      ],
    });
    const urgent = markup.match(/<a[^>]*href="\/app\/x\/approvals"[\s\S]*?<\/a>/)?.[0] ?? "";
    expect(urgent).toContain("text-danger");
    const calm = markup.match(/<a[^>]*href="\/app\/x\/requests"[\s\S]*?<\/a>/)?.[0] ?? "";
    expect(calm).not.toContain("text-danger");
  });

  it("says when nothing needs you, and offers a retry on failure", () => {
    expect(render({ status: "ready", items: [] })).toContain("Nothing needs you here right now.");
    const failed = render({ status: "error" });
    expect(failed).toContain("This didn&#x27;t load.");
    expect(failed).toContain("Try again");
  });

  it("ends with the Open dashboard button", () => {
    const markup = render({ status: "loading" });
    expect(markup).toContain(`href="${people.home.href}"`);
    expect(markup).toContain("Open People &amp; Pay dashboard");
  });
});
