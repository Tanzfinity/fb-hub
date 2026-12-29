"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { INCIDENT_SEVERITIES } from "@/modules/incidents/constants";
import { DAYS_OFF, INJURY_KINDS, REPORTED_HOW, REPORT_CHOICES } from "./shared";

/**
 * Accident records. The issue says that an accident happened and where; the name and the injury go
 * only to the private record. The database refuses in plain words and never repeats what was written.
 */
const NS = "hr.accidents";

const str = (max: number) => z.string().trim().max(max);
const facts = {
  happened_on: z.union([z.literal(""), z.iso.date()]),
  happened_at: z.union([z.literal(""), z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/)]),
  place: str(200),
  what_happened: str(4000),
  person_job: str(120),
  injury: str(2000),
  injury_kinds: z.array(z.enum(INJURY_KINDS)),
  to_hospital: z.boolean(),
  first_aid: str(1000),
};
const factsSchema = z.object({ ...facts, at_work: z.boolean() });

function readFacts(fd: FormData) {
  const at = fd.get("at_work");
  return {
    ...Object.fromEntries(
      [
        "happened_on",
        "happened_at",
        "place",
        "what_happened",
        "person_job",
        "injury",
        "first_aid",
      ].map((k) => [k, fd.get(k) ?? ""]),
    ),
    injury_kinds: fd.getAll("injury_kinds"),
    to_hospital: fd.get("to_hospital") === "on",
    at_work: at === "yes" ? true : at === "no" ? false : undefined,
  };
}

function person(fd: FormData) {
  const id = z.uuid().safeParse(fd.get("person"));
  return id.success
    ? { user_id: id.data }
    : {
        name: str(120)
          .catch("")
          .parse(fd.get("name") ?? ""),
      };
}

const issueSchema = z.object({
  location_id: z.uuid(),
  department_id: z.union([z.literal(""), z.uuid()]),
  severity: z.enum(INCIDENT_SEVERITIES),
  make_safe: str(2000),
});

/** "Accident or injury" on the Report an issue form: the issue and its private record, both or none. */
export async function reportAccident(_: ActionResult, fd: FormData) {
  let to = "";
  const result = await runAction(
    fd,
    { namespace: NS, module: "incidents", permissions: ["incidents.report"] },
    async ({ ws, supabase, t, base }) => {
      const issue = issueSchema.safeParse({
        location_id: fd.get("locationId"),
        department_id: fd.get("departmentId") ?? "",
        severity: fd.get("severity"),
        make_safe: fd.get("description") ?? "",
      });
      if (!issue.success) return invalidInput();
      const record = factsSchema.safeParse(readFacts(fd));
      if (!record.success)
        throw new ActionError(
          t(record.error.issues[0]?.path[0] === "at_work" ? "errors.atWork" : "errors.details"),
        );
      const { data, error } = await supabase.rpc("hr_report_accident", {
        p_org: ws.organisation.id,
        p_issue: issue.data,
        p_payload: { ...record.data, person: person(fd) },
      });
      if (error) await throwDbError(error);
      to = `${base}/issues/${data}?reported=1`;
    },
  );
  if (to && result.status === "success") redirect(to);
  return result;
}

const HR = { namespace: NS, module: "hr_pay" as const, permissions: ["hr.view" as const] };
const date = z.union([z.literal(""), z.iso.date()]);
const decisionSchema = z.object({
  back_on: date,
  days_off: z.enum(DAYS_OFF),
  report_choice: z.enum(REPORT_CHOICES),
  choice_reason: str(1000),
  reported_on: date,
  reported_how: z.union([z.literal(""), z.enum(REPORTED_HOW)]),
  reference: str(60),
});

async function save(fd: FormData, payload: (fd: FormData) => object | null) {
  return runAction(fd, HR, async ({ supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("accidentId"));
    const seen = z.coerce.number().int().positive().safeParse(fd.get("version"));
    const body = payload(fd);
    if (!id.success || !seen.success || !body) return invalidInput();
    const { error } = await supabase.rpc("hr_save_accident", {
      p_id: id.data,
      p_seen: seen.data,
      p_payload: JSON.parse(JSON.stringify(body)),
    });
    if (error?.code === "P0002") throw new ActionError(t("gone"));
    if (error) await throwDbError(error);
    return { message: t("saved") };
  });
}

/** Days off, and what a person decided about reporting it. */
export async function saveDecision(_: ActionResult, fd: FormData) {
  return save(fd, () => {
    const d = decisionSchema.safeParse(
      Object.fromEntries(Object.keys(decisionSchema.shape).map((k) => [k, fd.get(k) ?? ""])),
    );
    return d.success ? d.data : null;
  });
}

/** A correction: the words as they were stay in the record. */
export async function correctAccident(_: ActionResult, fd: FormData) {
  return save(fd, () => {
    const d = factsSchema.safeParse(readFacts(fd));
    if (!d.success) return null;
    const who = person(fd);
    // Nobody chosen and no new name: the person stays as they are.
    return "name" in who && !who.name ? d.data : { ...d.data, person: who };
  });
}
