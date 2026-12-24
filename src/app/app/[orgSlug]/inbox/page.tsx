import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import {
  Bell,
  CalendarDays,
  CalendarClock,
  Inbox,
  Repeat,
  TriangleAlert,
  UserCheck,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { NeedsFromPage } from "@/components/app-shell/needs-from-page";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card } from "@/components/ui/card";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { SectionHeading } from "@/components/ui/section-heading";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ActionList } from "@/components/action-centre/action-list";
import { canApprove, countApprovals } from "@/components/approvals/approvals";
import { getWorkspace } from "@/core/tenancy";
import type { WaitingKind, WaitingRow } from "@/core/inbox";
import { formatDate, formatDateTime } from "@/core/time";
import { loadUpdates, loadWaiting } from "./_lib/load";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("inbox");
  return { title: t("title") };
}

const TABS = ["needs", "waiting", "updates"] as const;
type Tab = (typeof TABS)[number];

const KIND_ICON: Record<WaitingKind, LucideIcon> = {
  leave: CalendarDays,
  availability: CalendarClock,
  swap: Repeat,
  issue: TriangleAlert,
  fault: Wrench,
};

/**
 * My work (Phase A4): one place for what needs the person, what they are waiting on, and their
 * latest updates. It only gathers what other pages already show to this person (each list keeps
 * its own RLS and module checks); it never shows notes, HR, pay or spa consultation details.
 */
export default async function InboxPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/inbox">) {
  const [{ orgSlug }, sp] = await Promise.all([params, searchParams]);
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("inbox");
  const tab: Tab = TABS.includes(sp.tab as Tab) ? (sp.tab as Tab) : "needs";
  const base = `/app/${ws.organisation.slug}`;
  const href = (id: Tab) => (id === "needs" ? `${base}/inbox` : `${base}/inbox?tab=${id}`);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <Suspense fallback={null}>
        <NeedsFromPage ws={ws} />
      </Suspense>
      <PageHeader title={t("title")} description={t("description")} />
      <LinkTabs
        label={t("tabsLabel")}
        tabs={TABS.map((id) => ({ href: href(id), label: t(`tabs.${id}`), active: id === tab }))}
      />
      {tab === "needs" ? (
        <NeedsMe ws={ws} base={base} />
      ) : tab === "waiting" ? (
        <Waiting ws={ws} base={base} />
      ) : (
        <Updates ws={ws} base={base} />
      )}
    </div>
  );
}

type Ws = Awaited<ReturnType<typeof getWorkspace>>;

async function NeedsMe({ ws, base }: { ws: Ws; base: string }) {
  const t = await getTranslations("inbox");
  const approver = canApprove(ws);
  const approvals = approver ? await countApprovals(ws) : 0;
  return (
    <div className="flex flex-col gap-6">
      {approver ? (
        <section className="flex flex-col gap-3" aria-labelledby="inbox-approvals">
          <SectionHeading id="inbox-approvals" title={t("approvalsTitle")} />
          <ListRows>
            <ListRow
              href={`${base}/approvals`}
              icon={UserCheck}
              tone={approvals ? "warning" : "neutral"}
              title={
                approvals === null
                  ? t("approvalsUnknown")
                  : t("approvalsCount", { count: approvals })
              }
              meta={t("approvalsHint")}
            />
          </ListRows>
        </section>
      ) : null}
      <section className="flex flex-col gap-3" aria-labelledby="inbox-actions">
        <SectionHeading id="inbox-actions" title={t("actionsTitle")} />
        <ActionList ws={ws} limit={10} viewAllHref={`${base}/actions`} />
      </section>
    </div>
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

async function Waiting({ ws, base }: { ws: Ws; base: string }) {
  const t = await getTranslations("inbox");
  const rows = await loadWaiting(ws);
  if (rows === null) return <Alert tone="warning">{t("loadFailed")}</Alert>;
  if (rows.length === 0) {
    return (
      <Card>
        <EmptyState icon={Inbox} title={t("waitingEmpty")} body={t("waitingEmptyHint")} />
      </Card>
    );
  }
  return (
    <ListRows label={t("tabs.waiting")}>
      {rows.map((row) => {
        const dates =
          row.startsOn && row.endsOn && row.startsOn !== row.endsOn
            ? `${formatDate(row.startsOn)} – ${formatDate(row.endsOn)}`
            : row.startsOn
              ? formatDate(row.startsOn)
              : null;
        return (
          <ListRow
            key={`${row.kind}-${row.id}`}
            href={waitingHref(base, row)}
            icon={KIND_ICON[row.kind]}
            tone="neutral"
            title={row.title ?? t(`kinds.${row.kind}`)}
            meta={[row.title ? t(`kinds.${row.kind}`) : null, dates, formatDateTime(row.at)]
              .filter(Boolean)
              .join(" · ")}
            trailing={<Badge tone="neutral">{t(`statuses.${row.kind}.${row.status}`)}</Badge>}
          />
        );
      })}
    </ListRows>
  );
}

async function Updates({ ws, base }: { ws: Ws; base: string }) {
  const [t, tn] = await Promise.all([getTranslations("inbox"), getTranslations("notifications")]);
  const items = await loadUpdates(ws);
  if (items === null) return <Alert tone="warning">{t("loadFailed")}</Alert>;
  return (
    <div className="flex flex-col gap-3">
      {items.length === 0 ? (
        <Card>
          <EmptyState icon={Bell} title={tn("empty")} />
        </Card>
      ) : (
        <ListRows label={t("tabs.updates")}>
          {items.map((n) => (
            <ListRow
              key={n.id}
              href={`${base}/notifications/${n.id}`}
              // Opening a notification marks it as read, so it is never prefetched.
              linkProps={{ prefetch: false }}
              icon={Bell}
              tone={n.read_at ? "neutral" : "accent"}
              title={
                <span className={n.read_at ? "text-muted-foreground font-medium" : "font-bold"}>
                  {n.title}
                </span>
              }
              meta={formatDateTime(n.created_at)}
              trailing={
                n.read_at ? null : (
                  <Badge tone="accent" className="max-sm:sr-only">
                    {tn("unread")}
                  </Badge>
                )
              }
            />
          ))}
        </ListRows>
      )}
      <Link
        href={`${base}/notifications`}
        className="text-primary self-start text-sm font-semibold hover:underline"
      >
        {t("allNotifications")}
      </Link>
    </div>
  );
}
