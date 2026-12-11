import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { FileBadge } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { listTeam } from "@/core/people";
import { ForbiddenError } from "@/core/permissions";
import { listMyProperties } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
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
  const manage = can(ws, "regulatory.licences");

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

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("licences.title")}
        description={t("licences.description")}
        back={{ href: root, label: t("workspace.back") }}
      />
      {licences === null ? (
        <Alert tone="danger">{t("loadError")}</Alert>
      ) : licences.length === 0 ? (
        <Card>
          <EmptyState icon={FileBadge} title={t("licences.empty")} body={t("licences.emptyBody")} />
        </Card>
      ) : (
        [...groups].map(([place, list]) => (
          <section key={place} className="flex flex-col gap-3">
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
                  properties={properties}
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
