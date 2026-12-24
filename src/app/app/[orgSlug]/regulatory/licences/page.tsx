import { propertyLimits } from "@/core/property-limits";
import { DepartmentLimit } from "@/components/department-limit";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHead,
} from "@/components/ui/data-table";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { BoxBody } from "@/components/ui/open-row";
import { TableScroll } from "@/components/ui/table-scroll";
import { TintBox } from "@/components/ui/tint-box";
import { listTeam } from "@/core/people";
import { ForbiddenError } from "@/core/permissions";
import { listMyProperties } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { cn } from "@/lib/utils";
import { LicenceForm } from "@/modules/regulatory/components/licence-form";
import { loadLicences } from "@/modules/regulatory/licence-data";
import { licenceDue } from "@/modules/regulatory/licences";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("regulatory");
  return { title: t("licences.title") };
}

/** The business's licences register in one table, the nearest (or passed) date first. */
export default async function LicencesPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/regulatory/licences">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "regulatory_intelligence");
  if (!can(ws, "regulatory.view")) throw new ForbiddenError("regulatory.view");
  const t = await getTranslations("regulatory");
  const tc = await getTranslations("common");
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
  const rows = (licences ?? [])
    .map((l) => ({
      l,
      due: licenceDue(
        { expiresOn: l.expires_on, nextDateOn: l.next_date_on, status: l.status },
        today,
      ),
    }))
    .sort(
      (a, b) =>
        (a.due?.daysLeft ?? Number.MAX_SAFE_INTEGER) - (b.due?.daysLeft ?? Number.MAX_SAFE_INTEGER),
    );
  const adding = manage && sp.new === "1";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("licences.title")}
        description={t("licences.description")}
        back={{ href: root, label: t("workspace.back") }}
        actions={
          manage && !adding ? (
            <Button asChild>
              <Link href={`${root}/licences?new=1`}>{t("licences.addTitle")}</Link>
            </Button>
          ) : undefined
        }
      />
      {seesAll ? null : <DepartmentLimit area="licences" failed={limits.failed} />}
      {adding ? (
        <TintBox heading="h2" tone="mauve" title={t("licences.addTitle")}>
          <BoxBody>
            <LicenceForm
              orgSlug={ws.organisation.slug}
              properties={properties.filter((p) => limits.covers("licences", p.id))}
              people={team.map((m) => ({ membershipId: m.membershipId, name: m.name }))}
            />
            <Button asChild variant="secondary" className="self-start">
              <Link href={`${root}/licences`}>{tc("cancel")}</Link>
            </Button>
          </BoxBody>
        </TintBox>
      ) : null}
      {licences === null ? (
        <Alert tone="danger">{t("loadError")}</Alert>
      ) : (
        <TintBox
          heading="h2"
          id="licence-list"
          className="scroll-mt-24"
          tone="peach"
          title={t("licences.title")}
          count={rows.length}
        >
          {rows.length === 0 ? (
            <EmptyState title={t("licences.empty")} body={t("licences.emptyBody")} />
          ) : (
            <TableScroll label={t("licences.title")}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("licences.licence")}</TableHead>
                    <TableHead>{t("licences.renewal")}</TableHead>
                    <TableHead>{t("licences.fields.status")}</TableHead>
                    <TableHead>{t("licences.fields.property")}</TableHead>
                    <TableHead>{t("licences.fields.holderName")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map(({ l, due }) => (
                    <TableRow key={l.id}>
                      <TableRowHead>
                        <Link
                          href={`${root}/licences/${l.id}`}
                          className="inline-flex min-h-11 items-center underline-offset-4 hover:underline sm:min-h-0"
                        >
                          {t(`licences.types.${l.type}`)}
                          {l.reference ? ` · ${l.reference}` : ""}
                        </Link>
                      </TableRowHead>
                      <TableCell>
                        {!due ? (
                          <span className="text-muted-foreground">{t("licences.nothingDue")}</span>
                        ) : (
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
                        )}
                      </TableCell>
                      <TableCell>{t(`licences.statuses.${l.status}`)}</TableCell>
                      <TableCell>
                        {l.location_id
                          ? (placeName.get(l.location_id) ?? "—")
                          : t("licences.wholeBusiness")}
                      </TableCell>
                      <TableCell>{l.holder_name ?? "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableScroll>
          )}
        </TintBox>
      )}
      <p className="text-muted-foreground text-xs">{t("notLegalAdvice")}</p>
    </div>
  );
}
