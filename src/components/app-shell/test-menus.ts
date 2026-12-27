import messages from "@/messages/en-GB.json";
import { buildMenus, settingsLinks } from "./menu-map";
import { navItemsFor, shapeNav } from "./nav-model";
import { ALL_MODULES, GROUP_LABELS } from "./test-nav-model";

/** The word for a key under `app.menus`, from the messages file. */
export const menuWord = (key: string) =>
  key
    .split(".")
    .reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], messages.app.menus) as string;

const base = "/app/x";
const modules = new Set<string>([
  ...ALL_MODULES,
  "housekeeping",
  "spa",
  "hr_pay",
  "pms",
  "regulatory_intelligence",
  "finance",
]);
const gate = { modules, can: () => true, workforceReports: true };

/** An owner's menus with everything on, at `/app/x`. */
export const OWNER_MODEL = shapeNav(
  navItemsFor({
    base,
    modules,
    can: () => true,
    frontline: false,
    approver: true,
    seeSettings: true,
    departments: true,
    regulatory: true,
    t: (k) => k,
  }),
  GROUP_LABELS,
);
export const OWNER_MENUS = buildMenus({
  base,
  model: OWNER_MODEL,
  gate,
  scope: null,
  t: menuWord,
});
export const OWNER_SETTINGS = settingsLinks({
  base,
  model: OWNER_MODEL,
  gate,
  label: menuWord("integrations"),
});
