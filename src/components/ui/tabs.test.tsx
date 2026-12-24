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

function listOf(v: "segmented" | "underline") {
  return render(v).match(/<div[^>]*role="tablist"[^>]*>/)?.[0] ?? "";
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

  it("renders the count chip with a readable separator", () => {
    const html = render("underline");
    expect(html).toContain('<span class="sr-only"> (</span>3<span class="sr-only">)</span>');
  });

  it("scrolls inside the list and uses the global focus ring", () => {
    for (const v of ["segmented", "underline"] as const) {
      const list = listOf(v);
      expect(list).toContain("max-w-full");
      expect(list).toContain("overflow-x-auto");
    }
    expect(listOf("segmented")).toContain("p-1");
    expect(listOf("underline")).not.toContain("p-1");
    expect(render("underline")).toContain("focus-visible:outline-offset-[-3px]");
    expect(render("segmented")).not.toContain("outline-ring");
  });

  it("styles the variants", () => {
    expect(render("underline")).toContain("border-b");
    expect(listOf("segmented")).toContain("rounded-(--radius-pick)");
    // Option A (owner, 12/12/2026): the selected pill is navy (3:1+ against the track by itself,
    // so no ring); blue is kept for the main button, never turquoise.
    expect(render("segmented")).toContain("data-[state=active]:bg-ink");
    expect(render("segmented")).toContain("data-[state=active]:text-ink-foreground");
    expect(render("segmented")).not.toContain("bg-accent");
    // Navy only on the selected pill, never on the whole track.
    expect(render("segmented")).not.toMatch(/[\s"]bg-ink/);
    expect(render("segmented")).toMatch(/min-h-11 .*sm:min-h-9/);
    expect(render("underline")).toContain("shadow-[inset_0_-3px_var(--primary)]");
  });
});
