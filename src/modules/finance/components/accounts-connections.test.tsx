// Settings → Integrations: who sees the box of the accounting software.
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import type { Workspace } from "@/core/tenancy";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("../link-actions", () => ({
  startLink: vi.fn(),
  chooseLink: vi.fn(),
  checkLink: vi.fn(),
  endLink: vi.fn(),
  switchLinks: vi.fn(),
}));
const loadLinks = vi.hoisted(() => vi.fn());
vi.mock("../link-load", () => ({ loadLinks }));
vi.mock("@/core/tenancy", () => ({
  can: (ws: { permissions: Set<string> }, p: string) => ws.permissions.has(p),
}));
const { AccountsConnections } = await import("./accounts-connections");
const html = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      {node}
    </NextIntlClientProvider>,
  );

const ws = (aal: string, modules: string[] = []) =>
  ({
    organisation: { slug: "oak" },
    user: { aal },
    permissions: new Set(["finance.manage", "integrations.manage"]),
    enabledModules: new Set(modules),
  }) as unknown as Workspace;
const box = async (w: Workspace, connected: boolean) =>
  html(await AccountsConnections({ ws: w, mfa: <p>MFA-PROMPT</p>, connected }));

beforeEach(() => loadLinks.mockReset());

describe("with Finance off and before two-step sign-in", () => {
  it("nothing is shown to a business that never connected anything", async () => {
    expect(await box(ws("aal1"), false)).toBe("");
  });
  it("asks for the second step when there is a connection, and names nothing", async () => {
    const page = await box(ws("aal1"), true);
    expect(page).toContain("MFA-PROMPT");
    expect(loadLinks).not.toHaveBeenCalled();
  });
});
