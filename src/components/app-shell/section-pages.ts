import type { PermissionKey } from "@/core/permissions";
import type { SectionPages } from "./nav-model";

/**
 * The pages inside Food safety and Stock, written once: the tabs on those pages (section-tabs.tsx)
 * and, on a staff phone, the one row above them (app-shell.tsx). `word` is under
 * `app.sectionTabs`. Every page checks access again. Pure.
 */
type Can = (p: PermissionKey) => boolean;
export type SectionPage = { path: string; word: SectionWord };
type SectionWord =
  | "fsTemperatures"
  | "fsCleaning"
  | "fsDeliveries"
  | "fsHaccp"
  | "fsSuppliers"
  | "fsEquipment"
  | "fsRecords"
  | "stItems"
  | "stWaste"
  | "stDeliveries"
  | "stStocktakes"
  | "stOrder"
  | "stSuppliers";

/** Temperatures, cleaning and deliveries, then HACCP and suppliers, then set-up and records for managers. */
export function foodSafetyPages(can: Can): SectionPage[] {
  const manage = can("food_safety.manage");
  return [
    { path: "/food-safety", word: "fsTemperatures" },
    { path: "/food-safety/cleaning", word: "fsCleaning" },
    { path: "/food-safety/deliveries", word: "fsDeliveries" },
    ...(manage || can("food_safety.record")
      ? ([
          { path: "/food-safety/haccp", word: "fsHaccp" },
          { path: "/food-safety/suppliers", word: "fsSuppliers" },
        ] as const)
      : []),
    ...(manage
      ? ([
          { path: "/food-safety/equipment", word: "fsEquipment" },
          { path: "/food-safety/records", word: "fsRecords" },
        ] as const)
      : []),
  ];
}

/** Levels, waste, deliveries and stocktakes, then the order list and suppliers for managers. */
export function stockPages(can: Can): SectionPage[] {
  return [
    { path: "/stock", word: "stItems" },
    { path: "/stock/waste", word: "stWaste" },
    { path: "/stock/deliveries", word: "stDeliveries" },
    { path: "/stock/stocktakes", word: "stStocktakes" },
    ...(can("stock.manage")
      ? ([
          { path: "/stock/order", word: "stOrder" },
          { path: "/stock/suppliers", word: "stSuppliers" },
        ] as const)
      : []),
  ];
}

/** The sections whose own row of tabs a staff phone does not show: the row above the page has them. */
export function staffPhoneSections(
  base: string,
  can: Can,
  t: (word: SectionWord) => string,
): SectionPages[] {
  return [foodSafetyPages(can), stockPages(can)].map((pages) => ({
    href: base + pages[0].path,
    pages: pages.map((p) => ({ href: base + p.path, label: t(p.word) })),
  }));
}
