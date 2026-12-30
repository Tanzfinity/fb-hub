"use server";

import { createHash, randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import type { PostgrestError } from "@supabase/supabase-js";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import {
  ActionError,
  invalidInput,
  runAction,
  throwDbError,
  type ActionContext,
} from "@/core/server-action";
import type { Json } from "@/lib/supabase/database.types";
import { siteOrigin } from "@/lib/site-origin";
import { startingContent } from "../letters/content";
import { MOVES, readPounds, SOURCES } from "./shared";

/**
 * Hiring. The database decides everything again: two-step sign-in, the place somebody hires for,
 * their own applications, and that a person made each decision. Nothing here is logged with a name,
 * a date or pay.
 */
const HIRE = {
  namespace: "hr.hiring",
  module: "hr_pay" as const,
  permissions: ["hr.hire" as const],
};
const APPROVE = { ...HIRE, permissions: ["hr.approve" as const] };
const HR = { ...HIRE, permissions: ["hr.view" as const] };
/** An interviewer needs no permission of their own: being asked to the interview is what counts. */
const ASKED = { namespace: "hr.hiring", module: "hr_pay" as const };
const FILE_LINK_SECONDS = 60;

const version = z.coerce.number().int().min(0);
const optionalId = z.union([z.literal(""), z.uuid()]);
const day = z.iso.date();
const line = (max: number) => z.string().trim().max(max);

/** "Not found." is the same for another business's records, a place out of reach and nothing at all. */
async function fail(error: PostgrestError, t: ActionContext["t"]): Promise<never> {
  if (error.code === "P0002") throw new ActionError(t("gone"));
  if (error.code === "42501" && error.message.startsWith("Somebody else"))
    throw new ActionError(error.message);
  return throwDbError(error);
}

const fields = (fd: FormData, ...names: string[]) =>
  Object.fromEntries(names.map((n) => [n, String(fd.get(n) ?? "")]));

type Answer = PromiseLike<{ data: unknown; error: PostgrestError | null }>;
/** One change to one applicant. */
function onApplicant(
  fd: FormData,
  message: string,
  call: (id: string, seen: number, ctx: ActionContext) => Answer | Promise<never>,
  options: typeof HIRE | typeof HR = HIRE,
) {
  return runAction(fd, options, async (ctx) => {
    const id = z.uuid().safeParse(fd.get("applicantId"));
    const seen = version.safeParse(fd.get("seen") ?? 0);
    if (!id.success || !seen.success) return invalidInput();
    const { error } = await call(id.data, seen.data, ctx);
    if (error) await fail(error, ctx.t);
    return { message: ctx.t(message) };
  });
}

// ---- vacancies ----------------------------------------------------------

const vacancySchema = z.object({
  id: optionalId,
  seen: z.union([z.literal(""), version]),
  position: z.uuid(),
  place: z.string().regex(/^[0-9a-f-]{36}(\/[0-9a-f-]{36})?$/),
  places: z.coerce.number().int().min(1).max(50),
  hours: line(200),
  payPer: z.enum(["hour", "year"]),
  about: line(4000),
  why: z.enum(["new", "replaces"]),
  replaces: optionalId,
  note: line(500),
  look: line(2000),
});

export async function saveVacancy(_: ActionResult, fd: FormData) {
  return runAction(fd, HIRE, async ({ ws, supabase, t }) => {
    const parsed = vacancySchema.safeParse(fields(fd, ...Object.keys(vacancySchema.shape)));
    const from = readPounds(String(fd.get("payFrom") ?? ""));
    const to = readPounds(String(fd.get("payTo") ?? ""));
    if (from === undefined || to === undefined) throw new ActionError(t("errors.pay"));
    if (!parsed.success) return invalidInput();
    const v = parsed.data;
    const [location, department] = v.place.split("/");
    const { error } = await supabase.rpc("hr_ask_vacancy", {
      p_org: ws.organisation.id,
      p_id: v.id || null,
      p_seen: v.seen === "" ? null : v.seen,
      p_payload: {
        position_id: v.position,
        location_id: location!,
        department_id: department ?? null,
        places: v.places,
        hours: v.hours,
        pay_from_pence: from,
        pay_to_pence: to,
        pay_per: v.payPer,
        show_pay: fd.get("showPay") === "on",
        about: v.about,
        why: v.why,
        replaces_id: v.why === "replaces" ? v.replaces || null : null,
        note: v.note,
        score_questions: v.look
          .split("\n")
          .map((q) => q.trim())
          .filter(Boolean),
        on_page: fd.get("onPage") === "on",
      },
    });
    if (error) await fail(error, t);
    return { message: t("vacancies.saved") };
  });
}

export async function decideVacancy(_: ActionResult, fd: FormData) {
  return runAction(fd, APPROVE, async ({ supabase, t }) => {
    const parsed = z
      .object({ id: z.uuid(), seen: version, answer: z.enum(["yes", "no"]), note: line(500) })
      .safeParse(fields(fd, "id", "seen", "answer", "note"));
    if (!parsed.success) return invalidInput();
    const d = parsed.data;
    const { error } = await supabase.rpc("hr_decide_vacancy", {
      p_id: d.id,
      p_seen: d.seen,
      p_approve: d.answer === "yes",
      p_note: d.note || null,
    });
    if (error) await fail(error, t);
    return { message: t(d.answer === "yes" ? "vacancies.approved" : "vacancies.sentBack") };
  });
}

export async function switchVacancy(_: ActionResult, fd: FormData) {
  return runAction(fd, HIRE, async ({ supabase, t }) => {
    const parsed = z
      .object({ id: z.uuid(), seen: version, what: z.enum(["close", "show", "hide"]) })
      .safeParse(fields(fd, "id", "seen", "what"));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("hr_vacancy_switch", {
      p_id: parsed.data.id,
      p_seen: parsed.data.seen,
      p_what: parsed.data.what,
    });
    if (error) await fail(error, t);
  });
}

// ---- the job page -------------------------------------------------------

export async function saveJobPage(_: ActionResult, fd: FormData) {
  return runAction(fd, HR, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        seen: version,
        text: line(2000),
        slug: line(48).toLowerCase(),
        phone: line(30),
        privacy: line(300),
        limit: z.coerce.number().int().min(1).max(200),
        questions: z.array(line(200)).max(5),
      })
      .safeParse({
        ...fields(fd, "seen", "text", "slug", "phone", "privacy", "limit"),
        questions: fd.getAll("questions"),
      });
    if (!parsed.success) return invalidInput();
    const p = parsed.data;
    const { error } = await supabase.rpc("hr_save_job_page", {
      p_org: ws.organisation.id,
      p_seen: p.seen,
      p_payload: {
        on: fd.get("on") === "on",
        text: p.text,
        questions: p.questions.filter(Boolean),
        slug: p.slug,
        phone: p.phone,
        privacy_url: p.privacy,
        daily_limit: p.limit,
      },
    });
    if (error) await fail(error, t);
    return { message: t("page.saved") };
  });
}

