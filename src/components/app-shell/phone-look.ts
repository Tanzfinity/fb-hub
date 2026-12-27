import { menuPagesOf, type Menu } from "./menu-map";
import type { NavItem } from "./nav-link";
import { pageIcon, settingsIcon, type PhoneIconKey } from "./phone-icon-map";

/** How a page looks as a picture row of the phone: its 3D symbol and one line under its name. */
export type PhoneLook = { icon: PhoneIconKey; line?: string };

const last = (href: string) => href.slice(href.lastIndexOf("/") + 1);

/** The pages outside the menus. */
const OUTSIDE: Record<string, PhoneIconKey> = {
  inbox: "tasks",
  actions: "bell",
  approvals: "operations",
  notifications: "bell",
  assistant: "help",
  more: "allpages",
};

/** The line under each page's name, only for pages the person has. `raw` reads `app.menus`. */
export function phoneLines(
  menus: readonly Menu[],
  settings: readonly NavItem[],
  raw: (key: string) => unknown,
): Record<string, string> {
  const pages = raw("lines") as Record<string, string>;
  const own = raw("settingsLines") as Record<string, string>;
  return Object.fromEntries([
    ...menus
      .flatMap(menuPagesOf)
      .flatMap((p) => (p.page && pages[p.page] ? [[p.page, pages[p.page]]] : [])),
    ...settings.flatMap((s) => (own[last(s.href)] ? [[s.href, own[last(s.href)]]] : [])),
  ]);
}

/** The look of every page of the person's, by its address. */
export function phoneLooks(input: {
  menus: readonly Menu[];
  settings: readonly NavItem[];
  pages: readonly NavItem[];
  raw: (key: string) => unknown;
}): Record<string, PhoneLook> {
  const { menus, settings, pages, raw } = input;
  const lines = phoneLines(menus, settings, raw);
  return Object.fromEntries([
    ...pages.map((p) => [p.href, { icon: OUTSIDE[last(p.href)] ?? "sun" }]),
    // A page inside another (Bills in Cash and bills) takes that page's symbol.
    ...menus.flatMap((m) =>
      menuPagesOf(m).flatMap((p) => {
        const icon = pageIcon(p.page, m.key);
        return [
          ...(p.inside ?? []).map((q) => [q.href, { icon }]),
          [p.href, { icon, line: p.page && lines[p.page] }],
        ];
      }),
    ),
    ...settings.map((s) => [s.href, { icon: settingsIcon(s.href), line: lines[s.href] }]),
  ]);
}
