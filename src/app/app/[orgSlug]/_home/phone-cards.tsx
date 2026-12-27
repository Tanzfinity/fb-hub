import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import {
  PHONE_CARD_WORDS,
  PhoneCard,
  PhoneCardLine,
  PhoneCards,
} from "@/components/app-shell/phone-card";
import { Skeleton } from "@/components/ui/feedback";
import { groupWork, WORK_GROUPS, workCount } from "@/core/my-work";
import { nowMs } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { gates } from "../_dashboard/gates";
import { loadOpenItems, WaitForItems } from "../_dashboard/open-items";
import type { DashCtx } from "../_dashboard/registry";
import { FIGURES } from "./band";
import { briefingHref, briefingsHere } from "./phone-cards-shape";

const baseOf = (ctx: DashCtx) => `/app/${ctx.ws.organisation.slug}`;

/** A full page load, so nothing kept from the failed read is used again. */
async function Retry({ ctx }: { ctx: DashCtx }) {
  const t = await getTranslations("app.home.figures");
  return (
    <a
      href={baseOf(ctx)}
      className="relative flex min-h-11 items-center text-sm font-bold underline underline-offset-4"
    >
      {t("retry")}
    </a>
  );
}

/**
 * The manager's cards on a phone: what needs the person, today's figures and today's briefing.
 * They show the same reads as the computer's Home, so the numbers always agree.
 */
export function HomePhoneCards({ ctx }: { ctx: DashCtx }) {
  const figures = FIGURES.filter((f) => f.visible(ctx)).slice(0, 3);
  return (
    <PhoneCards>
      <WaitForItems ctx={ctx} fallback={<NeedsWaiting ctx={ctx} />}>
        <NeedsCard ctx={ctx} />
      </WaitForItems>
      {figures.length ? (
        <Suspense fallback={<FiguresWaiting ctx={ctx} />}>
          <FiguresCard ctx={ctx} />
        </Suspense>
      ) : null}
      {gates.briefings(ctx.ws) ? (
        <Suspense fallback={<BriefingWaiting ctx={ctx} />}>
          <BriefingCard ctx={ctx} />
        </Suspense>
      ) : null}
    </PhoneCards>
  );
}

const NEEDS = { name: "needs", tone: "mauve", art: "card-todo" } as const;

async function NeedsWaiting({ ctx }: { ctx: DashCtx }) {
  const [t, tw] = await Promise.all([getTranslations("app.home.needs"), getTranslations("work")]);
  return (
    <PhoneCard {...NEEDS} title={t("title")} href={`${baseOf(ctx)}/inbox`}>
      {WORK_GROUPS.map((g) => (
        <PhoneCardLine key={g} label={tw(`groups.${g}`)}>
          <Skeleton className="h-3 w-5" />
        </PhoneCardLine>
      ))}
    </PhoneCard>
  );
}

async function NeedsCard({ ctx }: { ctx: DashCtx }) {
  const [items, t, tw] = await Promise.all([
    loadOpenItems(ctx.ws),
    getTranslations("app.home.needs"),
    getTranslations("work"),
  ]);
  if (!items)
    return (
      <PhoneCard {...NEEDS} title={t("title")}>
        <span className={PHONE_CARD_WORDS}>{t("failed")}</span>
        <Retry ctx={ctx} />
      </PhoneCard>
    );
  const now = nowMs();
  const total = workCount(items, now);
  const groups = groupWork(items, now);
  return (
    <PhoneCard
      {...NEEDS}
      title={t("title")}
      href={`${baseOf(ctx)}/inbox`}
      number={total || undefined}
      // Three digits need the drawing's room.
      small={total > 99}
    >
      {total ? (
        WORK_GROUPS.map((g) => (
          <PhoneCardLine key={g} label={tw(`groups.${g}`)}>
            {groups[g].length}
          </PhoneCardLine>
        ))
      ) : (
        <span className={PHONE_CARD_WORDS}>{t("count", { count: 0 })}</span>
      )}
    </PhoneCard>
  );
}

const FIGURE = { name: "figures", tone: "cream", art: "card-figures" } as const;

async function FiguresWaiting({ ctx }: { ctx: DashCtx }) {
  const t = await getTranslations("app.home.figures");
  return (
    <PhoneCard {...FIGURE} title={t("label")} href={`${baseOf(ctx)}/today`}>
      {FIGURES.filter((f) => f.visible(ctx))
        .slice(0, 3)
        .map((f) => (
          <PhoneCardLine key={f.key} label={t(f.short)}>
            <Skeleton className="h-3 w-8" />
          </PhoneCardLine>
        ))}
    </PhoneCard>
  );
}

async function FiguresCard({ ctx }: { ctx: DashCtx }) {
  const [t, th, figures] = await Promise.all([
    getTranslations("app.home.figures"),
    getTranslations("app.dashboard.health"),
    Promise.all(
      FIGURES.filter((f) => f.visible(ctx))
        .slice(0, 3)
        .map(async (f) => ({ ...f, read: await f.read(ctx) })),
    ),
  ]);
  const failed = figures.some((f) => f.read.error);
  return (
    <PhoneCard {...FIGURE} title={t("label")} href={failed ? undefined : `${baseOf(ctx)}/today`}>
      {figures.map(({ key, short, read }) => (
        <PhoneCardLine key={key} label={t(short)}>
          {read.error
            ? t("unavailable")
            : !read.data
              ? t("none")
              : read.data.whole
                ? t("of", { part: read.data.value, whole: read.data.whole })
                : read.data.value}
          {key === "health" ? <span className="sr-only">. {th("disclaimer")}</span> : null}
        </PhoneCardLine>
      ))}
      {failed ? <Retry ctx={ctx} /> : null}
    </PhoneCard>
  );
}

const BRIEFING = {
  name: "briefing",
  tone: "peach",
  art: "card-horn",
  artClassName: "top-[62px] left-2.5 h-[60px] w-[52px]",
} as const;

async function BriefingWaiting({ ctx }: { ctx: DashCtx }) {
  const t = await getTranslations("staffHome");
  return (
    <PhoneCard {...BRIEFING} title={t("briefingTitle")} href={`${baseOf(ctx)}/briefings`}>
      <Skeleton className="h-3 w-24" />
    </PhoneCard>
  );
}

async function BriefingCard({ ctx }: { ctx: DashCtx }) {
  const [t, tn, supabase] = await Promise.all([
    getTranslations("staffHome"),
    getTranslations("app.home.briefing"),
    createClient(),
  ]);
  const { data, error } = await supabase
    .from("briefings")
    .select("id, title, location_id")
    .eq("organisation_id", ctx.ws.organisation.id)
    .eq("briefing_date", ctx.today)
    .is("archived_at", null)
    .order("published_at", { ascending: false })
    .order("id")
    .limit(100);
  if (error || !data)
    return (
      <PhoneCard {...BRIEFING} title={t("briefingTitle")}>
        <span className={PHONE_CARD_WORDS}>{tn("failed")}</span>
        <Retry ctx={ctx} />
      </PhoneCard>
    );
  const rows = briefingsHere(data, ctx.scope.locationIds);
  return (
    <PhoneCard {...BRIEFING} title={t("briefingTitle")} href={briefingHref(baseOf(ctx), rows)}>
      <span className={PHONE_CARD_WORDS}>
        {rows.length === 0 ? (
          t("noBriefing")
        ) : (
          <>
            <span className="line-clamp-2 break-words">{rows[0].title}</span>
            {rows.length > 1 ? tn("more", { count: rows.length - 1 }) : null}
          </>
        )}
      </span>
    </PhoneCard>
  );
}
