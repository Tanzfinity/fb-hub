import { getTranslations } from "next-intl/server";
import { workLine } from "@/components/action-centre/work-line";
import { getPendingLeave } from "@/components/approvals/approvals";
import { Skeleton } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { TintBox, type BoxTone } from "@/components/ui/tint-box";
import type { ActionItem } from "@/core/action-centre";
import { groupWork, WORK_GROUPS, workCount, type WorkGroup } from "@/core/my-work";
import { nowMs } from "@/core/time";
import { cn } from "@/lib/utils";
import { Checking, loadOpenItems, WaitForItems } from "../_dashboard/open-items";
import type { DashCtx } from "../_dashboard/registry";
import { NeedsTabs } from "./needs-tabs";

/** The most urgent things each box shows; the rest are one tap away in My work. */
const SHOWN = 3;
const TONE: Record<WorkGroup, BoxTone> = { checks: "peach", approve: "mauve", team: "cream" };

export const SECTION = "flex flex-col gap-3.5 md:gap-3";
export const SECTION_TITLE =
  "text-xl leading-[1.45] font-bold md:text-[22px] md:tracking-[-0.01em]";
/** The link along the bottom of a box. */
export const FOOT =
  "border-border text-accent-text mt-auto flex min-h-12 items-center border-t px-5 font-bold underline-offset-4 hover:underline";

/**
 * Needs you (design 2026-12-23, section 5): Checks, To approve and Team, the three most urgent in
 * each. It counts everything that needs the person, at every property, so it always equals the
 * red number and the My work page. The list is the page's slowest read and waits on its own.
 */
export async function NeedsYou({ ctx }: { ctx: DashCtx }) {
  const t = await getTranslations("app.home.needs");
  return (
    <section aria-labelledby="home-needs" className={cn(SECTION, "max-md:gap-0")}>
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 id="home-needs" className={SECTION_TITLE}>
          {t("title")}
        </h2>
        {/* Said once to screen readers: checking, then the count or that it failed. */}
        <p role="status" className="text-muted-foreground max-md:sr-only">
          <WaitForItems ctx={ctx} fallback={<Checking />}>
            <Count ctx={ctx} />
          </WaitForItems>
        </p>
      </div>
      <WaitForItems ctx={ctx} fallback={<Waiting />}>
        <Boxes ctx={ctx} />
      </WaitForItems>
    </section>
  );
}

async function Count({ ctx }: { ctx: DashCtx }) {
  const [items, t] = await Promise.all([loadOpenItems(ctx.ws), getTranslations("app.home.needs")]);
  return items ? t("count", { count: workCount(items, nowMs()) }) : t("failed");
}

/** The words and a full page load, for a list that could not be read. */
export function LoadFailed({ words, retry, href }: { words: string; retry: string; href: string }) {
  return (
    <p className="flex min-h-[62px] flex-wrap items-center gap-x-3 px-5 py-2">
      {words}
      <a
        href={href}
        className="text-accent-text inline-flex min-h-11 items-center font-bold underline-offset-4 hover:underline"
      >
        {retry}
      </a>
    </p>
  );
}

async function Boxes({ ctx }: { ctx: DashCtx }) {
  const [items, t, tw, ta, tc, tf] = await Promise.all([
    loadOpenItems(ctx.ws),
    getTranslations("app.home.needs"),
    getTranslations("work"),
    getTranslations("actionCentre"),
    getTranslations("common"),
    getTranslations("app.home.figures"),
  ]);
  const base = `/app/${ctx.ws.organisation.slug}`;
  if (!items)
    return (
      <div className="border-border bg-surface rounded-(--radius-box) border">
        <LoadFailed words={t("failed")} retry={tf("retry")} href={base} />
      </div>
    );
  const now = nowMs();
  const groups = groupWork(items, now);
  const waitingLeave = groups.approve.slice(0, SHOWN).some((i) => i.kind === "leave_pending");
  const types = new Map(
    (waitingLeave ? await getPendingLeave(ctx.ws) : []).map((l) => [l.id, l.typeName]),
  );
  const words = { t: tw, ta, tc };
  return (
    <NeedsTabs
      label={t("tabs")}
      boxes={WORK_GROUPS.map((group) => {
        const all = groups[group];
        const name = tw(`groups.${group}`);
        return {
          group,
          tab: `${name} ${all.length}`,
          box: (
            <TintBox
              data-needs={group}
              title={name}
              count={all.length}
              tone={TONE[group]}
              className="flex-1"
              headClassName="max-md:sr-only"
            >
              {all.length === 0 ? (
                <p className="border-border text-muted-foreground flex min-h-[62px] items-center px-5 md:border-t">
                  {tw("nothing")}
                </p>
              ) : (
                <>
                  <ul>
                    {all.slice(0, SHOWN).map((item) => (
                      <Row
                        key={`${item.kind}-${item.ref_id}-${item.title}`}
                        item={item}
                        line={workLine(item, now, words, types.get(item.ref_id))}
                        base={base}
                      />
                    ))}
                  </ul>
                  <Link href={`${base}/inbox?tab=${group}`} className={FOOT}>
                    {all.length > SHOWN ? tw("seeAll", { count: all.length }) : tw("openMyWork")}
                    <span className="sr-only">, {name}</span>
                  </Link>
                </>
              )}
            </TintBox>
          ),
        };
      })}
    />
  );
}

function Row({
  item,
  line,
  base,
}: {
  item: ActionItem;
  line: ReturnType<typeof workLine>;
  base: string;
}) {
  return (
    <li className="border-border border-t max-md:first:border-t-0">
      <Link
        href={`${base}${item.link}`}
        className="hover:bg-surface-muted flex min-h-[61px] items-center gap-3 px-5 py-2"
      >
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 leading-[1.3] font-semibold lg:line-clamp-1">
            {line.title}
          </span>
          <span className="text-muted-foreground line-clamp-1 text-sm leading-[1.45]">
            {line.sub}
          </span>
        </span>
        <span
          className={cn(
            "text-sm font-bold whitespace-nowrap",
            line.alert ? "text-(--danger-text)" : "text-accent-text",
          )}
        >
          {line.word}
        </span>
      </Link>
    </li>
  );
}

/** The same shape as the boxes, so nothing moves when they arrive. Never a number. */
async function Waiting() {
  const t = await getTranslations("work.groups");
  return (
    <>
      <div className="border-border mt-1 h-[47px] border-b md:hidden" />
      <div className="flex flex-wrap items-stretch gap-4 max-md:mt-3.5">
        {WORK_GROUPS.map((group, n) => (
          <TintBox
            key={group}
            title={t(group)}
            tone={TONE[group]}
            className={cn("flex-[1_1_300px]", n > 0 && "max-md:hidden")}
            headClassName="max-md:sr-only"
          >
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                aria-hidden
                className="border-border flex h-[62px] items-center border-t px-5 max-md:first-of-type:border-t-0"
              >
                <Skeleton className="h-4 w-full max-w-60" />
              </div>
            ))}
            <div className="border-border h-[49px] border-t" />
          </TintBox>
        ))}
      </div>
    </>
  );
}
