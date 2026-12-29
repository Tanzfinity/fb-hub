import { Suspense } from "react";
import { cookies } from "next/headers";
import { getTranslations } from "next-intl/server";
import { NeedsFromPage } from "@/components/app-shell/needs-from-page";
import {
  HEADER_BACKGROUND_COOKIE,
  HEADER_BACKGROUNDS,
} from "@/components/brand/header-backgrounds";
import { BackupDevicePrompt } from "@/components/mfa/backup-device-prompt";
import { Alert, Skeleton } from "@/components/ui/feedback";
import { CustomiseBoard, CustomiseEditor } from "@/components/workspace/customise-board";
import { cardNames, customiseLabels } from "@/components/workspace/customise-labels";
import { editableLayout } from "@/core/workspace-customise";
import { getPreference, getTemplate, layoutFor } from "@/core/workspace-prefs";
import { cn } from "@/lib/utils";
import { BackgroundPicker, type BackgroundPickerLabels } from "../_dashboard/background-picker";
import { loadHeaderBackground } from "../_dashboard/header-background";
import { showsPropertyWideNote, SKELETON } from "../_dashboard/layout";
import { GettingStarted } from "../_dashboard/more-for-today";
import { DASHBOARD_CARDS, type DashCtx } from "../_dashboard/registry";
import { HomeBand } from "./band";
import {
  bandOf,
  HOME_DEFAULT_WIDE,
  HOME_SURFACE,
  homeDoc,
  isTodayCard,
  REPLACED_CARDS,
  TODAY_CARDS,
} from "./cards";
import { NeedsYou, SECTION, SECTION_TITLE } from "./needs-you";
import { PHONE_SIDE } from "@/components/app-shell/phone-first-page";
import { PhoneHomeCards, PhoneHomeTiles } from "./phone-home";
import { TODAY_BOXES, TodayBox } from "./today";

/**
 * Home for managers (owner's picture, design 2026-12-23, section 5): the band, Needs you, Today.
 * The band and Needs you always stay. Under Today a person can move or hide Plan, On shift and
 * Jobs by area, and add any card of the old Overview. The old arrangement ("dashboard") is never
 * read or changed. A phone (owner's pictures, 27/12/2026) has 3D tiles in place of the band and
 * three cards in place of Needs you; everything else follows under them.
 */
