import { getTranslations } from "next-intl/server";
import { getActionItems } from "@/components/action-centre/action-list";
import { workLine } from "@/components/action-centre/work-line";
import { getPendingLeave } from "@/components/approvals/approvals";
import { Alert, Skeleton } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { TintBox, type BoxTone } from "@/components/ui/tint-box";
import type { ActionItem } from "@/core/action-centre";
import { groupWork, WORK_GROUPS, type WorkGroup } from "@/core/my-work";
import type { Workspace } from "@/core/tenancy";
import { nowMs } from "@/core/time";
import { BulkLeaveList } from "@/modules/rota/requests/components/bulk-leave-list";
import {
  LeaveDecision,
  LeaveQuickDecision,
} from "@/modules/rota/requests/components/leave-decision";
import { loadLeaveChecks } from "@/modules/rota/requests/load-leave-checks";
import { workRows, type WorkRow as Row } from "../_lib/rows";
import { BoxRow } from "@/components/ui/box-row";

const TONE: Record<WorkGroup, BoxTone> = { checks: "peach", approve: "mauve", team: "cream" };
/** Rows of each group under All, as drawn: a phone shows fewer. */
const SHOWN = 3;
const SHOWN_PHONE: Record<WorkGroup, number> = { checks: 2, approve: 1, team: 2 };
const FOOT =
  "border-border text-accent-text flex min-h-12 items-center border-t px-5 font-bold underline-offset-4 hover:underline";

/** The groups with their leave requests; null when the list could not be read. */
export async function loadWork(ws: Workspace) {
  const [items, leave] = await Promise.all([getActionItems(ws), getPendingLeave(ws)]);
  if (!items) return null;
  const groups = groupWork<ActionItem>(items, nowMs());
  const rows = (g: WorkGroup) => workRows(groups[g], leave);
  const all = { checks: rows("checks"), approve: rows("approve"), team: rows("team") };
  return {
    groups: all,
    count: WORK_GROUPS.reduce((n, g) => n + all[g].length, 0),
    /** Leave that can be decided here. */
    leave: all.approve.filter((r) => r.leave !== null),
  };
}

/** My work's list: every group with its first rows, or one group in full. */
export async function WorkList({
  ws,
  only,
  several,
}: {
  ws: Workspace;
  only: WorkGroup | null;
  several: boolean;
}) {
  const [work, t, tw] = await Promise.all([
    loadWork(ws),
    getTranslations("inbox"),
    getTranslations("work"),
  ]);
  if (!work) return <Alert tone="warning">{t("loadFailed")}</Alert>;
  if (several && work.leave.length > 1) return <Several ws={ws} rows={work.leave} />;
  const shown = only ? [only] : WORK_GROUPS.filter((g) => work.groups[g].length > 0);
  if (shown.length === 0)
    return (
      <p
        data-raised="plain"
        className="border-border bg-surface rounded-(--radius-box) border px-5 py-5"
      >
        {t("nothing")}
      </p>
    );
  return shown.map((group) => (
    <Group
      key={group}
      ws={ws}
      group={group}
      name={tw(`groups.${group}`)}
      rows={work.groups[group]}
      whole={only !== null}
    />
  ));
}

