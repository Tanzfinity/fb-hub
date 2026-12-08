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

  it("has a solid critical tone and a draft tone", () => {
    expect(renderToStaticMarkup(<Badge tone="critical">Critical</Badge>)).toContain(
      "bg-danger-solid",
    );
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

describe("StatusBadge", () => {
  it.each([
    ["done", "bg-success-tint"],
    ["onTime", "bg-success-tint"],
    ["dueSoon", "bg-warning-tint"],
    ["overdue", "bg-danger-tint"],
    ["critical", "bg-danger-solid"],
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

  it("has a rounded-md root", () => {
    expect(renderToStaticMarkup(<Alert>x</Alert>)).toContain("rounded-md");
  });
});

describe("EmptyState", () => {
  it("renders the icon in a round tinted circle, hidden from assistive tech", () => {
    const html = renderToStaticMarkup(<EmptyState icon={Bell} title="Nothing" body="Later" />);
    expect(html).toContain("rounded-full");
    expect(html).toContain("bg-tint");
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(html).toContain("Nothing");
  });
});