export async function Home({ ctx }: { ctx: DashCtx }) {
  const { ws } = ctx;
  const [t, tb, td, template, pref] = await Promise.all([
    getTranslations("app.home.today"),
    getTranslations("app.home.band"),
    getTranslations("app.dashboard"),
    getTemplate(ws, HOME_SURFACE),
    getPreference(ws, HOME_SURFACE),
  ]);
  const added = new Map(
    DASHBOARD_CARDS.filter((c) => !REPLACED_CARDS.has(c.key) && c.visible(ctx)).map((c) => [
      c.key as string,
      c,
    ]),
  );
  const allowed = [
    ...TODAY_BOXES.filter((b) => b.visible(ctx)).map((b) => ({ key: b.key as string })),
    ...[...added.keys()].map((key) => ({ key })),
  ];
  const doc = homeDoc(allowed, pref ?? template.doc);
  const shown = layoutFor(allowed, template, doc).map((c) => c.key);
  const wide = new Set(pref?.wide ?? HOME_DEFAULT_WIDE);
  // Phones show the first standard box and whatever the person added themselves.
  const phoneBox = shown.find(isTodayCard);
  const band = bandOf(pref?.values);
  const [labels, names] = await Promise.all([
    customiseLabels(undefined, { sizes: true }),
    cardNames(
      "dashboardCards",
      allowed.map((c) => c.key),
    ),
  ]);

  return (
    // On a phone the tiles' light lies behind everything here, so it needs its own layer.
    <div className="max-md:relative max-md:isolate">
      <CustomiseBoard
        orgSlug={ws.organisation.slug}
        surface={HOME_SURFACE}
        cards={editableLayout(allowed, template, doc, [], { defaultWide: HOME_DEFAULT_WIDE })}
        names={names}
        labels={labels}
        placement="inside"
        sizes={{ fixed: TODAY_CARDS }}
        choice={{
          name: "band",
          legend: tb("label"),
          value: band,
          options: [
            { value: "sunrise", label: tb("sunrise") },
            { value: "picture", label: tb("picture") },
          ],
          extra: (
            <Suspense fallback={null}>
              <PicturePicker ctx={ctx} />
            </Suspense>
          ),
        }}
      >
        <Suspense fallback={null}>
          <NeedsFromPage ws={ws} />
        </Suspense>
        <HomeBand ctx={ctx} band={band} />
        <PhoneHomeTiles ctx={ctx} />
        <div className={cn("flex flex-col gap-[18px] pt-4 md:gap-[30px] md:pt-7", PHONE_SIDE)}>
          <CustomiseEditor />
          {/* Review M3: someone below property level is told the figures are property-wide. */}
          {showsPropertyWideNote(ws.workspaceLevel) ? (
            <Alert tone="info" live={false} title={td("propertyWide.title")}>
              {td("propertyWide.body")}
            </Alert>
          ) : null}
          <Suspense fallback={null}>
            <BackupDevicePrompt ws={ws} />
          </Suspense>
          <Suspense fallback={null}>
            <GettingStarted workspace={ws} />
          </Suspense>
          <NeedsYou ctx={ctx} />
          <PhoneHomeCards ctx={ctx} />
          {shown.length ? (
            <section aria-labelledby="home-today" className={SECTION}>
              <div className="flex flex-wrap items-baseline gap-x-3 max-md:hidden">
                <h2 id="home-today" className={SECTION_TITLE}>
                  {t("title")}
                </h2>
                <p className="text-muted-foreground">{t("intro")}</p>
              </div>
              <div className="flex flex-wrap items-stretch gap-4">
                {shown.map((key) => {
                  if (isTodayCard(key))
                    return (
                      <div
                        key={key}
                        data-home-card={key}
                        className={cn(
                          "flex min-w-0 flex-[1_1_300px]",
                          key !== phoneBox && "max-md:hidden",
                        )}
                      >
                        <TodayBox card={key} ctx={ctx} />
                      </div>
                    );
                  const card = added.get(key)!;
                  return (
                    <div
                      key={key}
                      data-home-card={key}
                      className={cn(
                        "min-w-0",
                        wide.has(key) ? "basis-full" : "flex-[1_1_100%] lg:flex-[1_1_440px]",
                      )}
                    >
                      <Suspense
                        fallback={
                          <Skeleton
                            className={cn("w-full rounded-(--radius-box)", SKELETON[card.key])}
                          />
                        }
                      >
                        <card.Card ctx={ctx} />
                      </Suspense>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}
        </div>
      </CustomiseBoard>
    </div>
  );
}

/** "Change background" inside Customise: the nine designs or the person's own photo. */
async function PicturePicker({ ctx }: { ctx: DashCtx }) {
  const { ws } = ctx;
  const [t, picture] = await Promise.all([
    getTranslations("app.dashboard.background"),
    cookies().then((c) => loadHeaderBackground(ws, c.get(HEADER_BACKGROUND_COOKIE)?.value)),
  ]);
  const labels: BackgroundPickerLabels = {
    change: t("change"),
    title: t("title"),
    hint: t("hint"),
    save: t("save"),
    saving: t("saving"),
    cancel: t("cancel"),
    photo: t("photo"),
    upload: t("upload"),
    replace: t("replace"),
    uploading: t("uploading"),
    photoHint: t("photoHint"),
    photoDemo: t("photoDemo"),
    photoFailed: t("photoFailed"),
    saveFailed: t("saveFailed"),
    names: Object.fromEntries(
      HEADER_BACKGROUNDS.map((id) => [id, t(`names.${id}`)]),
    ) as BackgroundPickerLabels["names"],
  };
  return (
    <BackgroundPicker
      current={picture.selected}
      photoUrl={picture.photoUrl}
      orgSlug={ws.organisation.slug}
      orgId={ws.organisation.id}
      userId={ws.user.id}
      canUpload={!ws.user.isAnonymous}
      labels={labels}
    />
  );
}
