import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NeedsFromPage } from "@/components/app-shell/needs-from-page";
import { PageHeader } from "@/components/app-shell/page-header";
import { canApprove } from "@/components/approvals/approvals";
import { buttonVariants } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { LinkTabs } from "@/components/ui/link-tabs";
import type { WaitingRow } from "@/core/inbox";
import { WORK_GROUPS, type WorkGroup } from "@/core/my-work";
import { getWorkspace, type Workspace } from "@/core/tenancy";
import { formatDate, formatDateTime } from "@/core/time";
import { cn } from "@/lib/utils";
import { loadUpdates, loadWaiting } from "./_lib/load";
import { loadWork, WorkList, WorkWaiting } from "./_parts/work-list";
import { BoxRow } from "@/components/ui/box-row";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("inbox");
  return { title: t("title") };
}

const TABS = ["all", ...WORK_GROUPS, "waiting", "updates"] as const;
type Tab = (typeof TABS)[number];
const isGroup = (tab: Tab): tab is WorkGroup => (WORK_GROUPS as readonly string[]).includes(tab);

const BOX = "border-border bg-surface rounded-(--radius-box) border";
const FOOT_LINK =
  "text-accent-text inline-flex min-h-11 items-center font-semibold hover:underline";

/**
 * My work (design 2026-12-23, section 6): what needs the person in the same three groups and with
 * the same count as Home and the red number, what they are waiting on, and their updates. Leave
 * is decided on the row; everything else opens where it is decided today. It only gathers what
 * other pages already show to this person (RLS and module checks as there), and a row never
 * shows a note, HR, pay or spa consultation details.
 */
export default async function InboxPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/inbox">) {
  const [{ orgSlug }, sp] = await Promise.all([params, searchParams]);
  const ws = await getWorkspace(orgSlug);
  const [t, tw] = await Promise.all([getTranslations("inbox"), getTranslations("work.groups")]);
  // Unknown and old tabs (?tab=needs) open All.
  const tab: Tab = TABS.includes(sp.tab as Tab) ? (sp.tab as Tab) : "all";
  const several = tab === "approve" && sp.several === "1";
  const base = `/app/${ws.organisation.slug}`;
  const only = isGroup(tab) ? tab : null;

  return (
    <div className="flex w-full flex-col gap-3.5 md:gap-[22px]">
      <Suspense fallback={null}>
        <NeedsFromPage ws={ws} />
      </Suspense>
      <PageHeader
        title={t("title")}
        description={
          <span role="status">
            <Suspense fallback={t("checking")}>
              <Count ws={ws} />
            </Suspense>
          </span>
        }
        wideActions
        actions={
          <Suspense fallback={null}>
            <SeveralButton ws={ws} on={several} />
          </Suspense>
        }
      />
      <LinkTabs
        label={t("tabsLabel")}
        tabs={TABS.map((id) => ({
          href: id === "all" ? `${base}/inbox` : `${base}/inbox?tab=${id}`,
          active: id === tab,
          label: (
            <span>
              {isGroup(id) ? tw(id) : t(`tabs.${id}`)}
              {id === "updates" ? (
                ws.unreadCount > 0 ? (
                  <>
                    {` ${ws.unreadCount}`}
                    <span className="sr-only"> {t("unread")}</span>
                  </>
                ) : null
              ) : id === "waiting" ? null : (
                <Suspense fallback={null}>
                  <TabCount ws={ws} tab={id} />
                </Suspense>
              )}
            </span>
          ),
        }))}
      />
      {tab === "waiting" ? (
        <Waiting ws={ws} base={base} />
      ) : tab === "updates" ? (
        <Updates ws={ws} base={base} />
      ) : (
        <>
          <Suspense key={`${tab}${several}`} fallback={<WorkWaiting only={only} />}>
            <WorkList ws={ws} only={only} several={several} />
          </Suspense>
          <p className="flex flex-wrap gap-x-7">
            <Link href={`${base}/actions`} className={FOOT_LINK}>
              {t("actionCentre")}
            </Link>
            {canApprove(ws) ? (
              <Link href={`${base}/approvals`} className={FOOT_LINK}>
                {t("approvals")}
              </Link>
            ) : null}
          </p>
        </>
      )}
    </div>
  );
}

