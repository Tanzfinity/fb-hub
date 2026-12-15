import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TriangleAlert } from "lucide-react";
import { NoticeButton } from "./notice-button";

describe("NoticeButton", () => {
  const html = renderToStaticMarkup(
    <NoticeButton icon={TriangleAlert} label="5 warnings" tone="danger">
      <p>Look for the warning marks on the rota.</p>
    </NoticeButton>,
  );

  it("is a small disclosure: the label in the summary, the full text in the panel", () => {
    expect(html).toMatch(/^<details/);
    expect(html).toMatch(/<summary[^>]*>[\s\S]*5 warnings[\s\S]*<\/summary>/);
    expect(html).toContain("Look for the warning marks on the rota.");
  });

  it("has a 44px tap target on phones and is compact from 640px", () => {
    expect(html).toContain("min-h-11");
    expect(html).toContain("sm:min-h-8");
  });

  it("takes its colour from the tone", () => {
    expect(html).toContain("text-danger");
    const info = renderToStaticMarkup(
      <NoticeButton icon={TriangleAlert} label="Practice" tone="warning">
        x
      </NoticeButton>,
    );
    expect(info).toContain("text-warning");
  });

  it("is not a client component, so the server rota page can pass it an icon", () => {
    // A "use client" file cannot take a component (a function) as a prop from a server
    // page: the rota page crashed with "Functions cannot be passed directly to Client
    // Components". MoreMenu inside it is the client part.
    const source = readFileSync(new URL("./notice-button.tsx", import.meta.url), "utf8");
    expect(source).not.toMatch(/^\s*["']use client["']/);
  });
});
