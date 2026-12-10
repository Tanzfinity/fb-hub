import { describe, expect, it, vi } from "vitest";
import type { ReportFile } from "@/lib/report-file/model";
import { deliverReportWith, formatOr400 } from "./report-download";

vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn() }));
vi.mock("@/core/export-audit", () => ({
  logExport: vi.fn(),
  exportNotRecorded: () => new Response("not recorded", { status: 503 }),
}));

const report: ReportFile = {
  title: "Timesheets",
  business: "Oakmere",
  meta: [],
  sections: [{ columns: [{ label: "Name" }], rows: [["A"], ["B"]] }],
  generatedAt: new Date("2026-12-10T12:00:00Z"),
};

describe("formatOr400", () => {
  it("returns the format, or a 400 response for anything else", () => {
    expect(formatOr400("pdf")).toBe("pdf");
    expect(formatOr400(null)).toBe("csv");
    const bad = formatOr400("exe");
    expect(bad).toBeInstanceOf(Response);
    expect((bad as Response).status).toBe(400);
  });
});

describe("deliverReportWith", () => {
  it("logs the format and row count before sending the file", async () => {
    const log = vi.fn().mockResolvedValue(true);
    const res = await deliverReportWith(log, report, "pdf", "timesheets-2026-12-07");
    expect(log).toHaveBeenCalledWith("pdf", 2);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
  });
  it("refuses with 503 and no file when the log cannot be written", async () => {
    const res = await deliverReportWith(vi.fn().mockResolvedValue(false), report, "xlsx", "x");
    expect(res.status).toBe(503);
    expect(res.headers.get("Content-Disposition")).toBeNull();
  });
});
