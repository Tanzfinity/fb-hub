import "server-only";
import { getTranslations } from "next-intl/server";
import { exportNotRecorded, logExport, type ExportKind } from "@/core/export-audit";
import type { Workspace } from "@/core/tenancy";
import {
  parseFormat,
  rowCount,
  type ReportFile,
  type ReportFormat,
  type ReportLabels,
} from "@/lib/report-file/model";
import { reportResponse } from "@/lib/report-file/response";

/** `?format=` as a format, or a 400 response to return straight away (nothing logged). */
export function formatOr400(value: string | null): ReportFormat | Response {
  return parseFormat(value) ?? new Response(null, { status: 400 });
}

/** Records the download (format and rows) first; sends the file only if that was recorded. */
export async function deliverReportWith(
  log: (format: ReportFormat, rows: number) => Promise<boolean>,
  report: ReportFile,
  format: ReportFormat,
  baseName: string,
): Promise<Response> {
  if (!(await log(format, rowCount(report)))) return exportNotRecorded();
  return reportResponse(report, format, baseName);
}

/** The PDF's own words in the person's language. */
export async function reportLabels(): Promise<ReportLabels> {
  const t = await getTranslations("reportFile");
  return {
    generatedOn: t("generatedOn"),
    page: t("page", { n: "{n}", m: "{m}" }),
    about: t("about"),
    findings: t("findings"),
    figures: t("figures"),
    glossary: t("glossary"),
  };
}

/** Logs the download in the audit log (refused if that fails) and sends the file. */
export function deliverReport(
  ws: Workspace,
  kind: ExportKind,
  detail: { week?: string; from?: string; to?: string; locationId?: string | null },
  report: ReportFile,
  format: ReportFormat,
  baseName: string,
): Promise<Response> {
  return deliverReportWith(
    (f, rows) => logExport(ws, kind, { ...detail, format: f, rows }),
    report,
    format,
    baseName,
  );
}
