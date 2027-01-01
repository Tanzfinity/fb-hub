import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { MenuCard, type MenuItem } from "./menu-card";
import { MenuSection, sheetMenuState } from "./menu-section";

vi.mock("@/components/forms/use-keep", () => ({
  useKeep: () => (call: () => unknown) => call(),
}));
vi.mock("../actions", () => ({ menuLink: vi.fn(), addMenu: vi.fn(), withdrawMenu: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn() }));

const NOTE =
  "This menu is for information. Allergen information comes from the kitchen's allergen records.";
const labels = {
  title: "Menu",
  open: "Open menu",
  openError: "err",
  version: "version 2",
  withdrawn: "Menu withdrawn",
  note: NOTE,
};
const snapMenu = { id: "m2", version: 2, file_name: "Autumn.pdf" };

describe("issued sheet menu", () => {
  it("shows nothing when the sheet has no menu", () => {
    const state = sheetMenuState(null, null);
    expect(renderToStaticMarkup(<MenuSection orgSlug="o" state={state} labels={labels} />)).toBe(
      "",
    );
    expect(sheetMenuState(undefined, null).kind).toBe("none");
  });
  it("a reader who can see the version gets the file name, a link button and the note", () => {
    const state = sheetMenuState(snapMenu, { id: "m2", withdrawn_at: null });
    const html = renderToStaticMarkup(<MenuSection orgSlug="o" state={state} labels={labels} />);
    expect(html).toContain("Autumn.pdf");
    expect(html).toContain("Open menu");
    expect(html).not.toContain("Menu withdrawn");
    expect(html).toContain("allergen records");
  });
  it("a reader who cannot see the version (withdrawn) gets 'Menu withdrawn', no link", () => {
    const state = sheetMenuState(snapMenu, null);
    expect(state.kind).toBe("gone");
    const html = renderToStaticMarkup(<MenuSection orgSlug="o" state={state} labels={labels} />);
    expect(html).toContain("Menu withdrawn");
    expect(html).not.toContain("Open menu");
    expect(html).not.toContain("Autumn.pdf");
  });
  it("someone who can see withdrawn versions still gets a link, marked withdrawn", () => {
    const state = sheetMenuState(snapMenu, { id: "m2", withdrawn_at: "2026-12-05T10:00:00Z" });
    const html = renderToStaticMarkup(<MenuSection orgSlug="o" state={state} labels={labels} />);
    expect(html).toContain("Open menu");
    expect(html).toContain("Menu withdrawn");
  });
});

const item = (over: Partial<MenuItem>): MenuItem => ({
  id: "m1",
  version: 1,
  file_name: "Menu.pdf",
  size_bytes: 2048,
  uploaded_by: "u1",
  uploaded_label: "Head Chef",
  withdrawn_at: null,
  ...over,
});

function card(props: Partial<React.ComponentProps<typeof MenuCard>>) {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages}>
      <MenuCard
        orgSlug="o"
        orgId="org"
        eventId="e"
        userId="u1"
        menus={[item({})]}
        canAttach={false}
        canWithdrawAny={false}
        closed={false}
        failed={false}
        {...props}
      />
    </NextIntlClientProvider>,
  );
}

describe("menu card", () => {
  it("view-only people can open the menu but not upload or withdraw", () => {
    const html = card({});
    expect(html).toContain("Open menu");
    expect(html).not.toContain('type="file"');
    expect(html).not.toContain("Withdraw");
    expect(html).toContain(NOTE.replace("'", "&#x27;"));
  });
  it("menu holders see upload; they can withdraw only their own version", () => {
    expect(card({ canAttach: true })).toContain('type="file"');
    expect(card({ canAttach: true })).toContain(">Withdraw<");
    expect(card({ canAttach: true, userId: "u2" })).not.toContain(">Withdraw<");
    expect(card({ canAttach: true, canWithdrawAny: true, userId: "u2" })).toContain(">Withdraw<");
  });
  it("a closed event cannot be changed", () => {
    const html = card({ canAttach: true, closed: true });
    expect(html).not.toContain('type="file"');
    expect(html).not.toContain(">Withdraw<");
  });
  it("lists withdrawn versions under older versions, marked withdrawn", () => {
    const html = card({
      canAttach: true,
      menus: [item({ id: "m2", version: 2 }), item({ withdrawn_at: "2026-12-05T10:00:00Z" })],
    });
    expect(html).toContain("Older versions (1)");
    expect(html).toContain("Withdrawn");
    // Older versions sit in a closed <details> disclosure under its summary.
    expect(html).toMatch(/<details[^>]*>\s*<summary[^>]*>Older versions \(1\)<\/summary>/);
    expect(html).not.toMatch(/<details[^>]*\sopen/);
  });
  it("gives each version's buttons their own accessible name, starting with the visible text", () => {
    const html = card({
      canAttach: true,
      canWithdrawAny: true,
      menus: [item({ id: "m2", version: 2 }), item({})],
    });
    expect(html).toContain('aria-label="Open menu, version 2"');
    expect(html).toContain('aria-label="Open menu, version 1"');
    expect(html).toContain('aria-label="Withdraw version 2"');
    expect(html).toContain('aria-label="Withdraw version 1"');
  });
  it("offers no upload once the event holds 20 versions, and says why", () => {
    const menus = Array.from({ length: 20 }, (_, i) =>
      item({
        id: `m${i + 1}`,
        version: i + 1,
        withdrawn_at: i < 19 ? "2026-12-05T10:00:00Z" : null,
      }),
    );
    const html = card({ canAttach: true, menus });
    expect(html).not.toContain('type="file"');
    expect(html).toContain("This event has 20 menu versions, the most it can hold");
    expect(card({ canAttach: true, menus: menus.slice(0, 19) })).toContain('type="file"');
  });
});

describe("issued sheet menu in print", () => {
  it("prints the file name, version and allergen note, but not the Open button", () => {
    const state = sheetMenuState(snapMenu, { id: "m2", withdrawn_at: null });
    const html = renderToStaticMarkup(<MenuSection orgSlug="o" state={state} labels={labels} />);
    const section = html.match(/<section[^>]*>/)?.[0] ?? "";
    expect(section).not.toContain("print:hidden");
    expect(html).toMatch(/<span class="print:hidden"><span[^>]*><button/);
    expect(html).toContain("version 2");
  });
});

describe("withdraw focus targets", () => {
  it("gives each Withdraw button its version's id, so focus can return to it", () => {
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
        <MenuCard
          orgSlug="o"
          orgId="org"
          eventId="e1"
          userId="u1"
          menus={[
            {
              id: "m1",
              version: 1,
              file_name: "Menu.pdf",
              size_bytes: 100,
              uploaded_by: "u1",
              uploaded_label: "Sam",
              withdrawn_at: null,
            } satisfies MenuItem,
          ]}
          failed={false}
          canAttach
          canWithdrawAny
          closed={false}
        />
      </NextIntlClientProvider>,
    );
    expect(html).toContain('data-withdraw-id="m1"');
  });
});
