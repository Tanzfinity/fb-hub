"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { addDays, londonToday } from "@/core/time";
import { daysInside } from "./planning";
import { leaveTaken, normalDayHours } from "./entitlement";
import { loadHolidayBalances } from "./entitlement-data";
import { recordWarnings } from "./leave-warnings";
import { needsConfirm, type RecordWarnings } from "./requests/logic";
import { londonParts, workedHours } from "./working-time";

/**
 * The rota's leave window. A manager picks who, when and the type of leave;
 * the window then shows the shifts the leave overlaps and the person's holiday
 * balance, and saves the leave (approved or pending) together with what to do
 * with those shifts, in one database call under the manager's own RLS.
 */

const MANAGE = {
  namespace: "rota.leaveWindow",
  module: "rota" as const,
  permissions: ["rota.manage" as const],
};
const TIME = /^\d{2}:\d{2}$/;

const whenSchema = z
  .object({
    orgSlug: z.string(),
    membershipId: z.uuid(),
    typeId: z.uuid(),
    startsOn: z.iso.date(),
    endsOn: z.iso.date(),
    startTime: z.string().regex(TIME).nullable(),
    endTime: z.string().regex(TIME).nullable(),
  })
  .refine((d) => d.endsOn >= d.startsOn, { path: ["endsOn"] })
  .refine((d) => (d.startTime === null) === (d.endTime === null), { path: ["endTime"] })
  .refine((d) => d.startTime === null || (d.startsOn === d.endsOn && d.endTime! > d.startTime), {
    path: ["endTime"],
  })
  // At most a year at a time.
  .refine((d) => d.endsOn <= addDays(d.startsOn, 366), { path: ["endsOn"] });

export type LeaveOverlap = {
  id: string;
  date: string;
  start: string;
  end: string;
  hours: number;
  departmentId: string | null;
};

export type LeavePreview = {
  shifts: LeaveOverlap[];
  /** Days of leave asked for (every calendar day counts, as for the balance). */
  days: number;
  /** Suggested hours for each day of leave. */
  hoursPerDay: number;
  /** Department of the first overlapping shift, if any. */
  departmentId: string | null;
  /** Set for types that use the holiday allowance (in hours; none for agency or rolled-up pay). */
  balance: {
    entitlement: number;
    booked: number;
    pending: number;
    left: number;
    /** What is left once this leave is added. */
    after: number;
  } | null;
  /** The person's unavailability and the department's cover on those dates (confirm, never a block). */
  warnings: RecordWarnings;
};

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const round = (n: number) => Math.round(n * 100) / 100;
const num = (v: number | string | null | undefined) =>
  v === null || v === undefined ? null : Number(v);

