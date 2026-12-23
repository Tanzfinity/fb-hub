import { cn } from "@/lib/utils";
import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { ListRow } from "@/components/ui/list-row";
import { SeeMoreLink } from "@/components/ui/see-more-link";
import { actionDetail } from "@/components/action-centre/action-list";
import { actionIcon } from "@/components/action-centre/action-icons";
import type { ActionItem } from "@/core/action-centre";
import { nowMs } from "@/core/time";
import type { DashCtx } from "./registry";
import { Checking, loadOpenItems, PendingRows, WaitForItems } from "./open-items";
import { actionSummary } from "./shape";

/** How many items the card shows (the board's three; two on phones, board APP5). */
const TOP = 3;
const PHONE_TOP = 2;
/** Critical red, important amber, the rest neutral (the board's three row tones). */
const TONE = { 1: "danger", 2: "warning", 3: "neutral" } as const;
/** The priority word as a pill, so the row tone is never the only signal (Critical is solid red). */
const PILL = { 1: "critical", 2: "warning", 3: "neutral" } as const;

type Part = { ctx: DashCtx; items: Promise<ActionItem[] | null>; actionsHref: string };

const openItems = async ({ ctx, items }: Part) => {
  const all = await items;
  return all ? actionSummary(all, ctx.scope.locationIds, nowMs()).open : null;
};

/**
 * Key Priorities (approved boards, 08/12/2026): the first three open Action Centre items in
 * scope, most urgent first (the Action Centre's own order), each linking to its item, with
 * the count of everything open, which links to the Action Centre. The same request-cached list as
 * the Needs you now card and the Manager Assistant summary, so no query is added. The title and
 * the way into the Action Centre are there at once; the count and the rows wait for the list.
 */
export async function KeyPrioritiesCard({ ctx }: { ctx: DashCtx }) {
  const { ws, scope } = ctx;
  const t = await getTranslations("app.dashboard.priorities");
  const actionsHref = `/app/${ws.organisation.slug}/actions${scope.mode === "all" ? "?scope=all" : ""}`;
  const part: Part = { ctx, items: loadOpenItems(ws), actionsHref };

  return (
    <Card className="flex h-full min-w-0 flex-col px-5 pt-5 pb-2 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 className="text-lg leading-6 font-semibold tracking-tight sm:text-xl">
          <span className="md:hidden">{t("phoneTitle")}</span>
          <span className="max-md:hidden">{t("title")}</span>
        </h2>
        {/* The count is the way into the Action Centre (as the old Needs you now card was). */}
        {/* Shown while it waits and when it cannot be read too ("Open the Action Centre"). */}
        <Link
          href={actionsHref}
          className="text-muted-foreground hover:text-foreground inline-flex min-h-11 items-center text-sm underline-offset-2 hover:underline"
        >
          <WaitForItems ctx={ctx} fallback={t("count", { count: 0 })}>
            <Count {...part} />
          </WaitForItems>
        </Link>
      </div>
      <WaitForItems ctx={ctx} fallback={<PendingPriorities />}>
        <Priorities {...part} />
      </WaitForItems>
    </Card>
  );
}

/** Three rows and the "See more" line, at the size the list will have. */
function PendingPriorities() {
  return (
    <>
      <div className="divide-border mt-1 flex flex-col divide-y">
        <PendingRows rows={TOP} className="h-[66px] pl-3" />
      </div>
      <p className="text-muted-foreground flex min-h-11 items-center text-sm">
        <Checking />
      </p>
    </>
  );
}

async function Count(part: Part) {
  const [open, t] = await Promise.all([
    openItems(part),
    getTranslations("app.dashboard.priorities"),
  ]);
  return t("count", { count: open?.length ?? 0 });
}

async function Priorities(part: Part) {
  const { ctx, actionsHref } = part;
  const [open, t, ta] = await Promise.all([
    openItems(part),
    getTranslations("app.dashboard.priorities"),
    getTranslations("actionCentre"),
  ]);
  const base = `/app/${ctx.ws.organisation.slug}`;
  if (!open)
    return (
      <Alert tone="warning" live={false} className="my-3">
        {ta("loadFailed")}
      </Alert>
    );
  if (open.length === 0) return <p className="text-muted-foreground py-6 text-sm">{t("empty")}</p>;
  const top = open.slice(0, TOP);
  return (
    <>
      <ul aria-label={t("label")} className="divide-border mt-1 flex flex-col divide-y">
        {top.map((i, n) => {
          const severity = ([1, 2, 3].includes(i.severity) ? i.severity : 3) as 1 | 2 | 3;
          const detail = actionDetail(i, ta);
          return (
            <li
              key={`${i.kind}-${i.ref_id}`}
              data-priority
              className={cn(
                n >= PHONE_TOP && "max-md:hidden",
                "before:bg-primary relative pl-3 before:absolute before:top-3 before:bottom-3 before:left-0 before:w-[3px] before:rounded-full",
              )}
            >
              <ListRow
                href={`${base}${i.link}`}
                icon={actionIcon(i.kind)}
                tone={TONE[severity]}
                status={{ label: ta(`severity.${severity}`), tone: PILL[severity] }}
                title={i.title}
                meta={[ta(`kinds.${i.kind}` as never), detail].filter(Boolean).join(" · ")}
                className="-mx-2 rounded-xl px-2"
              />
            </li>
          );
        })}
      </ul>
      <SeeMoreLink
        href={actionsHref}
        total={open.length}
        shown={Math.min(top.length, PHONE_TOP)}
        className="md:hidden"
      />
      <SeeMoreLink
        href={actionsHref}
        total={open.length}
        shown={top.length}
        className="max-md:hidden"
      />
    </>
  );
}
