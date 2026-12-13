import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { Alert, Skeleton } from "@/components/ui/feedback";
import { getWorkspace } from "@/core/tenancy";
import { getPropertyScope } from "@/core/properties";
import { londonToday } from "@/core/time";
import { editableLayout } from "@/core/workspace-customise";
import { getPreference, getTemplate, layoutFor } from "@/core/workspace-prefs";
import { cn } from "@/lib/utils";
import { StaffHome } from "@/components/staff-home/staff-home";
import { CustomiseBoard } from "@/components/workspace/customise-board";
import { cardNames, customiseLabels } from "@/components/workspace/customise-labels";
import { timeZone } from "@/i18n/request";
import { DASHBOARD_CARDS, type DashCtx } from "./_dashboard/registry";
import { parseMonth } from "./_dashboard/format";
import {
  DASHBOARD_DEFAULT_WIDE,
  PHONE_MAX_CARDS,
  PHONE_SURFACE,
  phoneCardsFor,
  phoneOrderFor,
  showsPropertyWideNote,
  SKELETON,
} from "./_dashboard/layout";
import { OverviewGrid } from "./_dashboard/grid";
import { YourAreas } from "./_dashboard/your-areas";
import { PhoneCustomise, type PhoneCustomiseLabels } from "./_dashboard/phone-customise";

function dayPeriod(date: Date): "morning" | "afternoon" | "evening" {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone }).format(date),
  );
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

export default async function DashboardPage({ params, searchParams }: PageProps<"/app/[orgSlug]">) {
  const { orgSlug } = await params;
  const workspace = await getWorkspace(orgSlug);
  const t = await getTranslations("app.dashboard");

  // Staff (workspace level "staff", from permissions and assignments) get their own
  // phone-first home built from cards rather than the manager overview.
  if (workspace.workspaceLevel === "staff") {
    const firstName = (workspace.user.fullName ?? "").split(" ")[0] || workspace.user.email || "";
    const greeting = (
      <div className="flex flex-col gap-1">
        <p className="eyebrow">{workspace.organisation.name}</p>
        <h1 className="text-4xl">
          <span className="font-light">
            {t("greetingLead", { period: t(`periods.${dayPeriod(new Date())}`) })}
          </span>{" "}
          <span className="font-extrabold">{firstName}</span>
        </h1>
      </div>
    );
    return <StaffHome ws={workspace} greeting={greeting} />;
  }

  const [scope, sp, template, pref, phonePref] = await Promise.all([
    getPropertyScope(workspace),
    searchParams,
    getTemplate(workspace, "dashboard"),
    getPreference(workspace, "dashboard"),
    getPreference(workspace, PHONE_SURFACE),
  ]);
  const today = londonToday();
  const query: Record<string, string> = {};
  for (const [k, v] of Object.entries(sp)) if (k !== "month" && typeof v === "string") query[k] = v;
  const ctx: DashCtx = { ws: workspace, scope, today, month: parseMonth(sp.month, today), query };
  // Only cards the person's modules and permissions allow; their layout (or the business's
  // template) can then hide or reorder them. The greeting band always stays, first.
  const allowed = DASHBOARD_CARDS.filter((c) => c.visible(ctx));
  const header = allowed.filter((c) => c.key === "header");
  const custom = allowed.filter((c) => c.key !== "header");
  const shown = layoutFor(custom, template, pref);
  ctx.heroAssistant = shown.some((c) => c.key === "assistant");
  const phoneOrder = phoneOrderFor(
    shown.map((c) => c.key),
    template,
    pref,
  );
  // The phone keeps its own short list (approved 12/12/2026): at most 5 of the allowed cards,
  // saved separately from the desktop layout. A chosen card the desktop layout hides is drawn on
  // phones only.
  const phoneCards = phoneCardsFor(
    custom.map((c) => c.key),
    phonePref,
  );
  const phoneOnly = custom.filter(
    (c) => phoneCards.includes(c.key) && !shown.some((s) => s.key === c.key),
  );
  // The person's own arrangement (they saved an order) applies on every screen, with sizes.
  const ownOrder = !!pref?.order?.length;
  const wide = pref?.wide ?? [...DASHBOARD_DEFAULT_WIDE];
  const propertyNote = showsPropertyWideNote(workspace.workspaceLevel);
  const tc = await getTranslations("workspaceCustomise");
  const [labels, names, tp] = await Promise.all([
    customiseLabels(tc("boardNote"), { sizes: true }),
    cardNames(
      "dashboardCards",
      custom.map((c) => c.key),
    ),
    getTranslations("app.dashboard.phoneCards"),
  ]);
  const phoneLabels = Object.fromEntries(
    (
      [
        "open",
        "title",
        "hint",
        "full",
        "show",
        "moveUp",
        "moveDown",
        "save",
        "saving",
        "reset",
        "close",
        "failed",
      ] as const
    ).map((k) => [k, tp.raw(k) as string]),
  ) as PhoneCustomiseLabels;
  const customisePhone = (
    <PhoneCustomise
      orgSlug={workspace.organisation.slug}
      surface={PHONE_SURFACE}
      cards={custom.map((c) => ({ key: c.key, name: names[c.key] ?? c.key }))}
      selected={phoneCards}
      max={PHONE_MAX_CARDS}
      labels={phoneLabels}
    />
  );

  return (
    <CustomiseBoard
      orgSlug={workspace.organisation.slug}
      surface="dashboard"
      cards={editableLayout(custom, template, pref, [], { defaultWide: DASHBOARD_DEFAULT_WIDE })}
      names={names}
      labels={labels}
      placement="bottom"
      openClassName="max-md:hidden"
      sizes={{ fixed: ["header"] }}
    >
      <OverviewGrid
        cards={[...header, ...shown]}
        phoneOrder={phoneOrder}
        phoneCards={phoneCards}
        phoneOnly={phoneOnly}
        desktopOrder={ownOrder ? shown.map((c) => c.key) : null}
        wide={wide}
        areas={
          <Suspense fallback={null}>
            <YourAreas ctx={ctx} />
          </Suspense>
        }
        render={(card) => {
          const body = (
            <Suspense
              fallback={<Skeleton className={cn("w-full rounded-lg", SKELETON[card.key])} />}
            >
              <card.Card ctx={ctx} />
            </Suspense>
          );
          // Review M3: under the greeting, a department-level person is told the figures
          // below are property-wide.
          if (card.key !== "header") return body;
          return (
            <div className="flex flex-col gap-5 md:gap-6">
              {body}
              {/* On larger screens the header's landscape scene runs behind this note, so it
                  sits on a solid card: the info tint alone is see-through. */}
              {propertyNote ? (
                <div data-property-note className="bg-surface rounded-md">
                  <Alert tone="info" live={false} title={t("propertyWide.title")}>
                    {t("propertyWide.body")}
                  </Alert>
                </div>
              ) : null}
            </div>
          );
        }}
      />
      {/* After the last card (owner 12/12/2026: not under the tiles). */}
      <div className="pt-5 md:hidden print:hidden">{customisePhone}</div>
    </CustomiseBoard>
  );
}