/** Step 2's facts: overlapping shifts, the balance and sensible defaults. */
export async function previewLeave(input: z.input<typeof whenSchema>): Promise<ActionResult> {
  return runAction(
    { orgSlug: input.orgSlug },
    { ...MANAGE, revalidate: false },
    async ({ ws, supabase, t }) => {
      const parsed = whenSchema.safeParse(input);
      if (!parsed.success) throw new ActionError(t("errors.when"));
      const d = parsed.data;
      const org = ws.organisation.id;
      const [warnings, type, shifts, settings, workingDays, assignment, bank] = await Promise.all([
        recordWarnings(supabase, {
          org,
          membershipId: d.membershipId,
          from: d.startsOn,
          to: d.endsOn,
          startTime: d.startTime,
          endTime: d.endTime,
        }),
        supabase
          .from("leave_types")
          .select("uses_allowance, archived_at, system_key")
          .eq("id", d.typeId)
          .eq("organisation_id", org)
          .maybeSingle(),
        // Shifts that start on those dates in London (UTC bounds a day wider).
        supabase
          .from("shifts")
          .select("id, starts_at, ends_at, break_minutes, department_id")
          .eq("organisation_id", org)
          .eq("membership_id", d.membershipId)
          .gte("starts_at", `${addDays(d.startsOn, -1)}T00:00:00Z`)
          .lt("starts_at", `${addDays(d.endsOn, 2)}T00:00:00Z`)
          .order("starts_at")
          .order("id")
          .limit(1000),
        supabase
          .from("rota_settings")
          .select("leave_day_hours")
          .eq("organisation_id", org)
          .maybeSingle(),
        supabase
          .from("rota_people")
          .select("contracted_hours, working_days")
          .eq("membership_id", d.membershipId)
          .maybeSingle(),
        supabase
          .from("employee_assignments")
          .select("department_id, is_primary")
          .eq("organisation_id", org)
          .eq("membership_id", d.membershipId)
          // Home row first, then the main department there.
          .order("is_primary", { ascending: false })
          .order("is_main_department", { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from("bank_holidays")
          .select("holiday_on")
          .eq("organisation_id", org)
          .gte("holiday_on", d.startsOn)
          .lte("holiday_on", d.endsOn),
      ]);
      for (const r of [type, shifts, settings, workingDays, assignment, bank]) {
        if (r.error) await throwDbError(r.error);
      }
      if (!type.data || type.data.archived_at) return invalidInput();
      // The same rule as a staff request: no leave over the person's open or approved leave.
      if (warnings.leave) throw new ActionError(t("errors.overlap"));

      const overlap: LeaveOverlap[] = (shifts.data ?? [])
        .map((s) => {
          const a = londonParts(s.starts_at);
          const b = londonParts(s.ends_at);
          return {
            id: s.id,
            date: a.date,
            start: s.starts_at,
            end: s.ends_at,
            hours: round(
              workedHours({
                startsAt: s.starts_at,
                endsAt: s.ends_at,
                breakMinutes: s.break_minutes,
              }),
            ),
            departmentId: s.department_id,
            from: a.minutes,
            to: b.date === a.date ? b.minutes : 24 * 60,
          };
        })
        .filter((s) => s.date >= d.startsOn && s.date <= d.endsOn)
        .filter(
          (s) =>
            d.startTime === null || (s.from < minutes(d.endTime!) && s.to > minutes(d.startTime)),
        )
        .map((s) => ({
          id: s.id,
          date: s.date,
          start: s.start,
          end: s.end,
          hours: s.hours,
          departmentId: s.departmentId,
        }));

      const days = daysInside(d.startsOn, d.endsOn, d.startsOn, d.endsOn);
      // The person's normal day: contracted hours ÷ days worked a week, else the business's.
      const dayHours = normalDayHours({
        contractedHours: num(workingDays.data?.contracted_hours),
        workingDays: workingDays.data?.working_days ?? null,
        orgDayHours: num(settings.data?.leave_day_hours),
      });
      const hoursPerDay =
        d.startTime !== null ? round((minutes(d.endTime!) - minutes(d.startTime)) / 60) : dayHours;

      let balance: LeavePreview["balance"] = null;
      if (type.data.uses_allowance) {
        const today = londonToday();
        const b = (
          await loadHolidayBalances(supabase, org, [d.membershipId], today).catch(() => new Map())
        ).get(d.membershipId);
        if (b?.hasBalance) {
          // This leave, counted the same way as the balance and payroll (normal working days,
          // bank holidays on them included).
          const asked = leaveTaken({
            year: { from: b.from, to: b.to },
            workingDays: workingDays.data?.working_days ?? null,
            dayHours: b.dayHours ?? dayHours,
            requests: [
              {
                kind: "annual_leave",
                status: "pending",
                startsOn: d.startsOn,
                endsOn: d.endsOn,
                startTime: d.startTime,
                endTime: d.endTime,
                hoursPerDay: null,
                bankHolidayType: type.data.system_key === "bank_holiday",
              },
            ],
          }).pendingHours;
          balance = {
            entitlement: b.entitlementHours,
            booked: b.bookedHours,
            pending: b.pendingHours,
            left: b.leftHours,
            after: round(b.leftHours - b.pendingHours - asked),
          };
        }
      }

      const preview: LeavePreview = {
        shifts: overlap,
        days,
        hoursPerDay,
        departmentId:
          overlap.find((s) => s.departmentId)?.departmentId ??
          assignment.data?.department_id ??
          null,
        balance,
        warnings,
      };
      return { status: "success", message: "", data: preview };
    },
  );
}

const saveSchema = z.object({
  hours: z.number().gt(0).max(24).nullable(),
  note: z.string().trim().max(300),
  departmentId: z.uuid().nullable(),
  pending: z.boolean(),
  overlap: z.enum(["keep", "vacate", "delete"]),
  /** The manager has seen the unavailability and cover warnings and records anyway. */
  confirmed: z.boolean().default(false),
});

/** Saves the leave and applies the choice for overlapping shifts, in one transaction. */
export async function saveLeave(
  input: z.input<typeof whenSchema> & z.input<typeof saveSchema>,
): Promise<ActionResult> {
  return runAction({ orgSlug: input.orgSlug }, MANAGE, async ({ ws, supabase, t }) => {
    const when = whenSchema.safeParse(input);
    const rest = saveSchema.safeParse(input);
    if (!when.success) throw new ActionError(t("errors.when"));
    if (!rest.success) return invalidInput();
    const d = { ...when.data, ...rest.data };
    const warnings = await recordWarnings(supabase, {
      org: ws.organisation.id,
      membershipId: d.membershipId,
      from: d.startsOn,
      to: d.endsOn,
      startTime: d.startTime,
      endTime: d.endTime,
    });
    if (warnings.leave) throw new ActionError(t("errors.overlap"));
    if (needsConfirm(warnings) && !d.confirmed) throw new ActionError(t("errors.confirm"));
    const { data, error } = await supabase.rpc("record_leave_with_shifts", {
      p_org: ws.organisation.id,
      p_membership: d.membershipId,
      p_type: d.typeId,
      p_from: d.startsOn,
      p_to: d.endsOn,
      p_hours: d.hours,
      p_note: d.note || null,
      p_start_time: d.startTime,
      p_end_time: d.endTime,
      p_department: d.departmentId,
      p_pending: d.pending,
      p_overlap: d.overlap,
    });
    if (error) await throwDbError(error);
    const changed = Number((data as { shifts?: number } | null)?.shifts ?? 0);
    const key = d.pending ? "savedPending" : "savedApproved";
    return {
      message:
        d.overlap === "keep" || changed === 0
          ? t(key)
          : t(d.overlap === "vacate" ? "savedVacated" : "savedDeleted", { n: changed }),
    };
  });
}

/** Deletes leave from the rota (it is kept as cancelled and the person is told). */
export async function deleteLeave(input: {
  orgSlug: string;
  leaveId: string;
}): Promise<ActionResult> {
  return runAction({ orgSlug: input.orgSlug }, MANAGE, async ({ supabase, t }) => {
    const id = z.uuid().safeParse(input.leaveId);
    if (!id.success) return invalidInput();
    // Managers in scope only, never their own leave; checked by the function.
    const { error } = await supabase.rpc("cancel_leave", { p_id: id.data });
    if (error) await throwDbError(error);
    return { message: t("deleted") };
  });
}
