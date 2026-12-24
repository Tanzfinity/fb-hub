import { propertyLimits } from "@/core/property-limits";
import { runsLicence } from "@/core/department-limits";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { listTeam } from "@/core/people";
import { ForbiddenError } from "@/core/permissions";
import { listMyProperties } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { ConditionList } from "@/modules/regulatory/components/condition-list";
import { LicenceCopy } from "@/modules/regulatory/components/licence-copy";
import { COPY_LABELS } from "@/modules/regulatory/licence-copy-labels";
import { LicenceForm } from "@/modules/regulatory/components/licence-form";
import { loadControlOptions } from "@/modules/regulatory/controls";
import { loadLicence } from "@/modules/regulatory/licence-data";
import { licenceDue } from "@/modules/regulatory/licences";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("regulatory");
  return { title: t("licences.title") };
}

/** One licence: its facts and next date, the conditions written on it with their checks, the law it comes from and the scanned copy. */
export default async function LicencePage({
  params,
}: PageProps<"/app/[orgSlug]/regulatory/licences/[id]">) {
  const { orgSlug, id } = await params;
  if (!UUID.test(id)) notFound();
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "regulatory_intelligence");
  if (!can(ws, "regulatory.view")) throw new ForbiddenError("regulatory.view");
  const t = await getTranslations("regulatory");
  const root = `/app/${ws.organisation.slug}/regulatory`;
  const limits = await propertyLimits(ws);

  const loaded = await Promise.all([
    loadLicence(ws, id),
    loadControlOptions(ws),
    listMyProperties(ws),
    can(ws, "regulatory.licences") ? listTeam(ws).catch(() => []) : Promise.resolve([]),
  ]).catch(() => null);
  if (!loaded) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          title={t("licences.title")}
          back={{ href: `${root}/licences`, label: t("licences.title") }}
        />
        <Alert tone="danger">{t("loadError")}</Alert>
      </div>
    );
  }
  const [detail, options, properties, team] = loaded;
  if (!detail) notFound();
  const { licence, conditions, items } = detail;
  const manage = can(ws, "regulatory.licences") && runsLicence(limits, detail.licence.location_id);
  const due = licenceDue(
    { expiresOn: licence.expires_on, nextDateOn: licence.next_date_on, status: licence.status },
    londonToday(),
  );
  const place = licence.location_id
    ? (properties.find((p) => p.id === licence.location_id)?.name ?? "—")
    : t("licences.wholeBusiness");
  const facts: [string, string][] = [
    [t("licences.fields.property"), place],
    [t("licences.fields.reference"), licence.reference ?? "—"],
    [t("licences.fields.authority"), licence.issuing_authority ?? "—"],
    [t("licences.fields.holderName"), licence.holder_name ?? "—"],
    [t("licences.fields.granted"), licence.granted_on ? formatDate(licence.granted_on) : "—"],
    [
      t("licences.fields.expires"),
      licence.expires_on ? formatDate(licence.expires_on) : t("licences.noExpiry"),
    ],
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`${t(`licences.types.${licence.type}`)}${licence.reference ? ` · ${licence.reference}` : ""}`}
        back={{ href: `${root}/licences`, label: t("licences.title") }}
      />
      <Card>
        <CardContent className="flex flex-col gap-4 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={licence.status === "active" ? "success" : "neutral"}>
              {t(`licences.statuses.${licence.status}`)}
            </Badge>
            {due ? (
              <Badge
                tone={due.daysLeft < 0 ? "overdue" : due.daysLeft <= 60 ? "dueSoon" : "neutral"}
              >
                {due.daysLeft < 0
                  ? t("licences.duePassed", { date: formatDate(due.on) })
                  : t(`licences.due.${due.kind}`, { date: formatDate(due.on) })}
              </Badge>
            ) : null}
          </div>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {facts.map(([label, value]) => (
              <div key={label} className="flex flex-col gap-0.5">
                <dt className="text-muted-foreground text-xs font-semibold">{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {licence.notes ? <p className="text-sm whitespace-pre-line">{licence.notes}</p> : null}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-col gap-3 p-5">
          <h2 className="text-base font-bold">{t("licences.conditionsTitle")}</h2>
          <ConditionList
            orgSlug={ws.organisation.slug}
            licenceId={licence.id}
            conditions={conditions}
            options={options}
            canEdit={manage}
          />
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardContent className="flex flex-col gap-3 p-5">
            <h2 className="text-base font-bold">{t("licences.lawTitle")}</h2>
            {items.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t("licences.noLaw")}</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {items.map((i) => (
                  <li key={i.id}>
                    <Link
                      href={`${root}/item/${i.id}`}
                      className="text-accent-text inline-flex min-h-11 items-center text-sm font-semibold hover:underline"
                    >
                      {i.title}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex flex-col gap-3 p-5">
            <h2 className="text-base font-bold">{t("licences.copyTitle")}</h2>
            <LicenceCopy
              orgSlug={ws.organisation.slug}
              orgId={ws.organisation.id}
              licenceId={licence.id}
              hasCopy={Boolean(licence.file_path)}
              canUpload={manage}
              labels={
                Object.fromEntries(
                  COPY_LABELS.map((k) => [
                    k,
                    ["noFile", "fileType", "fileSize", "upload"].includes(k)
                      ? t(`licences.errors.${k}`)
                      : t(`licences.${k}`),
                  ]),
                ) as Record<(typeof COPY_LABELS)[number], string>
              }
            />
          </CardContent>
        </Card>
      </div>

      {manage ? (
        <Card>
          <CardContent className="p-5">
            <details>
              <summary className="min-h-11 cursor-pointer content-center font-semibold">
                {t("licences.editTitle")}
              </summary>
              <div className="mt-3">
                <LicenceForm
                  orgSlug={ws.organisation.slug}
                  properties={properties.filter((p) => limits.covers("licences", p.id))}
                  people={team.map((m) => ({ membershipId: m.membershipId, name: m.name }))}
                  licence={licence}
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