async function Count({ ws }: { ws: Workspace }) {
  const [work, t] = await Promise.all([loadWork(ws), getTranslations("inbox")]);
  if (!work) return t("countFailed");
  return t.rich("count", {
    count: work.count,
    wide: (words) => <span className="max-md:sr-only">{words}</span>,
  });
}

async function TabCount({ ws, tab }: { ws: Workspace; tab: "all" | WorkGroup }) {
  const work = await loadWork(ws);
  if (!work) return null;
  return ` ${tab === "all" ? work.count : work.groups[tab].length}`;
}

/** On a computer, as drawn; on a phone each request has its own buttons. */
async function SeveralButton({ ws, on }: { ws: Workspace; on: boolean }) {
  const [work, t] = await Promise.all([loadWork(ws), getTranslations("inbox")]);
  if (!work || work.leave.length < 2) return null;
  const tab = `/app/${ws.organisation.slug}/inbox?tab=approve`;
  return (
    <Link
      href={on ? tab : `${tab}&several=1`}
      className={cn(buttonVariants({ variant: "secondary" }), "max-md:hidden")}
    >
      {t(on ? "severalDone" : "several")}
    </Link>
  );
}

function waitingHref(base: string, row: WaitingRow) {
  switch (row.kind) {
    case "issue":
      return `${base}/issues/${row.id}`;
    case "fault":
      return `${base}/maintenance/${row.id}`;
    default:
      return `${base}/requests`;
  }
}

async function Waiting({ ws, base }: { ws: Workspace; base: string }) {
  const [rows, t, tw] = await Promise.all([
    loadWaiting(ws),
    getTranslations("inbox"),
    getTranslations("work"),
  ]);
  if (rows === null) return <Alert tone="warning">{t("loadFailed")}</Alert>;
  if (rows.length === 0)
    return (
      <div data-raised="plain" className={cn(BOX, "px-5 py-5")}>
        <p className="font-bold">{t("waitingEmpty")}</p>
        <p className="text-muted-foreground">{t("waitingEmptyHint")}</p>
      </div>
    );
  return (
    <ul aria-label={t("tabs.waiting")} data-raised="plain" className={BOX}>
      {rows.map((row) => {
        const from = row.startsOn ? formatDate(row.startsOn) : null;
        const to = row.endsOn && row.endsOn !== row.startsOn ? formatDate(row.endsOn) : null;
        const dates = from && to ? `${from} ${tw("to")} ${to}` : from;
        return (
          <BoxRow
            key={`${row.kind}-${row.id}`}
            href={waitingHref(base, row)}
            title={row.title ?? t(`kinds.${row.kind}`)}
            sub={[
              row.title ? t(`kinds.${row.kind}`) : dates,
              t("asked", { when: formatDateTime(row.at) }),
            ]
              .filter(Boolean)
              .join(", ")}
            word={t(`statuses.${row.kind}.${row.status}`)}
            open={t("open")}
          />
        );
      })}
    </ul>
  );
}

async function Updates({ ws, base }: { ws: Workspace; base: string }) {
  const [items, t, tn] = await Promise.all([
    loadUpdates(ws),
    getTranslations("inbox"),
    getTranslations("notifications"),
  ]);
  if (items === null) return <Alert tone="warning">{t("loadFailed")}</Alert>;
  return (
    <>
      {items.length === 0 ? (
        <p data-raised="plain" className={cn(BOX, "px-5 py-5")}>
          {tn("empty")}
        </p>
      ) : (
        <ul aria-label={t("tabs.updates")} data-raised="plain" className={BOX}>
          {items.map((n) => (
            <BoxRow
              key={n.id}
              href={`${base}/notifications/${n.id}`}
              // Opening a notification marks it as read, so it is never prefetched.
              prefetch={false}
              title={
                n.read_at ? (
                  <span className="text-muted-foreground font-medium">{n.title}</span>
                ) : (
                  n.title
                )
              }
              sub={formatDateTime(n.created_at)}
              word={n.read_at ? null : tn("unread")}
              open={t("open")}
            />
          ))}
        </ul>
      )}
      <p>
        <Link href={`${base}/notifications`} className={FOOT_LINK}>
          {t("allNotifications")}
        </Link>
      </p>
    </>
  );
}
