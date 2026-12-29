"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { poundsToPence } from "@/core/money";
import {
  ActionError,
  invalidInput,
  runAction,
  throwDbError,
  type Translate,
} from "@/core/server-action";

/**
 * Bonuses, pay changes and pay bands. Asking takes pay.manage or, for a bonus, staff.reviews; deciding hr.approve.
 * One of several permissions opens these, so the database decides which of them the person has.
 */
const OPTIONS = { namespace: "hr.payBands", module: "hr_pay" as const };
const PAY = { ...OPTIONS, permissions: ["pay.manage" as const] };
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const orNull = z.union([z.literal(""), z.uuid()]).transform((v) => v || null);
const fields = (fd: FormData, names: string[]) =>
  Object.fromEntries(names.map((k) => [k, fd.get(k) ?? undefined]));

function pence(value: unknown, t: Translate) {
  const p = poundsToPence(String(value ?? ""));
  if (!p) throw new ActionError(t("errors.amount"));
  return p;
}

export async function askPay(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    const parsed = z
      .object({
        membershipId: z.uuid(),
        kind: z.enum(["bonus", "rate"]),
        payType: z.enum(["hourly", "salary"]).optional(),
        from: day,
        reason: z.string().trim().min(3).max(300),
        clientId: z
          .union([z.literal(""), z.uuid()])
          .optional()
          .transform((v) => v || undefined),
      })
      .safeParse(fields(fd, ["membershipId", "kind", "payType", "from", "reason", "clientId"]));
    if (!parsed.success) throw new ActionError(t("errors.ask"));
    const d = parsed.data;
    const { error } = await supabase.rpc("pay_ask", {
      p_membership: d.membershipId,
      p_kind: d.kind,
      p_pence: pence(fd.get("amount"), t),
      p_from: d.from,
      p_reason: d.reason,
      p_pay_type: d.kind === "rate" ? (d.payType ?? "hourly") : null,
      p_client_id: d.clientId,
    });
    if (error) await throwDbError(error);
    return { message: t("asked") };
  });
}

export async function changePay(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    const parsed = z
      .object({
        id: z.uuid(),
        version: z.coerce.number().int(),
        from: day,
        reason: z.string().trim().min(3).max(300),
      })
      .safeParse(fields(fd, ["id", "version", "from", "reason"]));
    if (!parsed.success) throw new ActionError(t("errors.ask"));
    const d = parsed.data;
    const { error } = await supabase.rpc("pay_change_request", {
      p_id: d.id,
      p_seen: d.version,
      p_pence: pence(fd.get("amount"), t),
      p_from: d.from,
      p_reason: d.reason,
    });
    if (error) await throwDbError(error);
    return { message: t("askedAgain") };
  });
}

export async function withdrawPay(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    const parsed = z
      .object({ id: z.uuid(), version: z.coerce.number().int() })
      .safeParse(fields(fd, ["id", "version"]));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("pay_withdraw", {
      p_id: parsed.data.id,
      p_seen: parsed.data.version,
    });
    if (error) await throwDbError(error);
    return { message: t("withdrawn") };
  });
}

/** One or more requests ("id:version"), as they were on the page. Each is decided by itself in the database. */
export async function decidePay(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    const parsed = z
      .object({
        decision: z.enum(["approve", "send_back", "refuse"]),
        note: z.string().trim().max(300),
        requests: z
          .array(z.string().regex(/^[0-9a-f-]{36}:\d{1,6}$/))
          .min(1)
          .max(100),
      })
      .safeParse({
        decision: fd.get("decision"),
        note: fd.get("note") ?? "",
        requests: fd.getAll("request"),
      });
    if (!parsed.success) return invalidInput();
    const { decision, note, requests } = parsed.data;
    if (decision !== "approve" && note.length < 3) throw new ActionError(t("errors.note"));
    let done = 0;
    for (const r of requests) {
      const [id, version] = r.split(":") as [string, string];
      const { error } = await supabase.rpc("pay_decide", {
        p_id: id,
        p_seen: Number(version),
        p_decision: decision,
        p_note: note || null,
      });
      if (error && !done) await throwDbError(error);
      // Some are agreed already: say so, the rest is still on the page.
      if (error) return { message: t("someDecided", { done, all: requests.length }) };
      done++;
    }
    return { message: t(`decided.${decision}`, { n: done }) };
  });
}

export async function saveBand(_: ActionResult, fd: FormData) {
  return runAction(fd, PAY, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        position: z.uuid(),
        location: orNull,
        payType: z.enum(["hourly", "salary"]),
        from: day,
      })
      .safeParse(fields(fd, ["position", "location", "payType", "from"]));
    if (!parsed.success) throw new ActionError(t("errors.band"));
    const d = parsed.data;
    const { error } = await supabase.rpc("pay_save_band", {
      p_org: ws.organisation.id,
      p_position: d.position,
      p_location: d.location,
      p_pay_type: d.payType,
      p_min_pence: pence(fd.get("min"), t),
      p_max_pence: pence(fd.get("max"), t),
      p_from: d.from,
    });
    if (error) await throwDbError(error);
  });
}

export async function removeBand(_: ActionResult, fd: FormData) {
  return runAction(fd, PAY, async ({ supabase }) => {
    const id = z.uuid().safeParse(fd.get("id"));
    if (!id.success) return invalidInput();
    const { error } = await supabase.rpc("pay_remove_band", { p_id: id.data });
    if (error) await throwDbError(error);
  });
}

export async function saveMarket(_: ActionResult, fd: FormData) {
  return runAction(fd, PAY, async ({ ws, supabase, t }) => {
    const amount = String(fd.get("amount") ?? "").trim();
    const parsed = z
      .object({
        position: z.uuid(),
        payType: z.enum(["hourly", "salary"]),
        source: z.string().trim().max(200),
        seenOn: z.union([z.literal(""), day]),
      })
      .safeParse(fields(fd, ["position", "payType", "source", "seenOn"]));
    if (!parsed.success || (amount && (parsed.data.source.length < 3 || !parsed.data.seenOn)))
      throw new ActionError(t("errors.market"));
    const d = parsed.data;
    const { error } = await supabase.rpc("pay_save_market", {
      p_org: ws.organisation.id,
      p_position: d.position,
      p_pay_type: d.payType,
      p_pence: amount ? pence(amount, t) : null,
      p_source: d.source || null,
      p_seen_on: d.seenOn || null,
    });
    if (error) await throwDbError(error);
  });
}
