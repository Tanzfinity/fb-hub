import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Hourglass, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { SpaTabs } from "@/components/app-shell/section-tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { LIST_ICON_TONE } from "@/components/ui/list-row";
import Link from "@/components/ui/link";
import { SectionHeading } from "@/components/ui/section-heading";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatLongDate, formatTime, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { WaitlistForm, WaitlistStatusButtons } from "@/modules/spa/components/booking-forms";
import { loadPackages, loadSetupLists, loadWaitlist } from "@/modules/spa/data";
import { cn } from "@/lib/utils";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("spa.waitlist");
  return { title: t("title") };
}

/**
 * The spa waitlist: guests waiting for a day, from today on. Staff contact them by hand;
 * nothing is sent. Contact details show to people who can book only.
 */
export default async function SpaWaitlistPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/spa/waitlist">) {
  const [{ orgSlug }, sp] = await Promise.all([params, searchParams]);
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "spa");
  const t = await getTranslations("spa.waitlist");
  const ts = await getTranslations("spa");
  const base = `/app/${ws.organisation.slug}/spa`;
  const today = londonToday();
  const all = sp.show === "all";

  const { current } = await getCurrentProperty(ws);
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader kicker={formatLongDate(new Date())} title={t("title")} />
        <EmptyState icon={Sparkles} title={ts("noProperty")} />
      </div>
    );
  }
  const supabase = await createClient();
  const canBook = can(ws, "spa.book");
  const [list, setup, pkgs] = await Promise.all([
    loadWaitlist(ws, supabase, current.id, today, all, canBook),
    loadSetupLists(ws, supabase, current.id),
    loadPackages(ws, supabase, current.id),
  ]);
  const treatmentName = new Map(setup.treatments.map((tr) => [tr.id, tr.name]));
  const packageName = new Map(pkgs.packages.map((p) => [p.id, p.name]));
  const failed = list.failed || setup.failed || pkgs.failed;
  const window = (e: (typeof list.entries)[number]) =>
    e.earliest && e.latest
      ? t("between", { from: formatTime(e.earliest), to: formatTime(e.latest) })
      : e.earliest
        ? t("after", { time: formatTime(e.earliest) })
        : e.latest
          ? t("before", { time: formatTime(e.latest) })
          : t("anyTime");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={`${formatLongDate(new Date())} · ${current.name}`}
        title={t("title")}
        description={t("description")}
      />
      <SpaTabs ws={ws} />

      <section aria-labelledby="spa-waitlist" className="flex flex-col gap-3">
        <SectionHeading
          id="spa-waitlist"
          title={all ? t("listAll") : t("listOpen")}
          count={failed ? undefined : list.entries.length}
        />
        <Link
          href={`${base}/waitlist${all ? "" : "?show=all"}`}
          className="text-accent-text min-h-11 content-center self-start text-sm font-semibold sm:min-h-0"
        >
          {all ? t("showOpen") : t("showAll")}
        </Link>
        {failed ? (
          <Alert tone="danger">{ts("loadFailed")}</Alert>
        ) : list.entries.length ? (
          <ul
            aria-label={t("listOpen")}
            className="border-border bg-surface divide-border divide-y overflow-hidden rounded-[20px] border"
          >
            {list.entries.map((e) => (
              <li key={e.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
                <span
                  className={cn(
                    "inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] [&_svg]:size-4",
                    LIST_ICON_TONE.accent,
                  )}
                >
                  <Hourglass aria-hidden />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <p className="text-sm font-semibold break-words sm:text-[15px]">
                    {`${formatDate(e.on_date)} · ${e.guest_name}`}
                  </p>
                  <p className="text-muted-foreground text-[13px] break-words">
                    {[
                      e.treatment_id
                        ? treatmentName.get(e.treatment_id)
                        : e.package_id
                          ? packageName.get(e.package_id)
                          : t("anything"),
                      window(e),
                      list.contacts.get(e.id)?.guest_phone,
                      list.contacts.get(e.id)?.guest_email,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {list.contacts.get(e.id)?.notes ? (
                    <p className="text-muted-foreground text-[13px] break-words">
                      {list.contacts.get(e.id)?.notes}
                    </p>
                  ) : null}
                </div>
                <Badge tone={e.status === "open" ? "warning" : "neutral"}>
                  {t(`statuses.${e.status}`)}
                </Badge>
                {canBook ? (
                  <WaitlistStatusButtons
                    orgSlug={ws.organisation.slug}
                    entry={e}
                    name={e.guest_name}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={Hourglass} title={t("emptyTitle")} body={t("emptyBody")} />
        )}
      </section>

      {canBook ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("addTitle")}</CardTitle>
            <CardDescription>{t("addBody")}</CardDescription>
          </CardHeader>
          <CardContent>
            <WaitlistForm
              orgSlug={ws.organisation.slug}
              locationId={current.id}
              date={today}
              treatments={setup.treatments.filter((tr) => !tr.archived_at)}
              packages={pkgs.packages}
            />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
