import "server-only";
import { getTranslations } from "next-intl/server";
import type { Cell, Finding, ReportFile } from "@/lib/report-file/model";
import { formatDate } from "@/core/time";
import { DEFAULT_WINDOW, type ComplianceStatus } from "@/modules/staff/competency";
import { loadCompliance } from "@/modules/staff/competency-data";
import { reportBase, type BuildContext } from "./context";

const RANK: Record<ComplianceStatus, number> = { missing: 0, expired: 1, expiring: 2, valid: 3 };

/**
 * Required qualifications as they stand now, one line per person and qualification.
 * Red: missing or expired. Expiring soon is still held, so it is named but not red.
 */
export async function buildCertificates(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.certificates");
  const c = await getTranslations("competency");
  const { scope } = ctx;
  const data = await loadCompliance(ctx.ws, {
    locationId: scope.location === "all" ? null : (scope.locations[0]?.id ?? null),
    departmentId: null,
    roleId: null,
    gapsOnly: false,
    days: DEFAULT_WINDOW,
  });
  if (data.error) throw new Error("competency_compliance_items failed");
  const m = data.matrix;
  const lines: { cells: Cell[]; status: ComplianceStatus }[] = [];
  for (const r of m.rows)
    for (const col of m.columns) {
      const i = r.cells.get(col.id);
      if (!i) continue;
      lines.push({
        status: i.status,
        cells: [
          r.person.name,
          r.person.roleName,
          i.qualification_name,
          c(`status.${i.status}`),
          i.expires_on ? formatDate(i.expires_on) : "",
        ],
      });
    }
  lines.sort((a, b) => RANK[a.status] - RANK[b.status]);
  const tot = m.totals;
  const problems = tot.missing + tot.expired;
  const findings: Finding[] = [
    { text: t("findPeople", { compliant: tot.compliantPeople, people: tot.people }) },
  ];
  if (tot.missing) findings.push({ text: t("findMissing", { count: tot.missing }), problem: true });
  if (tot.expired) findings.push({ text: t("findExpired", { count: tot.expired }), problem: true });
  if (tot.expiring)
    findings.push({ text: t("findExpiring", { count: tot.expiring, days: DEFAULT_WINDOW }) });
  if (!problems && tot.people) findings.push({ text: t("findNone") });
  return {
    ...(await reportBase(ctx, {
      title: t("title"),
      about: t("about"),
      usesPeriod: false,
      glossary: [
        [c("status.missing"), t("g.missing")],
        [c("status.expired"), t("g.expired")],
        [c("status.expiring"), t("g.expiring", { days: DEFAULT_WINDOW })],
        [c("status.valid"), t("g.valid")],
      ],
    })),
    findings,
    figures: [
      { label: t("fig.compliant"), value: `${tot.compliantPeople} / ${tot.people}` },
      { label: c("status.missing"), value: String(tot.missing), problem: tot.missing > 0 },
      { label: c("status.expired"), value: String(tot.expired), problem: tot.expired > 0 },
      { label: c("status.expiring"), value: String(tot.expiring) },
    ],
    sections: [
      {
        heading: t("tableHeading"),
        columns: [
          { label: c("csv.person"), width: 2 },
          { label: c("csv.role"), width: 2 },
          { label: c("csv.qualification"), width: 3 },
          { label: c("csv.status") },
          { label: c("csv.expiresOn") },
        ],
        rows: lines.map((l) => l.cells),
        problems: lines.map((l) =>
          l.status === "missing" || l.status === "expired" ? [0, 2, 3] : undefined,
        ),
        empty: t("empty"),
      },
    ],
    problemCount: problems,
  };
}
