import { propertyLimits } from "@/core/property-limits";
import { runsLicence } from "@/core/department-limits";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";
import { BoxBody, FACT_UNDER, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import Link from "@/components/ui/link";
import { listTeam } from "@/core/people";
import { ForbiddenError } from "@/core/permissions";
import { listMyProperties } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { cn } from "@/lib/utils";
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
      <TintBox
        heading="h2"
        tone="peach"
        title={t("licences.factsTitle")}
        count={
          due ? (
            <span
              className={cn(
                due.daysLeft <= 60 && "font-bold",
                due.daysLeft <= 14 && "text-(--danger-text)",
              )}
            >
              {due.daysLeft < 0
                ? t("licences.duePassed", { date: formatDate(due.on) })
                : t(`licences.due.${due.kind}`, { date: formatDate(due.on) })}
            </span>
          ) : undefined
        }
      >
        <FactRows
          phoneFit
          className={FACT_UNDER}
          facts={[
            {
              label: t("licences.fields.status"),
              value: t(`licences.statuses.${licence.status}`),
            },
            ...facts.map(([label, value]) => ({ label, value })),
            {
              label: t("licences.lawTitle"),
              value:
                items.length === 0 ? (
                  <span className="text-muted-foreground font-normal">{t("licences.noLaw")}</span>
                ) : (
                  <ul>
                    {items.map((i) => (
                      <li key={i.id}>
                        <Link
                          href={`${root}/item/${i.id}`}
                          className="text-accent-text inline-flex min-h-11 items-center hover:underline sm:min-h-0"
                        >
                          {i.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                ),
            },
          ]}
        />
        {licence.notes ? (
          <BoxBody>
            <p className="whitespace-pre-line">{licence.notes}</p>
          </BoxBody>
        ) : null}
        <OpenRows>
          <OpenRow
            title={t("licences.copyTitle")}
            meta={licence.file_path ? undefined : t("licences.noCopy")}
          >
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
          </OpenRow>
          {manage ? (
            <OpenRow title={t("licences.editTitle")}>
              <LicenceForm
                orgSlug={ws.organisation.slug}
                properties={properties.filter((p) => limits.covers("licences", p.id))}
                people={team.map((m) => ({ membershipId: m.membershipId, name: m.name }))}
                licence={licence}
              />
            </OpenRow>
          ) : null}
        </OpenRows>
      </TintBox>

      <TintBox
        heading="h2"
        tone="mauve"
        title={t("licences.conditionsTitle")}
        count={conditions.length}
      >
        <ConditionList
          orgSlug={ws.organisation.slug}
          licenceId={licence.id}
          conditions={conditions}
          options={options}
          canEdit={manage}
        />
      </TintBox>
      <p className="text-muted-foreground text-xs">{t("notLegalAdvice")}</p>
    </div>
  );
}
