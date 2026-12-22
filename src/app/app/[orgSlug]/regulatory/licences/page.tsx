import { propertyLimits } from "@/core/property-limits";
import { DepartmentLimit } from "@/components/department-limit";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { FileBadge } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { GlassPanel } from "@/components/ui/glass-panel";
import { GlassRow, GlassRows } from "@/components/ui/glass-row";
import { SeeMoreLink } from "@/components/ui/see-more-link";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { listTeam } from "@/core/people";
import { ForbiddenError } from "@/core/permissions";
import { listMyProperties } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatLongDate, londonToday } from "@/core/time";
import { LicenceForm } from "@/modules/regulatory/components/licence-form";
import { loadLicences } from "@/modules/regulatory/licence-data";
import { licenceDue, type LicenceDue } from "@/modules/regulatory/licences";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("regulatory");
  return { title: t("licences.title") };
}

const dueTone = (due: LicenceDue) =>
  due.daysLeft < 0
    ? "overdue"
    : due.daysLeft <= 14
      ? "danger"
      : due.daysLeft <= 60
        ? "dueSoon"
        : "neutral";

/** The business's licences register, by property, with the next date that matters for each. */
export default async function LicencesPage({
  params,
}: PageProps<"/app/[orgSlug]/regulatory/licences">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "regulatory_intelligence");
  if (!can(ws, "regulatory.view")) throw new ForbiddenError("regulatory.view");
  const t = await getTranslations("regulatory");
  const root = `/app/${ws.organisation.slug}/regulatory`;
  const limits = await propertyLimits(ws);
  const manage = can(ws, "regulatory.licences") && limits.covers("licences", null);
  // Whether every licence is here: if not, the page says whose are missing.
  const seesAll = limits.wholeBusiness;

  const [licences, properties, team] = await Promise.all([
    loadLicences(ws).catch(() => null),
    listMyProperties(ws),
    manage ? listTeam(ws).catch(() => []) : Promise.resolve([]),
  ]);
  const today = londonToday();
  const placeName = new Map(properties.map((p) => [p.id, p.name]));
  const groups = new Map<string, NonNullable<typeof licences>>();
  for (const l of licences ?? []) {
    const key = l.location_id ? (placeName.get(l.location_id) ?? "—") : t("licences.wholeBusiness");
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }

  // "Due soon": every licence with a date that matters, nearest (or passed) first; top three.
  const dated = (licences ?? [])
    .map((l) => ({
      l,
      due: licenceDue(
        { expiresOn: l.expires_on, nextDateOn: l.next_date_on, status: l.status },
        today,
      ),
    }))
    .filter((x): x is { l: (typeof x)["l"]; due: LicenceDue } => x.due !== null)
    .sort((a, b) => a.due.daysLeft - b.due.daysLeft);
  const soon = dated.slice(0, 3);
  const panel =
    licences && licences.length > 0 ? (
      <GlassPanel
        kicker={t("licences.dueSoonKicker")}
        title={t("licences.dueSoonTitle")}
        count={dated.length}
        footer={<SeeMoreLink href="#licence-list" total={dated.length} shown={soon.length} />}
      >
        {soon.length === 0 ? (
          <p className="text-sm">{t("licences.nothingDue")}</p>
        ) : (
          <GlassRows>
            {soon.map(({ l, due }) => (
              <GlassRow
                key={l.id}
                href={`${root}/licences/${l.id}`}
                icon={FileBadge}
                title={`${t(`licences.types.${l.type}`)}${l.reference ? ` · ${l.reference}` : ""}`}
                meta={
                  l.location_id
                    ? (placeName.get(l.location_id) ?? undefined)
                    : t("licences.wholeBusiness")
                }
                status={{
                  label:
                    due.daysLeft < 0
                      ? t("licences.duePassed", { date: formatDate(due.on) })
                      : t(`licences.due.${due.kind}`, { date: formatDate(due.on) }),
                  tone: dueTone(due),
                }}
              />
            ))}
          </GlassRows>
        )}
      </GlassPanel>
    ) : undefined;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={formatLongDate(new Date())}
        title={t("licences.title")}
        description={t("licences.description")}
        back={{ href: root, label: t("workspace.back") }}
        visual={panel}
      />
      {seesAll ? null : <DepartmentLimit area="licences" failed={limits.failed} />}
      {licences === null ? (
        <Alert tone="danger">{t("loadError")}</Alert>
      ) : licences.length === 0 ? (
        <Card>
          <EmptyState icon={FileBadge} title={t("licences.empty")} body={t("licences.emptyBody")} />
        </Card>
      ) : (
        [...groups].map(([place, list], i) => (
          <section
            key={place}
            id={i === 0 ? "licence-list" : undefined}
            className="flex scroll-mt-24 flex-col gap-3"
          >
            <h2 className="text-lg font-bold">{place}</h2>
            <ul className="grid gap-3 md:grid-cols-2">
              {list.map((l) => {
                const due = licenceDue(
                  { expiresOn: l.expires_on, nextDateOn: l.next_date_on, status: l.status },
                  today,
                );
                return (
                  <li key={l.id}>
                    <Card className="flex h-full flex-col gap-2 p-4">
                      <Link
                        href={`${root}/licences/${l.id}`}
                        className="hover:text-accent-text inline-flex min-h-11 items-center text-[15px] font-semibold hover:underline"
                      >
                        {t(`licences.types.${l.type}`)}
                        {l.reference ? ` · ${l.reference}` : ""}
                      </Link>
                      <p className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
                        <Badge tone={l.status === "active" ? "success" : "neutral"}>
                          {t(`licences.statuses.${l.status}`)}
                        </Badge>
                        {due ? (
                          <Badge tone={dueTone(due)}>
                            {due.daysLeft < 0
                              ? t("licences.duePassed", { date: formatDate(due.on) })
                              : t(`licences.due.${due.kind}`, { date: formatDate(due.on) })}
                          </Badge>
                        ) : (
                          <span>{t("licences.nothingDue")}</span>
                        )}
                        {l.holder_name ? <span>{l.holder_name}</span> : null}
                      </p>
                    </Card>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
      {manage ? (
        <Card>
          <CardContent className="p-5">
            <details>
              <summary className="min-h-11 cursor-pointer content-center font-semibold">
                {t("licences.addTitle")}
              </summary>
              <div className="mt-3">
                <LicenceForm
                  orgSlug={ws.organisation.slug}
                  properties={properties.filter((p) => limits.covers("licences", p.id))}
                  people={team.map((m) => ({ membershipId: m.membershipId, name: m.name }))}
                />
              </div>
            </details>
          </CardContent>
        </Card>
      ) : null}
      <p className="text-muted-foreground text-xs">{t("notLegalAdvice")}</p>
    </div>
  );
}
