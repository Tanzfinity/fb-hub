import { getTranslations } from "next-intl/server";
import { PhoneFirstTiles } from "@/components/app-shell/phone-first-page";
import { PhoneNew } from "@/components/app-shell/phone-new";
import { managerTiles } from "@/components/app-shell/phone-tiles-shape";
import { loadMenus } from "@/components/app-shell/workspace-menus";
import { PageHelp } from "@/components/help/page-help";
import type { DashCtx } from "../_dashboard/registry";
import { Checking, WaitForItems } from "../_dashboard/open-items";
import { Count } from "./needs-you";
import { HomePhoneCards } from "./phone-cards";

/** The light from the top right and the 3D tiles: the first thing on a phone's Home. */
export async function PhoneHomeTiles({ ctx }: { ctx: DashCtx }) {
  const [{ base, menus }, t] = await Promise.all([loadMenus(ctx.ws), getTranslations("app.menus")]);
  return (
    <PhoneFirstTiles
      label={t("tiles")}
      tiles={managerTiles(menus, {
        settings: t("settings"),
        allPages: { href: `${base}/more`, label: t("allPages"), icon: "more" },
      })}
    />
  );
}

/** "Today" with help and New beside it, over the cards. */
export async function PhoneHomeCards({ ctx }: { ctx: DashCtx }) {
  const t = await getTranslations("app.home.today");
  return (
    <div className="flex flex-col gap-2 md:hidden">
      <div className="relative flex min-h-11 flex-wrap items-center gap-2">
        <h2 id="phone-today" className="flex-1 text-lg leading-7 font-semibold">
          {t("title")}
        </h2>
        <PageHelp />
        <PhoneNew ws={ctx.ws} />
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
