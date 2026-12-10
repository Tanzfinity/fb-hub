import "server-only";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { Finding, ReportFile } from "@/lib/report-file/model";
import { supplierAttention, type SupplierStatus } from "@/modules/food-safety/suppliers/rules";
import type { BuildContext } from "./context";
import { planRowProblems } from "./haccp-rows";
import { check, day, listReport, locationIds, periodIso, reportToday, type ListRow } from "./list";

type Version = {
  id: string;
  location_id: string;
  version_no: number;
  published_at: string | null;
  review_due_on: string | null;
};
type Monitor = {
  ccp_id: string;
  expected: number;
  recorded: number;
  out_of_range: number;
  missed_cleaning: number;
  rejected_deliveries: number;
};

const APPROVED = new Set(["approved", "conditional"]);

/**
 * HACCP and suppliers: each property's published plan and its review date, how each critical
 * control point was monitored in the period, the supplier list's approval state, and
 * deliveries taken from suppliers that were not approved. Problems are in red.
 */
export async function buildHaccpSuppliers(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.haccp");
  const supabase = await createClient();
  const org = ctx.ws.organisation.id;
  const ids = locationIds(ctx);
  const today = reportToday(ctx);
  const { start, end } = periodIso(ctx);
  const none = { data: [], error: null };

  const [versions, suppliers, docs, deliveries] = await Promise.all([
    ids.length
      ? supabase
          .from("fs_haccp_versions")
          .select("id, location_id, version_no, published_at, review_due_on")
          .eq("organisation_id", org)
          .eq("status", "published")
          .in("location_id", ids)
      : Promise.resolve(none),
    fetchAll<{
      supplier_id: string;
      name: string;
      status: SupplierStatus;
      review_due_on: string | null;
    }>((a, b) =>
      supabase
        .from("fs_supplier_current")
        .select("supplier_id, name, status, review_due_on")
        .eq("organisation_id", org)
        .is("archived_at", null)
        .order("name")
        .order("supplier_id")
        .range(a, b),
    ),
    fetchAll<{ id: string; supplier_id: string; expires_on: string | null }>((a, b) =>
      supabase
        .from("fs_supplier_documents")
        .select("id, supplier_id, expires_on")
        .eq("organisation_id", org)
        .order("id")
        .range(a, b),
    ),
    ids.length
      ? fetchAll<{
          id: string;
          location_id: string;
          supplier_name: string;
          supplier_status_at_delivery: string | null;
          unapproved_reason: string | null;
          recorded_at: string;
        }>((a, b) =>
          supabase
            .from("fs_deliveries")
            .select(
              "id, location_id, supplier_name, supplier_status_at_delivery, unapproved_reason, recorded_at",
            )
            .eq("organisation_id", org)
            .in("location_id", ids)
            .not("supplier_id", "is", null)
            .gte("recorded_at", start)
            .lt("recorded_at", end)
            .order("recorded_at")
            .order("id")
            .range(a, b),
        )
      : Promise.resolve(none),
  ]);
  check("haccp", versions, suppliers, docs, deliveries);
  const published = (versions.data ?? []) as Version[];
  const versionIds = published.map((v) => v.id);

  // Steps, CCPs and monitoring for the published versions (one monitoring call per property).
  const [steps, ccps, ...monitoring] = await Promise.all([
    versionIds.length
      ? supabase
          .from("fs_haccp_steps")
          .select("id, version_id, position, name")
          .eq("organisation_id", org)
          .in("version_id", versionIds)
      : Promise.resolve({
          data: [] as { id: string; version_id: string; position: number; name: string }[],
          error: null,
        }),
    versionIds.length
      ? supabase
          .from("fs_haccp_ccps")
          .select("id, version_id, step_id, critical_limit")
          .eq("organisation_id", org)
          .in("version_id", versionIds)
      : Promise.resolve({
          data: [] as { id: string; version_id: string; step_id: string; critical_limit: string }[],
          error: null,
        }),
    ...published.map((v) =>
      supabase.rpc("fs_haccp_ccp_monitoring", {
        p_org: org,
        p_version: v.id,
        p_from: ctx.scope.from,
        p_to: ctx.scope.to,
      }),
    ),
  ]);
  check("haccp", steps, ccps, ...monitoring);
  const monitorBy = new Map<string, Monitor>();
  for (const m of monitoring)
    for (const r of (m.data ?? []) as Monitor[]) monitorBy.set(r.ccp_id, r);
  const problemsOf = (m: Monitor | undefined) =>
    m
      ? Math.max(m.expected - m.recorded, 0) +
        m.out_of_range +
        m.missed_cleaning +
        m.rejected_deliveries
      : 0;
  const stepBy = new Map((steps.data ?? []).map((s) => [s.id, s]));
  const versionBy = new Map(published.map((v) => [v.location_id, v]));

  // 1. Plans --------------------------------------------------------------------------------
  let noPlan = 0;
  let overdue = 0;
  let planProblems = 0;
  const planRows: ListRow[] = ctx.scope.locations.map((loc) => {
    const v = versionBy.get(loc.id) ?? null;
    const own = v ? (ccps.data ?? []).filter((c) => c.version_id === v.id) : [];
    const problems = own.reduce((s, c) => s + problemsOf(monitorBy.get(c.id)), 0);
    const bad = planRowProblems(
      { versionNo: v?.version_no ?? null, reviewDue: v?.review_due_on ?? null, problems },
      today,
    );
    if (!v) noPlan++;
    if (v?.review_due_on && v.review_due_on < today) overdue++;
    planProblems += problems;
    return {
      locationId: loc.id,
      cells: v
        ? [
            t("versionCell", { version: v.version_no }),
            day(v.published_at),
            day(v.review_due_on),
            own.length,
            problems,
          ]
        : [t("noPlan"), "", "", "", ""],
      bad,
    };
  });

  // 2. CCP monitoring ----------------------------------------------------------------------
  const ccpRows: ListRow[] = [...(ccps.data ?? [])]
    .sort((a, b) => {
      const va = published.find((v) => v.id === a.version_id)!.location_id;
      const vb = published.find((v) => v.id === b.version_id)!.location_id;
      return va === vb
        ? (stepBy.get(a.step_id)?.position ?? 0) - (stepBy.get(b.step_id)?.position ?? 0)
        : va.localeCompare(vb);
    })
    .map((c) => {
      const m = monitorBy.get(c.id);
      const expected = m?.expected ?? 0;
      const recorded = m?.recorded ?? 0;
      const bad: number[] = [];
      if (recorded < expected) bad.push(3);
      if (m?.out_of_range) bad.push(4);
      if (m?.missed_cleaning) bad.push(5);
      if (m?.rejected_deliveries) bad.push(6);
      return {
        locationId: published.find((v) => v.id === c.version_id)?.location_id ?? null,
        cells: [
          stepBy.get(c.step_id)?.name ?? "",
          c.critical_limit,
          expected,
          recorded,
          m?.out_of_range ?? 0,
          m?.missed_cleaning ?? 0,
          m?.rejected_deliveries ?? 0,
        ],
        bad: bad.length ? bad : undefined,
      };
    });

  // 3. Suppliers ---------------------------------------------------------------------------
  const docsBy = new Map<string, { expires_on: string | null }[]>();
  for (const d of docs.data ?? [])
    docsBy.set(d.supplier_id, [...(docsBy.get(d.supplier_id) ?? []), d]);
  let supplierProblems = 0;
  const supplierRows: ListRow[] = (suppliers.data ?? []).map((s) => {
    const a = supplierAttention(
      { status: s.status, review_due_on: s.review_due_on, docs: docsBy.get(s.supplier_id) ?? [] },
      today,
    );
    const bad: number[] = [];
    if (s.status === "suspended" || s.status === "not_assessed") bad.push(1);
    if (a.reviewOverdue) bad.push(2);
    if (a.expired) bad.push(3);
    if (bad.length) supplierProblems++;
    const docText = [
      a.expired ? t("docsExpired", { count: a.expired }) : null,
      a.expiring ? t("docsExpiring", { count: a.expiring }) : null,
    ]
      .filter(Boolean)
      .join("; ");
    return {
      locationId: null,
      cells: [s.name, t(`status.${s.status}`), day(s.review_due_on), docText || t("docsOk")],
      bad: bad.length ? bad : undefined,
    };
  });

  // 4. Deliveries from suppliers not approved ----------------------------------------------
  const unapproved = (deliveries.data ?? []).filter(
    (d) =>
      d.unapproved_reason !== null ||
      (d.supplier_status_at_delivery !== null && !APPROVED.has(d.supplier_status_at_delivery)),
  );
  const deliveryRows: ListRow[] = unapproved.map((d) => ({
    locationId: d.location_id,
    cells: [
      day(d.recorded_at),
      d.supplier_name,
      d.supplier_status_at_delivery ? t(`status.${d.supplier_status_at_delivery}`) : "",
      d.unapproved_reason ?? "",
    ],
    bad: [1, 2, 3],
  }));

  const findings: Finding[] = [];
  if (noPlan) findings.push({ text: t("findNoPlan", { count: noPlan }), problem: true });
  if (overdue) findings.push({ text: t("findOverdue", { count: overdue }), problem: true });
  if (planProblems)
    findings.push({ text: t("findMonitoring", { count: planProblems }), problem: true });
  if (supplierProblems)
    findings.push({ text: t("findSuppliers", { count: supplierProblems }), problem: true });
  if (unapproved.length)
    findings.push({ text: t("findUnapproved", { count: unapproved.length }), problem: true });
  if (!findings.length) findings.push({ text: t("findNone") });

  return listReport(ctx, {
    title: t("title"),
    about: t("about"),
    glossary: [
      [t("g.ccpTerm"), t("g.ccp")],
      [t("g.limitTerm"), t("g.limit")],
      [t("g.unapprovedTerm"), t("g.unapproved")],
    ],
    findings,
    figures: [
      { label: t("fig.plans"), value: String(published.length) },
      { label: t("fig.noPlan"), value: String(noPlan), problem: noPlan > 0 },
      { label: t("fig.monitoring"), value: String(planProblems), problem: planProblems > 0 },
      {
        label: t("fig.unapproved"),
        value: String(unapproved.length),
        problem: unapproved.length > 0,
      },
    ],
    tables: [
      {
        heading: t("plansHeading"),
        columns: [
          { label: t("col.version"), width: 1.4 },
          { label: t("col.published"), width: 1.6 },
          { label: t("col.reviewDue"), width: 1.6 },
          { label: t("col.ccps") },
          { label: t("col.problems") },
        ],
        rows: planRows,
        empty: t("emptyPlans"),
      },
      {
        heading: t("ccpHeading"),
        columns: [
          { label: t("col.step"), width: 2 },
          { label: t("col.limit"), width: 2.6 },
          { label: t("col.expected") },
          { label: t("col.recorded") },
          { label: t("col.outOfRange") },
          { label: t("col.missedCleaning") },
          { label: t("col.rejected") },
        ],
        rows: ccpRows,
        empty: t("emptyCcps"),
      },
      {
        heading: t("suppliersHeading"),
        columns: [
          { label: t("col.supplier"), width: 2.4 },
          { label: t("col.status"), width: 1.6 },
          { label: t("col.reviewDue"), width: 1.6 },
          { label: t("col.documents"), width: 2.4 },
        ],
        rows: supplierRows,
        empty: t("emptySuppliers"),
      },
      {
        heading: t("deliveriesHeading"),
        columns: [
          { label: t("col.date"), width: 1.6 },
          { label: t("col.supplier"), width: 2.2 },
          { label: t("col.statusAtDelivery"), width: 1.6 },
          { label: t("col.reason"), width: 3 },
        ],
        rows: deliveryRows,
        empty: t("emptyDeliveries"),
      },
    ],
    problemCount: noPlan + overdue + planProblems + supplierProblems + unapproved.length,
  });
}
