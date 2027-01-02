import "server-only";
import type { Supabase } from "@/core/server-action";
import type { Workspace } from "@/core/tenancy";
import { NOT_FOR_AI_KINDS } from "@/core/ai/tools/action-items";
import type { CopilotTopic } from "./constants";
import { loaded } from "@/lib/supabase/loaded";

/**
 * The records the Manager Copilot reads. Every query runs with the signed-in person's own
 * database access (RLS), so the Copilot only ever sees what that person can already open.
 * It never reads HR & Pay data. Each lookup returns a small, plain summary.
 */

export type AttentionItem = {
  kind: string;
  severity: number;
  title: string;
  detail: string;
  due_at: string | null;
  link: string;
  ref_id: string;
};

export type CopilotRecords = {
  attention: AttentionItem[] | null;
  tasks: { id: string; title: string; due_at: string | null; priority: string }[] | null;
  events: { id: string; title: string; starts_at: string; guests: number; status: string }[] | null;
  stock: { id: string; name: string; on_hand: number; reorder_level: number | null }[] | null;
  shifts: { total: number; open: number; first_start: string | null } | null;
};

const empty: CopilotRecords = {
  attention: null,
  tasks: null,
  events: null,
  stock: null,
  shifts: null,
};

export async function loadCopilotRecords(
  ws: Workspace,
  supabase: Supabase,
  locationId: string | null,
  topics: CopilotTopic[],
  window: { dayStart: string; dayEnd: string; weekEnd: string },
): Promise<CopilotRecords> {
  const org = ws.organisation.id;
  const on = (m: Parameters<Workspace["enabledModules"]["has"]>[0]) => ws.enabledModules.has(m);
  const want = new Set(topics);
  // The attention summary is always useful context, so it is always read.
  want.add("attention");

  const jobs: Promise<Partial<CopilotRecords>>[] = [];

  jobs.push(
    (async () => {
      const { data } = await loaded(supabase.rpc("action_items", { p_organisation_id: org }));
      const items = ((data ?? []) as AttentionItem[] & { location_id?: string | null }[])
        .filter((i) => !NOT_FOR_AI_KINDS.has(i.kind))
        .filter(
          (i) =>
            !locationId ||
            !(i as { location_id?: string | null }).location_id ||
            (i as { location_id?: string | null }).location_id === locationId,
        )
        .filter((i) => {
          const s = (i as { snoozed_until?: string | null }).snoozed_until;
          return !s || Date.parse(s) <= Date.now();
        })
        // kind and ref_id break ties, so the 12 kept never depend on the database's row order.
        .sort(
          (a, b) =>
            a.severity - b.severity ||
            (a.due_at ?? "").localeCompare(b.due_at ?? "") ||
            a.kind.localeCompare(b.kind) ||
            a.ref_id.localeCompare(b.ref_id),
        )
        .slice(0, 12)
        .map(({ kind, severity, title, detail, due_at, link, ref_id }) => ({
          kind,
          severity,
          title,
          detail,
          due_at,
          link,
          ref_id,
        }));
      return { attention: items };
    })(),
  );

  if (want.has("tasks") && on("tasks")) {
    jobs.push(
      (async () => {
        const { data } = await loaded(
          supabase
            .from("tasks")
            .select("id, title, due_at, priority")
            .eq("organisation_id", org)
            .eq("assignee_id", ws.user.id)
            .eq("status", "open")
            .order("due_at", { ascending: true, nullsFirst: false })
            .order("id")
            .limit(10),
        );
        return { tasks: data ?? [] };
      })(),
    );
  }

  if (want.has("events") && on("events")) {
    jobs.push(
      (async () => {
        let q = supabase
          .from("ev_events")
          .select("id, title, starts_at, guests, status")
          .eq("organisation_id", org)
          .in("status", ["provisional", "confirmed"])
          .gte("starts_at", window.dayStart)
          .lt("starts_at", window.weekEnd)
          .order("starts_at")
          .order("id")
          .limit(10);
        if (locationId) q = q.eq("location_id", locationId);
        const { data } = await q;
        return { events: data ?? [] };
      })(),
    );
  }

  if (want.has("stock") && on("stock")) {
    jobs.push(
      (async () => {
        let q = supabase
          .from("st_items")
          .select("id, name, on_hand, reorder_level")
          .eq("organisation_id", org)
          .is("archived_at", null)
          .not("reorder_level", "is", null)
          .order("name")
          .order("id")
          .limit(1000);
        if (locationId) q = q.eq("location_id", locationId);
        const { data } = await q;
        const low = (data ?? []).filter(
          (i) => i.on_hand <= 0 || (i.reorder_level !== null && i.on_hand <= i.reorder_level),
        );
        return { stock: low.slice(0, 10) };
      })(),
    );
  }

  if (want.has("shifts") && on("rota")) {
    jobs.push(
      (async () => {
        let q = supabase
          .from("shifts")
          .select("id, membership_id, starts_at")
          .eq("organisation_id", org)
          .eq("status", "published")
          .gte("starts_at", window.dayStart)
          .lt("starts_at", window.dayEnd)
          .order("starts_at")
          .order("id")
          .limit(1000);
        if (locationId) q = q.eq("location_id", locationId);
        const { data } = await q;
        const rows = data ?? [];
        return {
          shifts: {
            total: rows.length,
            open: rows.filter((r) => !r.membership_id).length,
            first_start: rows[0]?.starts_at ?? null,
          },
        };
      })(),
    );
  }

  const parts = await Promise.all(jobs.map((j) => j.catch(() => ({}))));
  return Object.assign({ ...empty }, ...parts);
}
