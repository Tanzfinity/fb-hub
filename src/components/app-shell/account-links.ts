import type { NavItem } from "./nav-link";
import type { NavModel } from "./nav-model";

/**
 * The workspace links in the account menu: the same Properties & departments, Settings &
 * permissions and Help as the foot of All pages (each only when permitted), after the person's
 * own page on phones.
 */
export function accountMenuLinks(model: Pick<NavModel, "footer">, me?: NavItem): NavItem[] {
  return me ? [me, ...model.footer] : [...model.footer];
}
