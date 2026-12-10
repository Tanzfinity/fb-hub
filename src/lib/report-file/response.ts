import { toCsvText } from "./csv";
import type { ReportFile, ReportFormat } from "./model";
import { toPdfBytes } from "./pdf";
import { toXlsxBuffer } from "./xlsx";

const TYPES: Record<ReportFormat, string> = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
};

/** The download: the file in the asked format, as an attachment, never cached. */
export async function reportResponse(
  r: ReportFile,
  format: ReportFormat,
  baseName: string,
): Promise<Response> {
  const name = `${baseName.replace(/[^A-Za-z0-9._-]+/g, "-")}.${format}`;
  const body: BodyInit =
    format === "csv"
      ? `﻿${toCsvText(r)}`
      : format === "xlsx"
        ? new Uint8Array(await toXlsxBuffer(r))
        : new Uint8Array(await toPdfBytes(r));
  return new Response(body, {
    headers: {
      "Content-Type": TYPES[format],
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
