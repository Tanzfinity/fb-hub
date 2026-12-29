import { Suspense, type ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import {
  PHONE_CARD_WORDS,
  PhoneCard,
  PhoneCardLine,
  PhoneCards,
} from "@/components/app-shell/phone-card";
import { PhoneFirstTiles, PhoneRetry } from "@/components/app-shell/phone-first-page";
import { phoneTabs } from "@/components/app-shell/phone-tabs";
import { staffTiles } from "@/components/app-shell/phone-tiles-shape";
import { loadMenus } from "@/components/app-shell/workspace-menus";
import { PageHelp } from "@/components/help/page-help";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import type { Workspace } from "@/core/tenancy";
import { formatDate, isoToLondonLocal } from "@/core/time";
import { cn } from "@/lib/utils";
import type { StaffCardKey } from "./cards";
import { briefingCard, toDoCard } from "./phone-today-shape";
import { readBriefings, readTodayShift, readToDo } from "./reads";

/** The staff's Today on a phone (owner's pictures, 27/12/2026): tiles, then "Your day" as cards. */

type Props = { ws: Workspace };
const baseOf = (ws: Workspace) => `/app/${ws.organisation.slug}`;
const hhmm = (iso: string) => isoToLondonLocal(iso).slice(11, 16);

/** A tile for every page of theirs that is not one of the tabs. */
export async function StaffPhoneTiles({ ws }: Props) {
  const [{ base, nav, menus }, t, ta] = await Promise.all([
    loadMenus(ws),
    getTranslations("app.menus"),
    getTranslations("app.nav"),
  ]);
  const none = { home: "", today: "", myWork: "", rota: "", menu: "", me: "" };
  const tabs = phoneTabs(
    nav,
    base,
    { ...none, checklists: "", tasks: "", clock: "" },
    { level: "staff" },
  );
  return (
    <PhoneFirstTiles
      label={t("tiles")}
      tiles={staffTiles({
        base,
        menus,
        tabs: tabs.flatMap((x) => [x.href, ...(x.match ?? [])]),
        labels: { clock: ta("clockTab"), requests: ta("requestsTab") },
        allPages: { href: `${base}/more`, label: t("allPages"), icon: "more" },
      })}
    />
  );
}

/** The cards a phone shows its own way, or as tiles; the rest stay under "Your day" as they are. */
export const PHONE_REPLACED: ReadonlySet<StaffCardKey> = new Set([
  "today_shift",
  "to_do",
  "briefings",
  "quick",
]);
const CARDS: Partial<Record<StaffCardKey, (p: Props) => Promise<ReactNode>>> = {
  today_shift: ShiftCard,
  to_do: ToDoCard,
  briefings: BriefingCard,
};

/** "Your day": the person's cards in their own order. A card they hid stays hidden. */
export async function StaffPhoneDay({ ws, shown }: Props & { shown: readonly StaffCardKey[] }) {
  const t = await getTranslations("staffHome");
  const cards = shown.flatMap((key) => (CARDS[key] ? [{ key, Body: CARDS[key] }] : []));
  if (!cards.length) return null;
  return (
    <div className="flex flex-col gap-2 md:hidden">
      <div className="relative flex min-h-11 flex-wrap items-center gap-2">
        <h2 className="flex-1 text-lg leading-7 font-semibold">{t("yourDay")}</h2>
        <PageHelp guide="your-first-shift" />
      </div>
      <PhoneCards>
        {cards.map(({ key, Body }) => (
          <Suspense key={key} fallback={<Waiting card={key} />}>
            <Body ws={ws} />
          </Suspense>
        ))}
      </PhoneCards>
    </div>
  );
}

const SHIFT = {
  name: "shift",
  tone: "mauve",
  art: "card-clock",
  artClassName: "top-1 left-1/2 h-[72px] w-[66px] -translate-x-1/2",
} as const;
const TODO = { name: "todo", tone: "cream", art: "card-todo" } as const;
const BRIEFING = {
  name: "briefing",
  tone: "peach",
  art: "card-horn",
  artClassName: "top-3 left-px h-[60px] w-[52px] min-[401px]:-left-[3px]",
} as const;

async function Waiting({ card }: { card: StaffCardKey }) {
  const t = await getTranslations("staffHome");
  const [look, title] =
    card === "today_shift"
      ? [SHIFT, t("todayShift")]
      : card === "to_do"
        ? [TODO, t("toDoTitle")]
        : [BRIEFING, t("briefingTitle")];
  return (
    <PhoneCard {...look} title={title}>
      <Skeleton className="h-3 w-24" />
    </PhoneCard>
  );
}

async function Failed({ ws }: Props) {
  const [t, tb] = await Promise.all([
    getTranslations("app.home.figures"),
    getTranslations("app.home.briefing"),
  ]);
  return (
    <>
      <span className={PHONE_CARD_WORDS}>{tb("failed")}</span>
      <PhoneRetry href={baseOf(ws)} label={t("retry")} />
    </>
  );
}

/** Today's shift as announced, with the clock when it is set up at this property. */
async function ShiftCard({ ws }: Props) {
  const [t, read] = await Promise.all([getTranslations("staffHome"), readTodayShift(ws)]);
  if (!read)
    return (
      <PhoneCard {...SHIFT} title={t("todayShift")}>
        <Failed ws={ws} />
      </PhoneCard>
    );
  const { view, clock } = read;
  return (
    <PhoneCard
      {...SHIFT}
      // With a clock button inside, the card itself is not a link (the shifts have their own tab).
      href={clock ? undefined : `${baseOf(ws)}/rota/me`}
      title={
        <>
          {t("todayShift")}
          {view.today.map((s) => (
            <span key={s.id} className="block tabular-nums">
              {t("todayShiftTime", { start: hhmm(s.starts_at), end: hhmm(s.ends_at) })}
            </span>
          ))}
        </>
      }
    >
      {view.today.length ? null : (
        <span className={PHONE_CARD_WORDS}>
          {t("todayShiftNone")}
          {view.next ? (
            <span className="text-muted-foreground block tabular-nums">
              {t("todayShiftNext", {
                day: formatDate(isoToLondonLocal(view.next.starts_at).slice(0, 10)),
                start: hhmm(view.next.starts_at),
                end: hhmm(view.next.ends_at),
              })}
            </span>
          ) : null}
        </span>
      )}
      {clock ? (
        <>
          {clock.state === "out" ? null : (
            <span className={cn(PHONE_CARD_WORDS, "font-semibold")}>
              {clock.state === "break"
                ? t("clockBreak")
                : t("clockIn", { since: hhmm(clock.clock_in_at ?? "") })}
            </span>
          )}
          {clock.method === "kiosk" ? (
            <span className={cn(PHONE_CARD_WORDS, "text-muted-foreground")}>{t("clockKiosk")}</span>
          ) : null}
          <Link
            href={`${baseOf(ws)}/clock`}
            className={cn(
              buttonVariants(),
              "relative mt-1.5 h-auto min-h-11 w-full px-1 py-1 text-center text-[0.9375rem] leading-tight whitespace-normal",
            )}
          >
            {clock.state === "out" ? t("clockInNow") : t("clockOutShort")}
          </Link>
        </>
      ) : null}
    </PhoneCard>
  );
}

/** How many checklists and tasks are left; the list itself is one tap away. */
async function ToDoCard({ ws }: Props) {
  const [t, ta, items] = await Promise.all([
    getTranslations("staffHome"),
    getTranslations("app.nav"),
    readToDo(ws),
  ]);
  if (!items)
    return (
      <PhoneCard {...TODO} title={t("toDoTitle")}>
        <Failed ws={ws} />
      </PhoneCard>
    );
  const has = {
    checklists: ws.enabledModules.has("daily_operations"),
    tasks: ws.enabledModules.has("tasks"),
  };
  const { total, checklists, tasks, href } = toDoCard(items, has, baseOf(ws));
  return (
    <PhoneCard
      {...TODO}
      title={t("toDoTitle")}
      href={href}
      number={total || undefined}
      small={total > 99}
    >
      {total ? (
        <>
          {checklists === null ? null : (
            <PhoneCardLine label={ta("checklistsTab")}>{checklists}</PhoneCardLine>
          )}
          {tasks === null ? null : <PhoneCardLine label={ta("tasks")}>{tasks}</PhoneCardLine>}
        </>
      ) : (
        <span className={PHONE_CARD_WORDS}>{t("toDoNone")}</span>
      )}
    </PhoneCard>
  );
}

/** Today's briefing by name; it opens the briefing, where the confirm button is. */
async function BriefingCard({ ws }: Props) {
  const [t, tn, read] = await Promise.all([
    getTranslations("staffHome"),
    getTranslations("app.home.briefing"),
    readBriefings(ws),
  ]);
  if (!read)
    return (
      <PhoneCard {...BRIEFING} title={t("briefingTitle")}>
        <Failed ws={ws} />
      </PhoneCard>
    );
  const { title, more, toConfirm, href } = briefingCard(read.todays, read.acked, baseOf(ws));
  return (
    <PhoneCard {...BRIEFING} title={t("briefingTitle")} href={href}>
      <span className={PHONE_CARD_WORDS}>
        {title === null ? (
          t("noBriefing")
        ) : (
          <>
            <span className="line-clamp-2 break-words">{title}</span>
            {toConfirm ? (
              <span className="block font-bold">{t("toAcknowledge", { count: toConfirm })}</span>
            ) : more ? (
              tn("more", { count: more })
            ) : null}
          </>
        )}
      </span>
    </PhoneCard>
  );
}
