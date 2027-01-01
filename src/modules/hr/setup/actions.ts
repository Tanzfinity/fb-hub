"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { deletesTonight, KEEP_BUILT } from "./keep";

/** HR settings. hr.view here; the database also asks for two-step sign-in and, to change a choice, the whole business. */
const OPTIONS = {
  namespace: "hr.setup",
  module: "hr_pay" as const,
  permissions: ["hr.view" as const],
};

export async function saveKeepingTimes(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ ws, supabase, t }) => {
    // Only the kinds that were on the page.
    const kinds = KEEP_BUILT.filter((k) => fd.has(`months_${k}`));
    const parsed = z
      .object({
        seen: z.coerce.number().int().min(0),
        months: z.partialRecord(z.enum(KEEP_BUILT), z.coerce.number().int().min(1).max(120)),
        now: z.partialRecord(z.enum(KEEP_BUILT), z.coerce.number().int()),
      })
      .safeParse({
        seen: fd.get("seen"),
        months: Object.fromEntries(kinds.map((k) => [k, fd.get(`months_${k}`)])),
        now: Object.fromEntries(kinds.map((k) => [k, fd.get(`now_${k}`)])),
      });
    if (!parsed.success) return invalidInput();
    const { seen, months, now } = parsed.data;
    const shorter = kinds.some((k) => deletesTonight(k, now[k] ?? 0, months[k] ?? 0));
    if (shorter && fd.get("understood") !== "on") throw new ActionError(t("errors.shorter"));
    const { error } = await supabase.rpc("hr_save_setup", {
      p_org: ws.organisation.id,
      p_seen: seen,
      p_payload: { retention: months },
    });
    if (error) await throwDbError(error);
  });
}

/** Who reads reports, reports without a name, and the switches of cases and accidents with their DPIA dates. */
export async function saveSafeToSpeak(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ ws, supabase, t }) => {
    const day = z.union([z.literal(""), z.iso.date()]);
    const parsed = z
      .object({
        seen: z.coerce.number().int().min(0),
        readers: z.array(z.uuid()).max(20),
        outsideName: z.string().trim().max(80),
        outsidePhone: z.string().trim().max(30),
        dpiaCases: day,
        dpiaAccidents: day,
        // no such field on the page: not asked, so not changed
        dpiaChanges: day.nullable(),
      })
      .safeParse({
        seen: fd.get("seen"),
        readers: fd.getAll("readers"),
        outsideName: fd.get("outsideName"),
        outsidePhone: fd.get("outsidePhone"),
        dpiaCases: fd.get("dpiaCases"),
        dpiaAccidents: fd.get("dpiaAccidents"),
        dpiaChanges: fd.get("dpiaChanges"),
      });
    if (!parsed.success) return invalidInput();
    const p = parsed.data;
    const { error } = await supabase.rpc("hr_save_setup", {
      p_org: ws.organisation.id,
      p_seen: p.seen,
      p_payload: {
        report_readers: p.readers,
        outside_name: p.outsideName,
        outside_phone: p.outsidePhone,
        reports_without_name: fd.get("nameless") === "on",
        dpia: {
          cases: p.dpiaCases,
          accidents: p.dpiaAccidents,
          ...(p.dpiaChanges === null ? {} : { changes: p.dpiaChanges }),
        },
        parts: {
          cases: fd.get("cases") === "on",
          accidents: fd.get("accidents") === "on",
          ...(p.dpiaChanges === null ? {} : { changes: fd.get("changes") === "on" }),
        },
      },
    });
    if (error) await throwDbError(error);
    return { message: t("safe.saved") };
  });
}

export async function savePayChoices(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        seen: z.coerce.number().int().min(0),
        by: z.enum(["", "we", "tronc"]),
        way: z.enum(["hours", "equal", "points"]).optional(),
      })
      .safeParse({
        seen: fd.get("seen"),
        by: fd.get("tipsBy") ?? "",
        way: fd.get("tipsWay") ?? undefined,
      });
    if (!parsed.success) return invalidInput();
    const { seen, by, way } = parsed.data;
    const { error } = await supabase.rpc("hr_save_setup", {
      p_org: ws.organisation.id,
      p_seen: seen,
      p_payload: {
        // Only ever switched on here. Off takes two people: askSecondOff and answerSecondOff.
        ...(fd.get("second") === "on" ? { pay_second_person: true } : {}),
        tips_by: by || null,
        tips_way: by === "we" ? (way ?? "hours") : null,
      },
    });
    if (error) await throwDbError(error);
    return { message: t("pay.saved") };
  });
}

const WHAT = z.enum(["pay_second_person", "vacancy_approval"]);
const offDone = (what: z.infer<typeof WHAT>) =>
  what === "vacancy_approval" ? ("hiring.offDone" as const) : ("pay.offDone" as const);

/** Switching an approval off: one person asks. Alone only when nobody else can confirm, and after a tick. */
export async function askSecondOff(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ ws, supabase, t }) => {
    const what = WHAT.safeParse(fd.get("what"));
    if (!what.success) return invalidInput();
    const alone = fd.get("alone") === "on";
    const { error } = await supabase.rpc("hr_ask_second_off", {
      p_org: ws.organisation.id,
      p_alone: alone,
      p_what: what.data,
    });
    if (error) await throwDbError(error);
    return { message: alone ? t(offDone(what.data)) : t("pay.offAskSent") };
  });
}

/** Another person confirms or refuses; the one who asked can take it back. */
export async function answerSecondOff(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    const parsed = z
      .object({ what: WHAT, id: z.uuid(), answer: z.enum(["confirm", "refuse", "take_back"]) })
      .safeParse({ what: fd.get("what"), id: fd.get("id"), answer: fd.get("answer") });
    if (!parsed.success) return invalidInput();
    const { what, id, answer } = parsed.data;
    const { error } = await supabase.rpc("hr_answer_second_off", { p_id: id, p_answer: answer });
    if (error) await throwDbError(error);
    return { message: answer === "confirm" ? t(offDone(what)) : t("pay.offKept") };
  });
}

/** Applicants: the switch with its DPIA date, and whether somebody else approves each vacancy. */
export async function saveHiring(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        seen: z.coerce.number().int().min(0),
        dpia: z.union([z.literal(""), z.iso.date()]),
      })
      .safeParse({ seen: fd.get("seen"), dpia: fd.get("dpiaApplicants") });
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("hr_save_setup", {
      p_org: ws.organisation.id,
      p_seen: parsed.data.seen,
      p_payload: {
        dpia: { applicants: parsed.data.dpia },
        parts: { applicants: fd.get("applicants") === "on" },
        // Only ever switched on here, as the second person for pay changes.
        ...(fd.get("approval") === "on" ? { vacancy_approval: true } : {}),
      },
    });
    if (error) await throwDbError(error);
    return { message: t("safe.saved") };
  });
}

export async function holdRecords(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    const parsed = z
      .object({ person: z.uuid(), reason: z.string().trim().min(3).max(300) })
      .safeParse({ person: fd.get("person"), reason: fd.get("reason") });
    if (!parsed.success) throw new ActionError(t("errors.hold"));
    const { error } = await supabase.rpc("hr_hold_records", {
      p_membership: parsed.data.person,
      p_reason: parsed.data.reason,
    });
    if (error) await throwDbError(error);
    return { message: t("held") };
  });
}

export async function releaseHold(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    const parsed = z.uuid().safeParse(fd.get("holdId"));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("hr_release_hold", { p_id: parsed.data });
    if (error) await throwDbError(error);
    return { message: t("released") };
  });
}
