import type { Translate } from "@/core/server-action";
import type { Statement } from "./answer";
import type { ToolResult } from "./tools/registry";

/**
 * Deterministic composition: turns tool results into labelled, cited statements with fixed
 * wording from the messages file (namespace aiCore). Used by practice mode, by the fallback
 * when a live model fails, and by the daily briefing. Every figure comes from a tool result.
 */

/** What a tool result looks like when given back to a model (and to the practice planner). */
export type ToolPayload = {
  tool: string;
  status: ToolResult["status"];
  data?: Record<string, unknown>;
  sources?: string[];
  reason?: string;
  message?: string;
};

export function payloadOf(tool: string, result: ToolResult): ToolPayload {
  if (result.status === "ok") {
    return { tool, status: "ok", data: result.data, sources: result.sources.map((s) => s.id) };
  }
  if (result.status === "not_permitted") {
    return { tool, status: result.status, reason: result.reason, message: result.message };
  }
  return { tool, status: result.status, message: result.message };
}

type Row = Record<string, unknown>;
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0));
const rows = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));

export function composeStatements(t: Translate, payloads: ToolPayload[]): Statement[] {
  const out: Statement[] = [];
  for (const p of payloads) {
    const toolName = t(`tools.${p.tool}`);
    if (p.status === "not_permitted") {
      out.push({
        text: t("statements.notPermitted", { tool: toolName }),
        label: "unknown",
        sources: [],
      });
      continue;
    }
    if (p.status !== "ok" || !p.data) {
      out.push({ text: t("statements.failed", { tool: toolName }), label: "unknown", sources: [] });
      continue;
    }
    const d = p.data;
    const src = p.sources ?? [];
    const fact = (text: string, label: Statement["label"] = "verified") =>
      out.push({ text, label, sources: src });

    switch (p.tool) {
      case "action_centre_items": {
        const open = num(d.open_items);
        const urgent = num(d.urgent_items);
        fact(open ? t("statements.actions", { open, urgent }) : t("statements.actionsNone"));
        for (const i of rows(d.items).slice(0, 3)) {
          const title = i.masked ? t(`maskedItems.${str(i.kind)}`) : str(i.title);
          fact(
            i.due
              ? t("statements.itemDue", { title, due: str(i.due) })
              : t("statements.item", { title }),
          );
        }
        if (urgent) fact(t("statements.recUrgent"), "recommendation");
        break;
      }
      case "checklists_today": {
        const due = num(d.checklists_due);
        fact(
          due
            ? t("statements.checklists", {
                due,
                completed: num(d.completed),
                inProgress: num(d.in_progress),
                notStarted: num(d.not_started),
              })
            : t("statements.checklistsNone"),
        );
        const overdue = rows(d.overdue_checklists);
        if (num(d.overdue)) {
          fact(
            t("statements.checklistsOverdue", {
              count: num(d.overdue),
              names: overdue
                .map((c) => str(c.name))
                .slice(0, 5)
                .join(", "),
            }),
          );
          fact(t("statements.recChecklists"), "recommendation");
        }
        break;
      }
      case "food_safety_today": {
        const props = rows(d.properties);
        if (!props.length) fact(t("statements.foodSafetyNone"));
        for (const r of props) {
          fact(
            t("statements.foodSafety", {
              property: str(r.property),
              readings: num(r.temperature_readings),
              outOfRange: num(r.out_of_range),
              done: num(r.cleaning_done),
              due: num(r.cleaning_due),
              missed: num(r.cleaning_missed),
            }),
          );
          if (num(r.out_of_range)) fact(t("statements.recTemperatures"), "recommendation");
        }
        break;
      }
      case "maintenance_open_jobs": {
        const open = num(d.open_jobs);
        fact(
          open
            ? t("statements.maintenance", {
                open,
                urgent: num(d.urgent_jobs),
                overdue: num(d.overdue_jobs),
              })
            : t("statements.maintenanceNone"),
        );
        for (const j of rows(d.jobs).slice(0, 3)) {
          fact(t("statements.job", { title: str(j.title), priority: str(j.priority) }));
        }
        if (num(d.overdue_jobs)) fact(t("statements.recMaintenance"), "recommendation");
        break;
      }
      case "certificates_expiring": {
        const expired = num(d.expired);
        const soon = num(d.expiring_soon);
        fact(
          expired || soon
            ? t("statements.certificates", { expired, soon, days: num(d.look_ahead_days) })
            : t("statements.certificatesNone", { days: num(d.look_ahead_days) }),
        );
        for (const c of rows(d.certificates).slice(0, 5)) {
          fact(
            t(c.expired ? "statements.certificateExpired" : "statements.certificate", {
              person: str(c.person),
              certificate: str(c.certificate),
              date: str(c.expires),
            }),
          );
        }
        if (expired || soon) fact(t("statements.recCertificates"), "recommendation");
        break;
      }
      case "labour_summary": {
        const props = rows(d.properties);
        if (!props.length) fact(t("statements.labourNone", { period: str(d.period) }));
        for (const r of props) {
          fact(
            t("statements.labour", {
              property: str(r.property),
              period: str(d.period),
              planned: num(r.planned_hours),
              worked: r.worked_hours === null ? "–" : num(r.worked_hours),
              openShifts: num(r.open_shifts),
            }),
          );
          if (r.budget_hours !== null && r.planned_minus_budget_hours !== null) {
            const diff = num(r.planned_minus_budget_hours);
            fact(
              diff === 0
                ? t("statements.labourOnBudget", { budget: num(r.budget_hours) })
                : t(diff > 0 ? "statements.labourOver" : "statements.labourUnder", {
                    diff: Math.abs(diff),
                    budget: num(r.budget_hours),
                  }),
              "calculated",
            );
          }
          if (r.forecast_covers !== null && r.forecast_covers !== undefined) {
            fact(t("statements.covers", { covers: num(r.forecast_covers) }), "forecast");
          }
          if (num(r.open_shifts)) fact(t("statements.recOpenShifts"), "recommendation");
        }
        break;
      }
      case "approvals_waiting": {
        const n = num(d.approvals_waiting);
        fact(n ? t("statements.approvals", { count: n }) : t("statements.approvalsNone"));
        if (n) fact(t("statements.recApprovals"), "recommendation");
        break;
      }
      case "incidents_open": {
        const open = num(d.open_incidents);
        fact(
          open
            ? t("statements.incidents", { open, high: num(d.high_or_critical) })
            : t("statements.incidentsNone"),
        );
        for (const i of rows(d.incidents).slice(0, 3)) {
          const title = i.masked ? t(`maskedIncidents.${str(i.kind)}`) : str(i.title);
          fact(t("statements.incident", { title, severity: str(i.severity) }));
        }
        break;
      }
      default:
        out.push({
          text: t("statements.failed", { tool: toolName }),
          label: "unknown",
          sources: [],
        });
    }
  }
  if (!out.length) out.push({ text: t("statements.nothing"), label: "unknown", sources: [] });
  return out;
}
