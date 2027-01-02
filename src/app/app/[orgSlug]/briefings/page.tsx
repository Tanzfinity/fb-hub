import { monthView } from "@/core/month-view";
import { MonthSteps } from "@/components/app-shell/month-steps";
import { fetchRecent } from "@/lib/supabase/fetch-all";
import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { Megaphone, PenLine } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { unreadBriefings } from "@/core/hero-figures";
import { addDays, formatDate, londonToday } from "@/core/time";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("briefings");
  return { title: t("title") };
}

/** The strip colour of each group, in the pictures' order. */
const GROUP_TONE = { upcoming: "cream", today: "peach", earlier: "mauve" } as const;

export default async function BriefingsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/briefings">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "briefings");
  const t = await getTranslations("briefings");
  const tc = await getTranslations("common");
  const base = `/app/${ws.organisation.slug}/briefings`;
  const publisher = can(ws, "briefings.publish");
  const today = londonToday();

  const months = monthView({
    month: (await searchParams).month,
    since: ws.organisation.created_at,
    path: base,
  });
  const { month } = months;

  const supabase = await createClient();
  const [briefingsRes, mineRes, { data: locations }] = await Promise.all([
    fetchRecent(month ? null : 60, (a, b) => {
      const q = supabase
        .from("briefings")
        .select("id, location_id, briefing_date, title, requires_ack, archived_at, published_by")
        .eq("organisation_id", ws.organisation.id)
        .is("archived_at", null)
        .gte("briefing_date", month ? month.first : addDays(today, -14));
      return (month ? q.lt("briefing_date", month.after) : q)
        .order("briefing_date", { ascending: false })
        .order("published_at", { ascending: false })
        .order("id")
        .range(a, b);
    }),
    supabase
      .from("briefing_acknowledgements")
      .select("briefing_id")
      .eq("organisation_id", ws.organisation.id)
      .eq("user_id", ws.user.id)
      // Newest first, so the 1,000-row cap never drops recent confirmations.
      .order("acknowledged_at", { ascending: false })
      .limit(500),
    loaded(supabase.from("locations").select("id, name").eq("organisation_id", ws.organisation.id)),
  ]);
  const briefings = briefingsRes.data;
  const read = new Set((mineRes.data ?? []).map((a) => a.briefing_id));
  const site = new Map((locations ?? []).map((l) => [l.id, l.name]));
  const groups = [
    { key: "upcoming" as const, items: (briefings ?? []).filter((b) => b.briefing_date > today) },
    { key: "today" as const, items: (briefings ?? []).filter((b) => b.briefing_date === today) },
    { key: "earlier" as const, items: (briefings ?? []).filter((b) => b.briefing_date < today) },
  ].filter((g) => g.items.length > 0);
  // The groups keep the query's order, so the first unread one is the first on the page.
  // Authors cannot confirm their own briefings, so those are left out (as in the Action Centre).
  const toRead = unreadBriefings(
    groups.flatMap((g) => g.items),
    read,
    ws.user.id,
  );
  // Without my confirmations, "To read" and "Read" would be guesses: the rows show neither.
  const readKnown = !mineRes.error;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={publisher ? t("descriptionManager") : t("descriptionStaff")}
        actions={
          publisher ? (
            <Button asChild>
              <Link href={`${base}/new`}>
                <PenLine aria-hidden />
                {t("publish")}
              </Link>
            </Button>
          ) : undefined
        }
      />

      <div id="briefings" className="flex scroll-mt-24 flex-col gap-6">
        <MonthSteps view={months} />
        {briefingsRes.error ? (
          <Alert tone="danger">{t("loadError")}</Alert>
        ) : groups.length === 0 ? (
          <EmptyState
            icon={Megaphone}
            title={month ? tc("months.none") : t("none")}
            body={month ? undefined : t("noneBody")}
          />
        ) : (
          groups.map((g) => (
            <ListRows
              key={g.key}
              title={t(`groups.${g.key}`)}
              count={g.items.length}
              tone={GROUP_TONE[g.key]}
            >
              {g.items.map((b) => {
                // The same rule as the Action Centre: authors cannot confirm their own briefings.
                const unread = readKnown && toRead.includes(b);
                return (
                  <ListRow
                    key={b.id}
                    href={`${base}/${b.id}`}
                    tone={unread ? "warning" : "accent"}
                    title={b.title}
                    fullTitle
                    meta={[
                      formatDate(b.briefing_date),
                      b.location_id ? site.get(b.location_id) : t("everyProperty"),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    trailing={
                      b.requires_ack && readKnown ? (
                        unread ? (
                          <Badge tone="warning">{t("unread")}</Badge>
                        ) : (
                          <Badge tone="success">{t("read")}</Badge>
                        )
                      ) : null
                    }
                  />
                );
              })}
            </ListRows>
          ))
        )}
      </div>
    </div>
  );
}