// ---- applicants ---------------------------------------------------------

export async function addApplicant(_: ActionResult, fd: FormData) {
  let to = "";
  const result = await runAction(fd, HIRE, async ({ supabase, t, base }) => {
    const parsed = z
      .object({
        vacancy: z.uuid(),
        name: line(80).min(1),
        email: line(200),
        phone: line(30),
        source: z.enum(SOURCES),
        sourceName: line(80),
      })
      .safeParse(fields(fd, "vacancy", "name", "email", "phone", "source", "sourceName"));
    if (!parsed.success) return invalidInput();
    const a = parsed.data;
    const { data, error } = await supabase.rpc("hr_add_applicant", {
      p_vacancy: a.vacancy,
      p_payload: {
        name: a.name,
        email: a.email,
        phone: a.phone,
        source: a.source,
        source_name: a.sourceName,
      },
    });
    if (error) await fail(error, t);
    to = `${base}/staff/hiring/${data}`;
  });
  if (to && result.status === "success") redirect(to);
  return result;
}

export async function moveApplicant(_: ActionResult, fd: FormData) {
  return onApplicant(fd, "person.moved", async (id, seen, { supabase }) => {
    const stage = z.enum([...MOVES, "not_this_time", "withdrew"]).safeParse(fd.get("stage"));
    const reason = line(300).safeParse(fd.get("reason") ?? "");
    if (!stage.success || !reason.success) return invalidInput();
    return supabase.rpc("hr_move_applicant", {
      p_id: id,
      p_seen: seen,
      p_stage: stage.data,
      p_reason: reason.data || null,
    });
  });
}