async function Group({
  ws,
  group,
  name,
  rows,
  whole,
}: {
  ws: Workspace;
  group: WorkGroup;
  name: string;
  rows: Row<ActionItem>[];
  whole: boolean;
}) {
  const [t, tw, ta, tc] = await Promise.all([
    getTranslations("inbox"),
    getTranslations("work"),
    getTranslations("actionCentre"),
    getTranslations("common"),
  ]);
  const slug = ws.organisation.slug;
  const now = nowMs();
  const checks = await loadLeaveChecks(
    ws,
    rows.flatMap((r) => (r.leave ? [r.leave.id] : [])),
  );
  const phone = whole ? rows.length : SHOWN_PHONE[group];
  const wide = whole ? rows.length : SHOWN;
  const more = (n: number) => t("seeMore", { count: rows.length - n });
  return (
    <TintBox data-work={group} heading="h2" title={name} count={rows.length} tone={TONE[group]}>
      {rows.length === 0 ? (
        <p className="border-border text-muted-foreground border-t px-5 py-5">{tw("nothing")}</p>
      ) : (
        <ul className="border-border border-t">
          {rows.slice(0, wide).map(({ item, leave }, i) => {
            const line = workLine(item, now, { t: tw, ta, tc }, leave?.typeName);
            return (
              <BoxRow
                key={`${item.kind}-${item.ref_id}-${item.title}`}
                href={`/app/${slug}${item.link}`}
                title={line.title}
                sub={line.sub}
                word={line.word}
                alert={line.alert}
                open={t("open")}
                className={i >= phone ? "max-md:hidden" : undefined}
                buttons={
                  leave ? (
                    <LeaveQuickDecision
                      orgSlug={slug}
                      id={leave.id}
                      name={line.title}
                      check={checks.get(leave.id)}
                    />
                  ) : undefined
                }
                more={
                  leave && whole ? (
                    <details className="px-5 pb-3">
                      <summary className="text-accent-text inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold hover:underline">
                        {t("noteOrQuestion")}
                        <span className="sr-only">, {line.title}</span>
                      </summary>
                      <div className="flex flex-col gap-3 pt-1 pb-2">
                        <LeaveDecision
                          orgSlug={slug}
                          request={leave}
                          name={line.title}
                          check={checks.get(leave.id)}
                        />
                      </div>
                    </details>
                  ) : undefined
                }
              />
            );
          })}
        </ul>
      )}
      {rows.length > phone ? (
        <Link
          href={`/app/${slug}/inbox?tab=${group}`}
          className={rows.length > wide ? FOOT : `${FOOT} md:hidden`}
        >
          <span className="md:hidden">{more(phone)}</span>
          {rows.length > wide ? <span className="max-md:hidden">{more(wide)}</span> : null}
          <span className="sr-only">, {name}</span>
        </Link>
      ) : null}
    </TintBox>
  );
}

/** "Select several": today's bulk leave approval, with the same forms as the Approvals page. */
async function Several({ ws, rows }: { ws: Workspace; rows: Row<ActionItem>[] }) {
  const [tw, ta, tc] = await Promise.all([
    getTranslations("work"),
    getTranslations("actionCentre"),
    getTranslations("common"),
  ]);
  const slug = ws.organisation.slug;
  const now = nowMs();
  const checks = await loadLeaveChecks(
    ws,
    rows.flatMap((r) => (r.leave ? [r.leave.id] : [])),
  );
  return (
    <BulkLeaveList
      orgSlug={slug}
      me={ws.user.fullName || ws.user.email || ""}
      rows={rows.flatMap(({ item, leave }) => {
        if (!leave) return [];
        const line = workLine(item, now, { t: tw, ta, tc }, leave.typeName);
        return [
          {
            id: leave.id,
            name: item.title,
            body: (
              <>
                <div>
                  <p className="font-bold">{line.title}</p>
                  <p className="text-muted-foreground text-[15px]">{line.sub}</p>
                </div>
                <LeaveDecision
                  orgSlug={slug}
                  request={leave}
                  name={line.title}
                  check={checks.get(leave.id)}
                />
              </>
            ),
          },
        ];
      })}
    />
  );
}

/** Boxes of the same shape while the list is read. Never a number. */
export async function WorkWaiting({ only }: { only: WorkGroup | null }) {
  const t = await getTranslations("work.groups");
  return (only ? [only] : WORK_GROUPS).map((group) => (
    <TintBox key={group} heading="h2" title={t(group)} tone={TONE[group]}>
      {[0, 1, 2].map((i) => (
        <div key={i} aria-hidden className="border-border flex h-[69px] items-center border-t px-5">
          <Skeleton className="h-4 w-full max-w-60" />
        </div>
      ))}
    </TintBox>
  ));
}
