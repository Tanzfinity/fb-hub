import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Supabase } from "@/core/server-action";
import type { Workspace } from "@/core/tenancy";
import { loadCopilotRecords } from "./records";

type Row = {
  kind: string;
  severity: number;
  title: string;
  detail: string;
  due_at: string | null;
  link: string;
  ref_id: string;
  location_id: string | null;
};

const row = (kind: string, ref_id: string, severity = 1, due_at: string | null = null): Row => ({
  kind,
  severity,
  title: `${kind} ${ref_id}`,
  detail: "",
  due_at,
  link: "/x",
  ref_id,
  location_id: null,
});

function fakeSupabase(rows: Row[]) {
  return { rpc: vi.fn(async () => ({ data: rows, error: null })) } as unknown as Supabase;
}

const ws = {
  organisation: { id: "org-1" },
  enabledModules: new Set<string>(),
} as unknown as Workspace;

const window = { dayStart: "", dayEnd: "", weekEnd: "" };

async function attention(rows: Row[]) {
  const r = await loadCopilotRecords(ws, fakeSupabase(rows), null, [], window);
  return (r.attention ?? []).map((i) => `${i.kind}:${i.ref_id}`);
}

describe("loadCopilotRecords attention order", () => {
  it("keeps the same 12 items whatever order the database returns tied rows in", async () => {
    // 14 rows that tie on severity and due date, so the cut-off at 12 falls inside the tie.
    const rows = Array.from({ length: 14 }, (_, n) =>
      row(n % 2 ? "task_overdue" : "checklist_overdue", `ref-${String(n).padStart(2, "0")}`),
    );
    const forwards = await attention(rows);
    const backwards = await attention([...rows].reverse());
    expect(forwards).toHaveLength(12);
    expect(backwards).toEqual(forwards);
  });

  it("orders by severity, then due date (undated first, as before), then kind, then reference", async () => {
    const rows = [
      row("task_overdue", "b"),
      row("task_overdue", "a"),
      row("checklist_overdue", "z"),
      row("incident_open", "c", 2),
      row("task_overdue", "early", 1, "2026-12-01T09:00:00Z"),
    ];
    expect(await attention(rows)).toEqual([
      "checklist_overdue:z",
      "task_overdue:a",
      "task_overdue:b",
      "task_overdue:early",
      "incident_open:c",
    ]);
  });

  it("leaves out what comes from a company's accounting software", async () => {
    const rows = [
      row("accounts_sign_in", "x", 1),
      row("bill_in_accounts", "y"),
      row("task_overdue", "a"),
    ];
    expect(await attention(rows)).toEqual(["task_overdue:a"]);
  });
});