export async function addNote(_: ActionResult, fd: FormData) {
  return onApplicant(fd, "person.noted", async (id, _seen, { supabase }) =>
    supabase.rpc("hr_note_applicant", { p_id: id, p_text: String(fd.get("text") ?? "") }),
  );
}

export async function saveInterview(_: ActionResult, fd: FormData) {
  return onApplicant(fd, "interview.saved", async (id, _seen, { supabase, t }) => {
    const cancel = fd.get("cancel") === "on";
    const parsed = z
      .object({
        interview: optionalId,
        interviewSeen: z.union([z.literal(""), version]),
        on: z.union([z.literal(""), day]),
        at: z.union([z.literal(""), z.string().regex(/^\d{2}:\d{2}$/)]),
        place: line(200),
        people: z.array(z.uuid()).max(6),
      })
      .safeParse({
        ...fields(fd, "interview", "interviewSeen", "on", "at", "place"),
        people: fd.getAll("people"),
      });
    if (!parsed.success) return invalidInput();
    const i = parsed.data;
    if (!cancel && !i.people.length) throw new ActionError(t("errors.people"));
    return supabase.rpc("hr_save_interview", {
      p_applicant: id,
      p_id: i.interview || null,
      p_seen: i.interviewSeen === "" ? null : i.interviewSeen,
      p_payload: cancel
        ? { cancel: true }
        : { on_date: i.on, at_time: i.at, place: i.place, people: i.people },
    });
  });
}

export async function giveScores(_: ActionResult, fd: FormData) {
  return runAction(fd, ASKED, async ({ supabase, t }) => {
    const parsed = z
      .object({
        interview: z.uuid(),
        questions: z.array(line(200)).max(8),
        scores: z.array(z.union([z.literal(""), z.coerce.number().int().min(1).max(5)])).max(8),
        notes: z.array(line(500)).max(8),
        note: line(1000),
      })
      .safeParse({
        interview: fd.get("interview"),
        questions: fd.getAll("question"),
        scores: fd.getAll("question").map((_q, i) => String(fd.get(`score-${i}`) ?? "")),
        notes: fd.getAll("question").map((_q, i) => String(fd.get(`note-${i}`) ?? "")),
        note: String(fd.get("note") ?? ""),
      });
    if (!parsed.success) return invalidInput();
    const s = parsed.data;
    const { error } = await supabase.rpc("hr_give_scores", {
      p_interview: s.interview,
      p_questions: s.questions,
      p_answers: s.questions.map((_q, i) => ({
        score: s.scores[i] === "" ? null : (s.scores[i] ?? null),
        note: s.notes[i] ?? "",
      })),
      p_note: s.note || null,
    });
    if (error) await fail(error, t);
    return { message: t("scores.given") };
  });
}

export async function makeOffer(_: ActionResult, fd: FormData) {
  return onApplicant(fd, "offer.saved", async (id, seen, { supabase, t }) => {
    const pay = readPounds(String(fd.get("pay") ?? ""));
    const per = z.enum(["hour", "year"]).safeParse(fd.get("payPer"));
    const starts = day.safeParse(fd.get("startsOn"));
    if (!pay || !per.success) throw new ActionError(t("errors.pay"));
    if (!starts.success) throw new ActionError(t("errors.firstDay"));
    return supabase.rpc("hr_make_offer", {
      p_id: id,
      p_seen: seen,
      p_pay_pence: pay,
      p_pay_per: per.data,
      p_starts_on: starts.data,
    });
  });
}

/** An offer above the pay approved for the vacancy: somebody who did not write it says yes or no. */
export async function decideOffer(_: ActionResult, fd: FormData) {
  return runAction(fd, APPROVE, async ({ supabase, t }) => {
    const parsed = z
      .object({ id: z.uuid(), seen: version, answer: z.enum(["yes", "no"]), note: line(500) })
      .safeParse(fields(fd, "id", "seen", "answer", "note"));
    if (!parsed.success) return invalidInput();
    const d = parsed.data;
    const { error } = await supabase.rpc("hr_decide_offer", {
      p_id: d.id,
      p_seen: d.seen,
      p_approve: d.answer === "yes",
      p_note: d.note || null,
    });
    if (error) await fail(error, t);
    return { message: t(d.answer === "yes" ? "offer.approvedSaid" : "offer.refusedSaid") };
  });
}

