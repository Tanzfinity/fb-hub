import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { ShowMoreRows } from "@/components/ui/show-more";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/app-shell/page-header";
import { WorkforceTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { Label, Select } from "@/components/ui/form-controls";
import { TableScroll } from "@/components/ui/table-scroll";
import {
  Table,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHead,
} from "@/components/ui/data-table";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import {
  WINDOW_DAYS,
  complianceQuery,
  isCompliant,
  parseComplianceFilter,
  type ComplianceStatus,
} from "@/modules/staff/competency";
import { loadCompliance } from "@/modules/staff/competency-data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("competency");
  return { title: t("title") };
}

const TONE: Record<ComplianceStatus, "success" | "warning" | "danger"> = {
  valid: "success",
  expiring: "warning",
  expired: "danger",
  missing: "danger",
};

/**
 * Qualification compliance: people × the qualifications their role or department requires,
 * with each one valid, expiring soon, expired or missing. Records of qualifications obtained
 * elsewhere only. The database lists only people the viewer may see (staff.view, with the
 * location and department scope); the filters narrow that list.
 */
export default async function CompetencyCompliancePage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/staff/competency">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  if (!can(ws, "staff.view")) notFound();
  const t = await getTranslations("competency");
  const f = parseComplianceFilter(await searchParams);
  const base = `/app/${ws.organisation.slug}/staff`;
  const data = await loadCompliance(ws, f);
  const { matrix } = data;
  const manage = can(ws, "staff.manage");
  const filtered = Boolean(f.locationId || f.departmentId || f.roleId || f.gapsOnly);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <>
            {matrix.rows.length && !data.error && data.typeCount && data.requirementCount ? (
              <Button asChild variant="secondary">
                <a href={`${base}/competency/export${complianceQuery(f)}`} download>
                  {t("export")}
                </a>
              </Button>
            ) : null}
            {manage ? (
              <Button asChild variant="secondary">
                <Link href={`${base}/competency/setup`}>{t("setupLink")}</Link>
              </Button>
            ) : null}
          </>
        }
      />
      <WorkforceTabs ws={ws} />

      <form method="get" className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:flex">
        <div className="flex min-w-0 flex-col gap-1 lg:flex-1">
          <Label htmlFor="cc-location">{t("filters.location")}</Label>
          <Select id="cc-location" name="location" defaultValue={f.locationId ?? ""}>
            <option value="">{t("filters.all")}</option>
            {data.locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex min-w-0 flex-col gap-1 lg:flex-1">
          <Label htmlFor="cc-department">{t("filters.department")}</Label>
          <Select id="cc-department" name="department" defaultValue={f.departmentId ?? ""}>
            <option value="">{t("filters.all")}</option>
            {data.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex min-w-0 flex-col gap-1 lg:flex-1">
          <Label htmlFor="cc-role">{t("filters.role")}</Label>
          <Select id="cc-role" name="role" defaultValue={f.roleId ?? ""}>
            <option value="">{t("filters.all")}</option>
            {data.roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex min-w-0 flex-col gap-1 lg:flex-1">
          <Label htmlFor="cc-days">{t("filters.days")}</Label>
          <Select id="cc-days" name="days" defaultValue={String(f.days)}>
            {WINDOW_DAYS.map((d) => (
              <option key={d} value={d}>
                {t("filters.daysOption", { days: d })}
              </option>
            ))}
          </Select>
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            name="gaps"
            value="1"
            defaultChecked={f.gapsOnly}
            className="accent-primary size-5 shrink-0"
          />
          {t("filters.gapsOnly")}
        </label>
        <Button type="submit" variant="secondary">
          {t("filters.show")}
        </Button>
      </form>

      {data.error ? (
        // Nothing partial is shown: an incomplete team would look like "nobody has gaps".
        <Alert tone="danger">{t("loadError")}</Alert>
      ) : data.typeCount === 0 || data.requirementCount === 0 ? (
        <EmptyState
          title={data.typeCount === 0 ? t("empty.noTypes") : t("empty.noRequirements")}
          body={manage ? t("empty.setUpHint") : t("empty.askManager")}
        />
      ) : (
        <>
          <p>
            {[
              [t("summary.people"), matrix.totals.people, false],
              [t("summary.compliant"), matrix.totals.compliantPeople, false],
              [t("summary.missing"), matrix.totals.missing, matrix.totals.missing > 0],
              [t("summary.expired"), matrix.totals.expired, matrix.totals.expired > 0],
              [t("summary.expiring", { days: f.days }), matrix.totals.expiring, false],
            ].map(([label, value, wrong], i) => (
              <span key={String(label)}>
                {i ? " · " : null}
                {label}:{" "}
                <strong className={cn("tabular-nums", wrong && "text-(--danger-text)")}>
                  {value}
                </strong>
              </span>
            ))}
          </p>

          <Card>
            <CardHeader>
              <CardTitle>{t("matrixTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {matrix.rows.length === 0 ? (
                <EmptyState title={filtered ? t("empty.noMatch") : t("empty.nobody")} />
              ) : (
                <>
                  <TableScroll>
                    <Table>
                      <caption className="sr-only">{t("matrixCaption")}</caption>
                      <TableHeader>
                        <tr>
                          <TableHead className="text-muted-foreground p-2">{t("person")}</TableHead>
                          <TableHead className="text-muted-foreground p-2">
                            {t("overall")}
                          </TableHead>
                          {matrix.columns.map((c) => (
                            <TableHead key={c.id} className="p-2 font-semibold">
                              {c.name}
                            </TableHead>
                          ))}
                        </tr>
                      </TableHeader>
                      <ShowMoreRows as="tbody" columns={matrix.columns.length + 2}>
                        {matrix.rows.map((r) => (
                          <TableRow key={r.person.membershipId}>
                            <TableRowHead className="p-2 whitespace-nowrap">
                              <Link
                                href={`${base}/${r.person.membershipId}?tab=qualifications`}
                                className="hover:underline"
                              >
                                {r.person.name}
                              </Link>
                              <span className="text-muted-foreground block text-sm font-normal">
                                {r.person.roleName}
                              </span>
                            </TableRowHead>
                            <TableCell className="p-2">
                              {isCompliant(r.counts) ? (
                                <Badge tone="success">{t("compliant")}</Badge>
                              ) : (
                                <Badge tone="danger">
                                  {t("gaps", { count: r.counts.missing + r.counts.expired })}
                                </Badge>
                              )}
                            </TableCell>
                            {matrix.columns.map((c) => {
                              const i = r.cells.get(c.id);
                              return (
                                <TableCell key={c.id} className="p-2 align-top">
                                  {i ? (
                                    <span className="flex flex-col items-start gap-0.5">
                                      <Badge tone={TONE[i.status]}>{t(`status.${i.status}`)}</Badge>
                                      {i.expires_on ? (
                                        <span className="text-muted-foreground text-sm whitespace-nowrap">
                                          {formatDate(i.expires_on)}
                                        </span>
                                      ) : null}
                                    </span>
                                  ) : (
                                    <span className="text-muted-foreground text-sm">
                                      {t("status.notRequired")}
                                    </span>
                                  )}
                                </TableCell>
                              );
                            })}
                          </TableRow>
                        ))}
                      </ShowMoreRows>
                    </Table>
                  </TableScroll>
                </>
              )}
            </CardContent>
          </Card>
        </>
      )}
      <p className="text-muted-foreground text-sm">{t("disclaimer")}</p>
    </div>
  );
}
