import { renderToStaticMarkup } from "react-dom/server";
import { Bell } from "lucide-react";
import { describe, expect, it } from "vitest";
import { Alert, Badge, EmptyState, StatusBadge } from "./feedback";

describe("Badge", () => {
  it("is a pill with a border and tone text", () => {
    const html = renderToStaticMarkup(<Badge tone="danger">Late</Badge>);
    expect(html).toContain("rounded-full");
    expect(html).toMatch(/(^|\s|")border(\s|")/);
    expect(html).toContain("text-danger");
  });

  it("has a soft red critical tone (Option A) and a draft tone", () => {
    const critical = renderToStaticMarkup(<Badge tone="critical">Critical</Badge>);
    expect(critical).toContain("bg-danger-tint");
    expect(critical).toContain("text-danger");
    expect(critical).not.toContain("bg-danger-solid");
    expect(renderToStaticMarkup(<Badge tone="draft">Draft</Badge>)).toContain("bg-neutral-tint");
  });

  it.each([
    ["success", "bg-success-tint", "text-success"],
    ["warning", "bg-warning-tint", "text-warning"],
    ["danger", "bg-danger-tint", "text-danger"],
    ["neutral", "bg-neutral-tint", "text-neutral-foreground"],
  ] as const)("gives the %s pill the board tint and text pair, with its word", (tone, bg, fg) => {
    const html = renderToStaticMarkup(<Badge tone={tone}>Word</Badge>);
    const cls = html.match(/class="([^"]*)"/)?.[1].split(" ") ?? [];
    expect(cls).toContain(bg);
    expect(cls).toContain(fg);
    expect(cls).toContain("rounded-full");
    expect(html).toContain(">Word<");
  });

  it.each([
    "neutral",
    "success",
    "warning",
    "danger",
    "info",
    "leave",
    "accent",
    "critical",
    "draft",
  ] as const)("renders %s children", (tone) => {
    expect(renderToStaticMarkup(<Badge tone={tone}>Label</Badge>)).toContain("Label");
  });
});

describe("Badge on the public site (.brand-navy)", () => {
  // .brand-navy does not define the board tint tokens, so it keeps the f510f9e look.
  it.each([
    ["neutral", ["border-border", "bg-surface-muted", "text-muted-foreground"]],
    ["draft", ["border-border", "bg-surface-muted", "text-muted-foreground"]],
    ["success", ["border-success/28", "bg-success/8"]],
    ["warning", ["border-warning/28", "bg-warning/8"]],
    ["danger", ["border-danger/28", "bg-danger/8"]],
  ] as const)("keeps the %s pill as before", (tone, classes) => {
    const cls =
      renderToStaticMarkup(<Badge tone={tone}>Word</Badge>)
        .match(/class="([^"]*)"/)?.[1]
        .split(" ") ?? [];
    for (const c of classes) expect(cls).toContain(`[.brand-navy_&amp;]:${c}`);
  });
});

describe("StatusBadge", () => {
  it.each([
    ["done", "bg-success-tint"],
    ["onTime", "bg-success-tint"],
    ["dueSoon", "bg-warning-tint"],
    ["overdue", "bg-danger-tint"],
    ["critical", "bg-danger-tint"],
    ["draft", "bg-neutral-tint"],
  ] as const)("shows the word and the %s colour", (status, cls) => {
    const html = renderToStaticMarkup(<StatusBadge status={status} label="Word" />);
    expect(html).toContain("Word");
    expect(html).toContain(cls);
    expect(html).toContain("rounded-full");
  });
});

describe("Alert", () => {
  it("keeps live regions", () => {
    expect(renderToStaticMarkup(<Alert tone="danger">x</Alert>)).toContain('role="alert"');
    expect(renderToStaticMarkup(<Alert>x</Alert>)).toContain('role="status"');
    expect(
      renderToStaticMarkup(
        <Alert tone="danger" live={false}>
          x
        </Alert>,
      ),
    ).not.toContain("role=");
  });

  it("has the boards' 14px corners", () => {
    expect(renderToStaticMarkup(<Alert>x</Alert>)).toContain("rounded-[14px]");
  });
});

describe("EmptyState", () => {
  it("renders the icon in a tinted rounded square, hidden from assistive tech", () => {
    const html = renderToStaticMarkup(<EmptyState icon={Bell} title="Nothing" body="Later" />);
    expect(html).toContain("rounded-[10px]");
    expect(html).toContain("bg-neutral-tint");
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(html).toContain("Nothing");
  });
});