export async function takeBackOffer(_: ActionResult, fd: FormData) {
  return onApplicant(fd, "offer.takenBack", async (id, seen, { supabase }) =>
    supabase.rpc("hr_take_back_offer", { p_id: id, p_seen: seen }),
  );
}

/**
 * "Hired": makes the invitation with the app's own invitation functions and shows its link once.
 * Nothing is sent. The database checks the plan's number of people.
 */
export async function hire(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { ...HIRE, permissions: ["hr.hire", "people.manage"] },
    async ({ ws, supabase, t }) => {
      const parsed = z
        .object({
          applicantId: z.uuid(),
          seen: version,
          email: z.union([z.literal(""), z.email()]),
          role: optionalId,
        })
        .safeParse(fields(fd, "applicantId", "seen", "email", "role"));
      if (!parsed.success) return invalidInput();
      const h = parsed.data;
      const token = randomBytes(32).toString("base64url");
      const { data, error } = await supabase.rpc("hr_hire", {
        p_id: h.applicantId,
        p_seen: h.seen,
        p_email: h.email,
        p_role: h.role || null,
        p_token_hash: createHash("sha256").update(token, "utf8").digest("hex"),
        p_contract: startingContent("contract", { employer: ws.organisation.name }) as Json,
        p_again: fd.get("again") === "on",
      });
      if (error) {
        if (error.hint === "invitation_open_elsewhere" || error.code === "23505")
          throw new ActionError(t("hire.openElsewhere"));
        await fail(error, t);
      }
      if (data !== "invited")
        return { message: t(`hire.${data === "inside" ? "inside" : "already"}`) };
      return { message: t("hire.made"), link: `${await siteOrigin()}/invite/${token}` };
    },
  );
}

export async function worksHere(_: ActionResult, fd: FormData) {
  return onApplicant(fd, "saved", async (id, _seen, { supabase }) => {
    const member = z.uuid().safeParse(fd.get("membershipId"));
    if (!member.success) return invalidInput();
    return supabase.rpc("hr_applicant_works_here", {
      p_id: id,
      p_membership: member.data,
      p_same: fd.get("same") === "yes",
    });
  });
}

/** An empty reason ends it. */
export async function holdApplicant(_: ActionResult, fd: FormData) {
  return onApplicant(
    fd,
    "saved",
    async (id, _seen, { supabase }) =>
      supabase.rpc("hr_hold_applicant", {
        p_id: id,
        p_reason: String(fd.get("reason") ?? "").trim(),
      }),
    HR,
  );
}

export async function deleteApplicant(_: ActionResult, fd: FormData) {
  let to = "";
  const result = await runAction(fd, HIRE, async ({ supabase, t, base }) => {
    const id = z.uuid().safeParse(fd.get("applicantId"));
    if (!id.success) return invalidInput();
    const { error } = await supabase.rpc("hr_delete_applicant", { p_id: id.data });
    if (error) await fail(error, t);
    to = `${base}/staff/hiring`;
  });
  if (to && result.status === "success") redirect(to);
  return result;
}

/** A link that lasts one minute and downloads: the file never opens inside Taventra. */
export async function openApplicantFile(orgSlug: string, applicationId: string) {
  return runAction({ orgSlug }, { ...HIRE, revalidate: false }, async ({ ws, supabase, t }) => {
    if (!z.uuid().safeParse(applicationId).success) return invalidInput();
    const { data: path, error } = await supabase.rpc("hr_open_applicant_file", {
      p_application: applicationId,
    });
    if (error) await fail(error, t);
    if (typeof path !== "string" || !path.startsWith(`${ws.organisation.id}/`))
      return invalidInput();
    const { data, error: signError } = await supabase.storage
      .from("applicant-files")
      .createSignedUrl(path, FILE_LINK_SECONDS, { download: "application.pdf" });
    if (signError || !data?.signedUrl) throw new ActionError(t("errors.open"));
    return { message: "", value: data.signedUrl };
  });
}
