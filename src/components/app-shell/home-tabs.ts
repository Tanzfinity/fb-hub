import type { NavItem } from "./nav-link";
import type { NavModel } from "./nav-model";

/**
 * Overview and Today as two tabs at the top of the home page (Phase A1, owner 17/12/2026). The
 * same row shows on both pages; nothing shows elsewhere, or for someone without the Today page.
 */
export function homeTabs(model: NavModel, pathname: string): NavItem[] | null {
  const [overview, ...rest] = model.pinned;
  const today = rest.find((i) => i.href === `${overview?.href}/today`);
  if (!overview || !today) return null;
  return pathname === overview.href || pathname === today.href ? [overview, today] : null;
}
