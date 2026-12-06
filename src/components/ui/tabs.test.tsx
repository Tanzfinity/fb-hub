import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";

function render(variant: "segmented" | "underline") {
  return renderToStaticMarkup(
    <Tabs defaultValue="a">
      <TabsList variant={variant} aria-label="Views">
        <TabsTrigger value="a" count={3}>
          First
        </TabsTrigger>
        <TabsTrigger value="b">Second</TabsTrigger>
      </TabsList>
      <TabsContent value="a">Panel A</TabsContent>
      <TabsContent value="b">Panel B</TabsContent>
    </Tabs>,
  );
}

describe("Tabs", () => {
  it("renders tablist, tabs and the linked active panel", () => {
    const html = render("segmented");
    expect(html).toContain('role="tablist"');
    expect(html.match(/role="tab"/g)).toHaveLength(2);
    const active = html.match(/<button[^>]*aria-selected="true"[^>]*>/)?.[0] ?? "";
    expect(active).toContain('data-state="active"');
    const id = active.match(/ id="([^"]+)"/)?.[1];
    expect(id).toBeTruthy();
    const panel = html.match(/<div[^>]*role="tabpanel"[^>]*>/)?.[0] ?? "";
    expect(panel).toContain(`aria-labelledby="${id}"`);
    expect(html).toContain("Panel A");
  });

  it("renders the count chip", () => {
    expect(render("underline")).toContain(">3<");
  });

  it("styles the variants", () => {
    expect(render("underline")).toContain("border-b");
    expect(render("segmented")).toContain("data-[state=active]:bg-tint");
    expect(render("underline")).toContain("shadow-[inset_0_-2px_var(--accent)]");
  });
});
