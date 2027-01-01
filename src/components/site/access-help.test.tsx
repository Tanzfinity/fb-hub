import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ForbiddenError, isRefusal, type PermissionKey } from "@/core/permissions";
import { MODULE_KEYS, type ModuleKey } from "@/core/modules";
import { accessHelp } from "@/core/access-help";
import messages from "@/messages/en-GB.json";
import { AccessHelpProvider } from "./access-help";
import { ErrorMessage } from "./error-message";
import { NotFoundMessage } from "./not-found-message";

let pathname = "/app/x";
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ refresh: () => {}, prefetch: () => {} }),
}));

const all = new Set<ModuleKey>(MODULE_KEYS);
const show = (node: React.ReactNode, permissions: PermissionKey[], on: Set<ModuleKey> = all) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages}>
      <AccessHelpProvider
        help={accessHelp({
          organisation: { slug: "x" },
          permissions: new Set(permissions),
          enabledModules: on,
          orgModules: on,
          grantedModules: all,
        })}
        moduleNames={messages.moduleNames}
      >
        {node}
      </AccessHelpProvider>
    </NextIntlClientProvider>,
  );
const refused = (key: PermissionKey, permissions: PermissionKey[]) =>
  show(<ErrorMessage error={new ForbiddenError(key)} reset={() => {}} />, permissions);

describe("a refused page", () => {
  it("never sends whoever manages roles to 'your manager'", () => {
    const html = refused("stock.manage", ["roles.manage"]);
    expect(html).not.toContain("ask your manager");
    expect(html).toContain('href="/app/x/settings/roles"');
  });

  it("tells an owner the true reason for allergen records", () => {
    const html = refused("allergens.approve", ["roles.manage", "allergens.assign", "people.view"]);
    expect(html).toContain("Head Chef");
    expect(html).toContain('href="/app/x/settings/people"');
  });

  it("asks anyone else to see their manager, with no link to settings", () => {
    for (const key of ["stock.manage", "allergens.manage"] as const) {
      const html = refused(key, []);
      expect(html).toContain("ask your manager");
      expect(html).not.toContain("/settings/");
    }
  });

  it("is an answer and not a fault, whichever kind", () => {
    expect(isRefusal(new ForbiddenError("stock.manage").digest)).toBe(true);
    expect(isRefusal(new ForbiddenError("allergens.manage").digest)).toBe(true);
    expect(isRefusal("123")).toBe(false);
    expect(isRefusal(undefined)).toBe(false);
  });
});

describe("a page that is not found", () => {
  const noStock = new Set([...all].filter((m) => m !== "stock"));

  it("names a module that is off to whoever can switch it on", () => {
    pathname = "/app/x/stock/items/1";
    const html = show(<NotFoundMessage />, ["modules.manage"], noStock);
    expect(html).toContain(`${messages.moduleNames.stock} is switched off`);
    expect(html).toContain('href="/app/x/settings/modules"');
  });

  it("is the plain page for anyone else, and for every missing record", () => {
    pathname = "/app/x/stock/items/1";
    for (const html of [
      show(<NotFoundMessage />, [], noStock),
      show(<NotFoundMessage />, ["modules.manage", "roles.manage"]),
    ]) {
      expect(html).toContain(messages.errors.notFoundTitle);
      expect(html).not.toContain("/settings/");
    }
  });
});

describe("the Assistant's settings", () => {
  it("name no technical model anywhere in the messages", () => {
    expect(JSON.stringify(messages)).not.toMatch(/claude-|\b(haiku|sonnet|opus)\b/i);
    expect(Object.keys(messages.assistant.settings.answers)).toEqual(["small", "mid", "top"]);
  });
});
