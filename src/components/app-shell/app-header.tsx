import type { ReactNode } from "react";
import { HeaderMenuProvider } from "./header-menu";
import { MenuBar } from "./menu-panel";

/**
 * The computer header (from 768 px; design 2026-12-23, section 4), two rows: the logo, property,
 * search, New, My work, Manager Assistant and the person's name; then the menus in plain words.
 */
export function AppHeader({
  logo,
  property,
  search,
  newMenu,
  work,
  assistant,
  account,
  ...menu
}: {
  logo: ReactNode;
  property: ReactNode;
  search: ReactNode;
  newMenu: ReactNode;
  /** My work with its red number. */
  work: ReactNode;
  /** Only for people who may open Manager Assistant. */
  assistant?: ReactNode;
  account: ReactNode;
} & Omit<Parameters<typeof MenuBar>[0], "aside" | "initialOpen">) {
  return (
    <HeaderMenuProvider>
      <header
        data-top-header
        className="bg-header text-header-foreground border-border relative z-30 hidden border-b px-4 sm:px-8 md:block print:hidden"
      >
        <div className="flex h-16 items-center gap-3">
          <div className="shrink-0">{logo}</div>
          <div className="min-w-0 shrink-0">{property}</div>
          <div className="flex min-w-0 flex-1 max-lg:justify-end">{search}</div>
          <div className="flex shrink-0 items-center gap-1 lg:gap-2">
            {newMenu}
            {work}
            {assistant ? <div className="max-lg:hidden">{assistant}</div> : null}
            {account}
          </div>
        </div>
        <MenuBar {...menu} aside={assistant} />
      </header>
    </HeaderMenuProvider>
  );
}
