import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import type { Workspace } from "@/core/tenancy";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as "assistant" }),
}));

const { ModeBanner } = await import("./mode-banner");

const ws = (perms: string[]) =>
  ({
    organisation: { id: "o", slug: "oak", name: "Oak" },
    permissions: new Set(perms),
  }) as unknown as Workspace;

const render = async (mode: "practice" | "live", perms: string[] = []) =>
  renderToStaticMarkup(await ModeBanner({ ws: ws(perms), mode }));

describe("ModeBanner", () => {
  it("names practice mode as a tint pill, says what it means and links the AI notice", async () => {
    const html = await render("practice");
    expect(html).toMatch(/<span class="[^"]*bg-tint[^"]*">Practice mode<\/span>/);
    expect(html).toContain("without any AI service");
    expect(html).toContain('href="/legal/ai-assistant-notice"');
    expect(html).not.toContain("/assistant/settings");
  });

  it("links managers in practice mode to the assistant settings", async () => {
    const html = await render("practice", ["assistant.manage"]);
    expect(html).toContain('href="/app/oak/assistant/settings"');
  });

  it("says when AI answers are on, with the notice link and no settings link", async () => {
    const html = await render("live", ["assistant.manage"]);
    expect(html).toContain(">AI answers are on</span>");
    expect(html).toContain('href="/legal/ai-assistant-notice"');
    expect(html).not.toContain("/assistant/settings");
  });

  it("sits inside the assistant surface as a quiet note, not a boxed alert", async () => {
    expect(await render("practice")).not.toContain('role="status"');
  });
});
