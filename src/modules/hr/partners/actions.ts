"use server";

// HR connections: which details may be sent, sending, files, and answering what came in. The database
// decides everything (20270117080200 to 080400): integrations.manage and HR or pay, two-step sign-in, property
// limits, and which fields leave. Here only the shape of the request is checked.
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { HR_KINDS, isHrKind } from "@/core/integrations/hr/shape";
import { invalidInput, runAction, throwDbError } from "@/core/server-action";
import { publicEnv } from "@/lib/env";
import { MAX_FILE_ROWS, writePartnerFile, type PartnerFile } from "./files";

const OPTIONS = {
  namespace: "hr.partners",
  module: "hr_pay" as const,
  permissions: ["integrations.manage" as const],
};
const kind = z.enum(HR_KINDS);
const orNull = z.union([z.literal(""), z.uuid()]).transform((v) => v || null);
const read = (fd: FormData, names: string[]) =>
  Object.fromEntries(names.map((k) => [k, fd.get(k) ?? ""]));

/** One field on or off; without a field, everything that is always needed. */
export async function allowField(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ ws, supabase, t }) => {
    const p = z
      .object({
        kind,
        connectionId: orNull,
        dir: z.enum(["", "out", "in"]),
        field: z.string().regex(/^[a-z_]{0,31}$/),
        on: z.enum(["yes", "no"]),
      })
      .safeParse(read(fd, ["kind", "connectionId", "dir", "field", "on"]));
    if (!p.success) return invalidInput();
    const { error } = await supabase.rpc("hr_partner_allow", {
      p_org: ws.organisation.id,
      p_kind: p.data.kind,
      p_connection: p.data.connectionId,
      p_dir: p.data.dir || null,
      p_key: p.data.field || null,
      p_allowed: p.data.on === "yes",
    });
    if (error) await throwDbError(error);
    return { message: t(p.data.on === "yes" ? "done.allowed" : "done.stopped") };
  });
}

/** Adds a practice company and switches it on. It gets made-up people only. */
export async function addPractice(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ ws, supabase, t }) => {
    const p = kind.safeParse(fd.get("kind"));
    if (!p.success) return invalidInput();
    const saved = await supabase.rpc("integration_save_connection", {
      p_org: ws.organisation.id,
      p_location: null,
      p_provider: `mock_${p.data}`,
      p_config: {},
    });
    if (saved.error) return throwDbError(saved.error);
    const on = await supabase.rpc("integration_set_status", {
      p_connection: saved.data,
      p_status: "active",
    });
    if (on.error) await throwDbError(on.error);
    return { message: t("done.practiceAdded") };
  });
}

export async function sendNow(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    const p = z
      .object({ connectionId: z.uuid(), source: orNull })
      .safeParse(read(fd, ["connectionId", "source"]));
    if (!p.success) return invalidInput();
    const { error } = await supabase.rpc("hr_partner_send", {
      p_connection: p.data.connectionId,
      p_source: p.data.source,
      p_again: fd.get("again") === "on",
    });
    if (error?.hint === "hr_partner_before")
      return { status: "error", message: error.message, data: { before: true } };
    if (error) await throwDbError(error);
    return { message: t("done.sending") };
  });
}

export async function sendAgain(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("batchId"));
    if (!id.success) return invalidInput();
    const { data, error } = await supabase.rpc("hr_partner_send_again", { p_batch: id.data });
    if (error) await throwDbError(error);
    return { message: t("done.sendingAgain", { n: data ?? 0 }) };
  });
}

export async function disconnectPartner(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("connectionId"));
    if (!id.success) return invalidInput();
    const { error } = await supabase.rpc("hr_partner_disconnect", { p_connection: id.data });
    if (error) await throwDbError(error);
    return { message: t("done.disconnected") };
  });
}

/** Makes a file and gives it back once, for the browser to save. It isn't kept anywhere. */
export async function makePartnerFile(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ ws, supabase, t }) => {
    const p = z
      .object({ kind, source: z.uuid(), format: z.enum(["csv", "json"]) })
      .safeParse(read(fd, ["kind", "source", "format"]));
    if (!p.success) return invalidInput();
    const { data, error } = await supabase.rpc("hr_partner_file", {
      p_org: ws.organisation.id,
      p_kind: p.data.kind,
      p_source: p.data.source,
      p_again: fd.get("again") === "on",
    });
    if (error?.hint === "hr_partner_before")
      return { status: "error", message: error.message, data: { before: true } };
    if (error) return throwDbError(error);
    const file = data as unknown as PartnerFile & { left_out: number };
    // The database keeps the job page as an address inside the site; a company needs the whole one.
    const rows = file.rows.map((r) =>
      typeof r.link === "string" ? { ...r, link: `${publicEnv.NEXT_PUBLIC_SITE_URL}${r.link}` } : r,
    );
    return {
      message: t("done.fileMade", { n: rows.length }),
      ...(file.left_out ? { warning: t("done.leftOut", { n: file.left_out }) } : {}),
      data: {
        name: `hr-${p.data.kind.replace("_", "-")}-${file.to ?? file.batch.slice(0, 8)}.${p.data.format}`,
        type: p.data.format === "csv" ? "text/csv;charset=utf-8" : "application/json",
        text: writePartnerFile({ ...file, rows }, p.data.format),
      },
    };
  });
}

/** What the database said about one part of a file. `row` counts from the first row under the headings. */
export type BroughtIn = {
  new: number;
  known: number;
  answered: number;
  refused: { row: number; code: string }[];
};
/** Rows of a file, read in the browser (files.ts). The database checks who they are about. */
export async function bringIn(input: {
  orgSlug: string;
  kind: string;
  business: string;
  batch: string;
  rows: Record<string, string>[];
}): Promise<ActionResult> {
  return runAction(input, OPTIONS, async ({ ws, supabase }) => {
    const p = z
      .object({
        kind: z.string().refine(isHrKind),
        business: z.string().max(60),
        batch: z.string().max(60),
        rows: z
          .array(z.record(z.string().max(31), z.string().max(300)))
          .min(1)
          .max(MAX_FILE_ROWS),
      })
      .safeParse(input);
    if (!p.success) return invalidInput();
    const { data, error } = await supabase.rpc("hr_partner_bring_in", {
      p_org: ws.organisation.id,
      p_kind: p.data.kind,
      p_business: p.data.business,
      p_batch: p.data.batch,
      p_rows: p.data.rows,
    });
    if (error) await throwDbError(error);
    return { data };
  });
}

export async function decideWaiting(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    const p = z
      .object({ ids: z.array(z.uuid()).min(1).max(500), answer: z.enum(["accept", "refuse"]) })
      .safeParse({ ids: fd.getAll("id"), answer: fd.get("answer") });
    const benefit = orNull.safeParse(fd.get("benefit") ?? "");
    if (!p.success || !benefit.success) return invalidInput();
    const { data, error } = await supabase.rpc("hr_partner_decide", {
      p_ids: p.data.ids,
      p_accept: p.data.answer === "accept",
      p_benefit: benefit.data,
    });
    if (error) await throwDbError(error);
    const r = data as unknown as { done: number; failed: { why: string }[] };
    const why = [...new Set(r.failed.map((f) => f.why))].join(" ");
    if (r.failed.length && !r.done) return { status: "error", message: why };
    return {
      message: t(p.data.answer === "accept" ? "done.accepted" : "done.turnedDown", { n: r.done }),
      ...(r.failed.length ? { warning: t("done.some", { n: r.failed.length, why }) } : {}),
    };
  });
}
