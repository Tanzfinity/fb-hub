"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction } from "@/core/server-action";
import { throwCaseError } from "./errors";
import { REPORT_KINDS, type ReadersAnswer, type Report } from "./shared";

/**
 * Speak up. The database decides everything (hr_speak_up and the functions beside it): any member
 * may send, nobody named is a reader, and a report without a name keeps no person and no time. So
 * nothing here may log, count or remember who called. No module check here: the module can be off
 * for this person's department and on for the business.
 */
const NS = "hr.speakUp";
const READ = { namespace: NS, revalidate: false as const };

const named = z.union([
  z.object({ user_id: z.uuid() }),
  z.object({ name: z.string().trim().min(2).max(120) }),
]);
const reportSchema = z.object({
  clientId: z.uuid(),
  kind: z.enum(REPORT_KINDS),
  locationId: z.uuid(),
  about: z.array(named).max(10),
  reader: z.uuid(),
  text: z.string().trim().min(2).max(8000),
  nameless: z.boolean(),
});
export type ReportInput = z.infer<typeof reportSchema>;

type Sent = { sent: boolean; code?: string; why?: string; changed?: boolean };
const WHY = ["off", "nameless", "reader", "limit", "not_found", "closed", "already"] as const;

const refused = (why: string | undefined) =>
  `why.${(WHY as readonly string[]).includes(why ?? "") ? why : "limit"}`;

/** Sends a report. `value` is the code of a report without a name: shown once. */
export async function sendReport(orgSlug: string, input: ReportInput): Promise<ActionResult> {
  const parsed = reportSchema.safeParse(input);
  // A report without a name refreshes nothing else on the server: there is nothing to show.
  return runAction(
    { orgSlug },
    { namespace: NS, revalidate: parsed.success && !parsed.data.nameless },
    async ({ ws, supabase, t }) => {
      if (!parsed.success)
        throw new ActionError(
          t(parsed.error.issues[0]?.path[0] === "text" ? "errors.text" : "errors.details"),
        );
      const d = parsed.data;
      const { data, error } = await supabase.rpc("hr_speak_up", {
        p_org: ws.organisation.id,
        p_payload: {
          kind: d.kind,
          location_id: d.locationId,
          about: d.about,
          reader: d.reader,
          text: d.text,
          nameless: d.nameless,
        },
        p_client_id: d.clientId,
      });
      if (error) await throwCaseError(error, t);
      const sent = data as Sent;
      if (!sent.sent) throw new ActionError(t(refused(sent.why)));
      return {
        message: t("sent"),
        value: sent.code,
        warning: sent.changed ? t("firstArrived") : undefined,
      };
    },
  );
}

/** Who can read a report about this property. */
export async function readersAt(orgSlug: string, locationId: string): Promise<ActionResult> {
  return runAction({ orgSlug }, READ, async ({ ws, supabase, t }) => {
    if (!z.uuid().safeParse(locationId).success) return invalidInput();
    const { data, error } = await supabase.rpc("hr_speak_up_readers", {
      p_org: ws.organisation.id,
      p_about: null,
      p_location: locationId,
    });
    if (error) await throwCaseError(error, t);
    return { message: "", data: data as ReadersAnswer };
  });
}

const codeSchema = z.string().trim().min(8).max(60);

/** Opens a report without a name. The code is sent in the body, never in an address. */
export async function readWithCode(orgSlug: string, code: string): Promise<ActionResult> {
  return runAction({ orgSlug }, READ, async ({ ws, supabase, t }) => {
    if (!codeSchema.safeParse(code).success) throw new ActionError(t("code.wrong"));
    const { data, error } = await supabase.rpc("hr_report_by_code", {
      p_org: ws.organisation.id,
      p_code: code,
    });
    if (error) await throwCaseError(error, t);
    const answer = data as Report & { found: boolean };
    if (!answer.found) throw new ActionError(t("code.wrong"));
    return { message: "", data: answer };
  });
}

const which = z.union([z.object({ id: z.uuid() }), z.object({ code: codeSchema })]);
export type WhichReport = z.infer<typeof which>;

/** An answer from the person who reported. */
export async function replyToReport(orgSlug: string, report: WhichReport, text: string) {
  return onReport(orgSlug, report, async (ids, supabase, t) => {
    const words = z.string().trim().min(2).max(8000).safeParse(text);
    if (!words.success) throw new ActionError(t("errors.text"));
    return supabase.rpc("hr_report_reply", { ...ids, p_text: words.data });
  });
}

/** Nobody can read it any more: the person who reported chooses somebody else. */
export async function chooseReader(orgSlug: string, report: WhichReport, reader: string) {
  return onReport(orgSlug, report, async (ids, supabase) => {
    if (!z.uuid().safeParse(reader).success) return invalidInput();
    return supabase.rpc("hr_report_choose_reader", { ...ids, p_reader: reader });
  });
}

type Ids = { p_org: string; p_report: string | null; p_code: string | null };
type Context = Parameters<Parameters<typeof runAction>[2]>[0];

async function onReport(
  orgSlug: string,
  report: WhichReport,
  call: (
    ids: Ids,
    supabase: Context["supabase"],
    t: Context["t"],
  ) => PromiseLike<{ data: unknown; error: Parameters<typeof throwCaseError>[0] | null }>,
): Promise<ActionResult> {
  return runAction(
    { orgSlug },
    { namespace: NS, revalidate: "id" in (report ?? {}) },
    async ({ ws, supabase, t }) => {
      const r = which.safeParse(report);
      if (!r.success) return invalidInput();
      const { data, error } = await call(
        {
          p_org: ws.organisation.id,
          p_report: "id" in r.data ? r.data.id : null,
          p_code: "code" in r.data ? r.data.code : null,
        },
        supabase,
        t,
      );
      if (error) await throwCaseError(error, t);
      const sent = data as Sent;
      if (!sent.sent) throw new ActionError(t(refused(sent.why)));
      return { message: t("answerSent") };
    },
  );
}
