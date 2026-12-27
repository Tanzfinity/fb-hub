import { getTranslations } from "next-intl/server";
import { NewMenu } from "@/components/app-shell/new-menu";
import { newItemsFor, type NewItemKey } from "@/components/app-shell/new-menu-items";
import { PhoneTiles } from "@/components/app-shell/phone-tiles";
import { managerTiles } from "@/components/app-shell/phone-tiles-shape";
import { loadMenus } from "@/components/app-shell/workspace-menus";
import { PageHelp } from "@/components/help/page-help";
import { can } from "@/core/tenancy";
import type { DashCtx } from "../_dashboard/registry";
import { Checking, WaitForItems } from "../_dashboard/open-items";
import { Count } from "./needs-you";
import { HomePhoneCards } from "./phone-cards";

/** Content lines up with the first page's header: 24 px from the edge, 16 px up to 400 px wide. */
export const PHONE_SIDE = "min-[401px]:max-sm:px-2";

/** The light from the top right and the 3D tiles: the first thing on a phone's Home. */
export async function PhoneHomeTiles({ ctx }: { ctx: DashCtx }) {
  const [{ base, menus }, t] = await Promise.all([loadMenus(ctx.ws), getTranslations("app.menus")]);
  return (
    <div className={`${PHONE_SIDE} pt-2 md:hidden`}>
      <div
        aria-hidden
        className="phone-glow phone-glow-below absolute -inset-x-4 -top-4 -z-10 h-[410px] sm:-inset-x-8"
      />
      <PhoneTiles
        label={t("tiles")}
        tiles={managerTiles(menus, {
          settings: t("settings"),
          allPages: { href: `${base}/more`, label: t("allPages"), icon: "more" },
        })}
      />
    </div>
  );
}

/** "Today" with help and New beside it, over the cards. */
export async function PhoneHomeCards({ ctx }: { ctx: DashCtx }) {
  const { ws } = ctx;
  const [{ base, scope }, t] = await Promise.all([loadMenus(ws), getTranslations("app")]);
  return (
    <div className="flex flex-col gap-2 md:hidden">
      <div className="relative flex min-h-11 flex-wrap items-center gap-2">
        <h2 id="phone-today" className="flex-1 text-lg leading-7 font-semibold">
          {t("home.today.title")}
        </h2>
        <PageHelp />
        <NewMenu
          compact
          items={newItemsFor({
            modules: ws.enabledModules,
            can: (p) => can(ws, p),
            base,
            scope,
          })}
          labels={{
            button: t("newMenu.button"),
            heading: t("newMenu.heading"),
            items: t.raw("newMenu.items") as Record<NewItemKey, string>,
          }}
        />
      </div>
      <p role="status" className="sr-only">
        <WaitForItems ctx={ctx} fallback={<Checking />}>
          <Count ctx={ctx} />
        </WaitForItems>
      </p>
      <HomePhoneCards ctx={ctx} />
    </div>
  );
}
