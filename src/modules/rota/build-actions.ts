"use server";

import ExcelJS from "exceljs";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { listTeam } from "@/core/people";
import {
  ActionError,
  invalidInput,
  runAction,
  throwDbError,
  type Translate,
} from "@/core/server-action";
import type { Workspace } from "@/core/tenancy";
import { addDays } from "@/core/time";
import type { createClient } from "@/lib/supabase/server";
import { candidateContext, managerScope } from "./data";
import { NEW_PREFIX, onDate, shiftDate, type BoardShift } from "./draft";
import { IMPORT_MAX_ROWS, parseCsv, parseShiftRows, type ImportProblem } from "./import-parse";
import { rankCandidates } from "./planning";
import { regularForWeek } from "./regular";
import { plansDepartment } from "./scope";
import { shiftTimes, weekBounds, weekDays } from "./week";
import { fetchAll } from "@/lib/supabase/fetch-all";

/**
 * Building a week on the rota board: copying an earlier week, regular
 * schedules, filling open shifts and importing a spreadsheet. These actions
 * only read and return proposals; the board shows them as unsaved changes,
 * and nothing is written until the manager reviews and saves.
 */

const MANAGE = {
  namespace: "rota",
  module: "rota" as const,
  permissions: ["rota.manage" as const],
};
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isMonday = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay() === 1;
const weekInput = z.object({
  orgSlug: z.string().min(1),
  locationId: z.uuid(),
  week: z.string().regex(DATE).refine(isMonday),
});

export type BuildProposal = {
  adds: BoardShift[];
  assigns: { id: string; membershipId: string }[];
  /** Why rows were left out (already translated). */
  skipped: string[];
};

let seq = 0;
const newId = () => `${NEW_PREFIX}srv-${Date.now().toString(36)}-${(seq++).toString(36)}`;

const draftShift = (
  s: Omit<
    BoardShift,
    "id" | "status" | "changed" | "requiredSkillId" | "breakStart" | "isTraining"
  > &
    Partial<Pick<BoardShift, "requiredSkillId" | "breakStart" | "isTraining">>,
): BoardShift => ({
  requiredSkillId: null,
  breakStart: null,
  isTraining: false,
  ...s,
  id: newId(),
  status: "draft",
  changed: false,
});

type Busy = { membershipId: string; startsAt: string; endsAt: string };
const overlaps = (
  busy: Busy[],
  s: { membershipId: string | null; startsAt: string; endsAt: string },
) =>
  s.membershipId !== null &&
  busy.some(
    (b) =>
      b.membershipId === s.membershipId &&
      Date.parse(b.startsAt) < Date.parse(s.endsAt) &&
      Date.parse(s.startsAt) < Date.parse(b.endsAt),
  );

const busySchema = z
  .array(
    z.object({
      membershipId: z.uuid(),
      startsAt: z.iso.datetime({ offset: true }),
      endsAt: z.iso.datetime({ offset: true }),
    }),
  )
  .max(2000);

/**
 * A department manager plans only their own departments: shifts elsewhere
 * (and property-wide shifts) are left out of a proposal and listed as skipped,
 * rather than failing when the week is saved.
 */
async function departmentFilter(
  ws: Workspace,
  supabase: Awaited<ReturnType<typeof createClient>>,
  locationId: string,
) {
  const { data, error } = await supabase
    .from("employee_assignments")
    .select("department_id")
    .eq("organisation_id", ws.organisation.id)
    .eq("location_id", locationId)
    .eq("membership_id", ws.membershipId);
  if (error) await throwDbError(error);
  const scope = managerScope(ws, data ?? []);
  return (adds: BoardShift[]) => {
    const kept = adds.filter((s) => plansDepartment(scope, s.departmentId));
    return { kept, dropped: adds.length - kept.length };
  };
}

/** Applies the department filter to a proposal and adds the "skipped" line. */
function scoped(
  filter: Awaited<ReturnType<typeof departmentFilter>>,
  adds: BoardShift[],
  skipped: string[],
  t: Translate,
): BuildProposal {
  const { kept, dropped } = filter(adds);
  return {
    adds: kept,
    assigns: [],
    skipped: dropped ? [t("build.notYourDepartment", { count: dropped }), ...skipped] : skipped,
  };
}

/**
 * Copies an earlier week (last week, or two weeks ago for a fortnightly
 * pattern) or the regular schedules into this week. `busy` is the person's
 * shifts on the board now (including unsaved changes); clashes are left out.
 */
export async function proposeWeek(
  input: z.input<typeof weekInput> & {
    source: "lastWeek" | "twoWeeksAgo" | "regular";
    busy: Busy[];
  },
): Promise<ActionResult> {
  const parsed = weekInput
    .extend({ source: z.enum(["lastWeek", "twoWeeksAgo", "regular"]), busy: busySchema })
    .safeParse(input);
  if (!parsed.success) return invalidInput();
  const d = parsed.data;
  return runAction({ orgSlug: d.orgSlug }, MANAGE, async ({ ws, supabase, t }) => {
    const org = ws.organisation.id;
    const inScope = await departmentFilter(ws, supabase, d.locationId);
    const adds: BoardShift[] = [];
    let clashes = 0;
    let elsewhere = 0;
    const busy = [...d.busy];
    const take = (s: BoardShift) => {
      if (!inScope([s]).kept.length) return elsewhere++;
      if (overlaps(busy, s)) return clashes++;
      adds.push(s);
      if (s.membershipId)
        busy.push({ membershipId: s.membershipId, startsAt: s.startsAt, endsAt: s.endsAt });
    };

    if (d.source === "regular") {
      const { data, error } = await supabase
        .from("rota_regular_shifts")
        .select(
          "id, membership_id, department_id, weekday, start_time, end_time, break_minutes, role_label, every_weeks, anchor_week, starts_on, ends_on",
        )
        .eq("organisation_id", org)
        .eq("location_id", d.locationId);
      if (error) throw new ActionError(t("build.loadFailed"));
      const rows = regularForWeek(
        (data ?? []).map((r) => ({
          id: r.id,
          membershipId: r.membership_id,
          departmentId: r.department_id,
          weekday: r.weekday,
          start: r.start_time.slice(0, 5),
          end: r.end_time.slice(0, 5),
          breakMinutes: r.break_minutes,
          roleLabel: r.role_label,
          everyWeeks: r.every_weeks === 2 ? 2 : 1,
          anchorWeek: r.anchor_week,
          startsOn: r.starts_on,
          endsOn: r.ends_on,
        })),
        d.week,
      );
      if (!(data ?? []).length) throw new ActionError(t("build.noRegular"));
      for (const r of rows) {
        const times = shiftTimes(r.date, r.start, r.end);
        if (!times) continue;
        take(
          draftShift({
            membershipId: r.membershipId,
            departmentId: r.departmentId,
            ...times,
            breakMinutes: r.breakMinutes,
            roleLabel: r.roleLabel,
            notes: null,
          }),
        );
      }
    } else {
      const back = d.source === "lastWeek" ? 7 : 14;
      const src = weekBounds(addDays(d.week, -back));
      const { data, error } = await fetchAll((from, to) =>
        supabase
          .from("shifts")
          .select(
            "id, membership_id, department_id, starts_at, ends_at, break_minutes, break_start, role_label, notes, is_training, required_skill_id",
          )
          .eq("organisation_id", org)
          .eq("location_id", d.locationId)
          .gte("starts_at", src.startIso)
          .lt("starts_at", src.endIso)
          .order("starts_at")
          .order("id")
          .range(from, to),
      );
      if (error) throw new ActionError(t("build.loadFailed"));
      if (!data?.length) throw new ActionError(t("nothingToCopy"));
      for (const s of data) {
        // The same London clock times, so a week with a clock change stays right.
        const times = onDate(
          { startsAt: s.starts_at, endsAt: s.ends_at },
          addDays(shiftDate({ startsAt: s.starts_at }), back),
        );
        take(
          draftShift({
            membershipId: s.membership_id,
            departmentId: s.department_id,
            ...times,
            breakMinutes: s.break_minutes,
            breakStart: s.break_start,
            roleLabel: s.role_label,
            notes: s.notes,
            isTraining: s.is_training,
            requiredSkillId: s.required_skill_id,
          }),
        );
      }
    }
    const skipped = [
      ...(elsewhere ? [t("build.notYourDepartment", { count: elsewhere })] : []),
      ...(clashes ? [t("build.clashes", { count: clashes })] : []),
    ];
    const proposal: BuildProposal = { adds, assigns: [], skipped };
    return { message: "", data: proposal };
  });
}

/**
 * Adds a saved template's shifts to this week as a proposal. Like copying a
 * week, shifts that clash with the board are left out; nothing is saved here.
 */
export async function proposeTemplate(
  input: z.input<typeof weekInput> & { templateId: string; busy: Busy[] },
): Promise<ActionResult> {
  const parsed = weekInput.extend({ templateId: z.uuid(), busy: busySchema }).safeParse(input);
  if (!parsed.success) return invalidInput();
  const d = parsed.data;
  return runAction({ orgSlug: d.orgSlug }, MANAGE, async ({ ws, supabase, t }) => {
    const [tpl, rows, inScope] = await Promise.all([
      supabase
        .from("rota_templates")
        .select("id")
        .eq("id", d.templateId)
        .eq("organisation_id", ws.organisation.id)
        .eq("location_id", d.locationId)
        .maybeSingle(),
      supabase
        .from("rota_template_shifts")
        .select(
          "id, weekday, start_time, end_time, break_minutes, break_start, membership_id, department_id, role_label, notes, is_training",
        )
        .eq("template_id", d.templateId)
        .order("weekday")
        .order("start_time")
        .order("id"),
      departmentFilter(ws, supabase, d.locationId),
    ]);
    if (tpl.error || rows.error) throw new ActionError(t("build.loadFailed"));
    if (!tpl.data) return invalidInput();
    const busy = [...d.busy];
    const adds: BoardShift[] = [];
    let clashes = 0;
    for (const r of rows.data ?? []) {
      const times = shiftTimes(
        addDays(d.week, r.weekday - 1),
        r.start_time.slice(0, 5),
        r.end_time.slice(0, 5),
      );
      if (!times) continue;
      const s = draftShift({
        membershipId: r.membership_id,
        departmentId: r.department_id,
        ...times,
        breakMinutes: r.break_minutes,
        breakStart: r.break_start,
        roleLabel: r.role_label,
        notes: r.notes,
        isTraining: r.is_training,
      });
      if (!inScope([s]).kept.length) {
        adds.push(s); // counted by scoped() below
        continue;
      }
      if (overlaps(busy, s)) {
        clashes++;
        continue;
      }
      adds.push(s);
      if (s.membershipId)
        busy.push({ membershipId: s.membershipId, startsAt: s.startsAt, endsAt: s.endsAt });
    }
    if (!(rows.data ?? []).length) throw new ActionError(t("build.emptyTemplate"));
    const proposal = scoped(
      inScope,
      adds,
      clashes ? [t("build.clashes", { count: clashes })] : [],
      t,
    );
    return { message: "", data: proposal };
  });
}

/**
 * Suggests a person for each open shift on the board: free, not on leave or
 * unavailable, with 11 hours' rest and within 48 hours, preferring people
 * below their contracted hours. Uses the board's shifts, including unsaved ones.
 */
export async function proposeFill(
  input: z.input<typeof weekInput> & {
    open: { id: string; startsAt: string; endsAt: string; breakMinutes: number }[];
    busy: (Busy & { breakMinutes: number })[];
  },
): Promise<ActionResult> {
  const parsed = weekInput
    .extend({
      open: z
        .array(
          z.object({
            id: z.string().min(1).max(80),
            startsAt: z.iso.datetime({ offset: true }),
            endsAt: z.iso.datetime({ offset: true }),
            breakMinutes: z.number().int().min(0).max(600),
          }),
        )
        .max(500),
      busy: z
        .array(
          z.object({
            membershipId: z.uuid(),
            startsAt: z.iso.datetime({ offset: true }),
            endsAt: z.iso.datetime({ offset: true }),
            breakMinutes: z.number().int().min(0).max(600),
          }),
        )
        .max(2000),
    })
    .safeParse(input);
  if (!parsed.success) return invalidInput();
  const d = parsed.data;
  return runAction({ orgSlug: d.orgSlug }, MANAGE, async ({ ws, t }) => {
    if (!d.open.length) throw new ActionError(t("nothingToFill"));
    const ctx = await candidateContext(ws, d.locationId, d.week);
    const start = Date.parse(ctx.weekStartIso);
    const end = Date.parse(ctx.weekEndIso);
    // Saved shifts outside this week (rest and averages), the board's shifts inside it.
    const shifts = [
      ...ctx.shifts.filter((s) => Date.parse(s.startsAt) < start || Date.parse(s.startsAt) >= end),
      ...d.busy.map((b, i) => ({ id: `busy-${i}`, ...b })),
    ];
    const assigns: BuildProposal["assigns"] = [];
    for (const s of d.open) {
      const best = rankCandidates({
        ...ctx,
        shifts,
        shift: s,
        people: ctx.people.map((p) => p.membershipId),
      }).find((c) => c.blockers.length === 0);
      if (!best) continue;
      assigns.push({ id: s.id, membershipId: best.membershipId });
      shifts.push({ ...s, membershipId: best.membershipId });
    }
    const left = d.open.length - assigns.length;
    const proposal: BuildProposal = {
      adds: [],
      assigns,
      skipped: left ? [t("build.noOneFree", { count: left })] : [],
    };
    return { message: "", data: proposal };
  });
}

/** Text of a spreadsheet cell: dates as DD/MM/YYYY, times as HH:MM. */
function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) {
    // Round to the nearest minute: Excel's floating-point times can come back as 09:29:59.999.
    const iso = new Date(Math.round(v.getTime() / 60_000) * 60_000).toISOString();
    // Excel keeps times of day as dates on 30/12/1899.
    if (v.getUTCFullYear() < 1901) return iso.slice(11, 16);
    if (iso.slice(11, 16) !== "00:00")
      return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} ${iso.slice(11, 16)}`;
    return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
  }
  if (typeof v === "number") {
    if (v > 0 && v < 1) {
      const mins = Math.round(v * 24 * 60);
      return `${String(Math.floor(mins / 60) % 24).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
    }
    return String(v);
  }
  if (typeof v === "object") {
    if ("result" in v) return cellText(v.result as ExcelJS.CellValue);
    if ("text" in v) return String(v.text);
    if ("richText" in v) return v.richText.map((r) => r.text).join("");
  }
  return String(v);
}

const MAX_BYTES = 1024 * 1024;

/**
 * Reads shifts from a CSV or .xlsx file and returns them for preview. Nothing
 * is saved: the manager adds them to the board as unsaved changes and then
 * reviews and saves as usual.
 */
export async function previewImport(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = weekInput.safeParse({
      orgSlug: fd.get("orgSlug"),
      locationId: fd.get("locationId"),
      week: fd.get("week"),
    });
    const file = fd.get("file");
    if (!parsed.success || !(file instanceof File)) return invalidInput();
    if (file.size === 0 || file.size > MAX_BYTES) throw new ActionError(t("import.tooBig"));
    const name = file.name.toLowerCase();
    let rows: string[][];
    try {
      if (name.endsWith(".xlsx")) {
        const book = new ExcelJS.Workbook();
        await book.xlsx.load(await file.arrayBuffer());
        const sheet = book.worksheets[0];
        rows = [];
        sheet?.eachRow({ includeEmpty: false }, (row) => {
          if (rows.length > IMPORT_MAX_ROWS + 1) return;
          const cells: string[] = [];
          row.eachCell({ includeEmpty: true }, (cell, col) => {
            cells[col - 1] = cellText(cell.value);
          });
          rows.push(Array.from(cells, (c) => c ?? ""));
        });
      } else if (name.endsWith(".csv")) {
        rows = parseCsv(await file.text());
      } else throw new ActionError(t("import.type"));
    } catch (e) {
      if (e instanceof ActionError) throw e;
      throw new ActionError(t("import.unreadable"));
    }
    const { locationId, week } = parsed.data;
    const [team, { data: departments }, inScope] = await Promise.all([
      listTeam(ws),
      supabase
        .from("departments")
        .select("id, name")
        .eq("organisation_id", ws.organisation.id)
        .eq("location_id", locationId),
      departmentFilter(ws, supabase, locationId),
    ]);
    const result = parseShiftRows(rows, {
      people: team
        .filter((m) => m.locationIds.includes(locationId))
        .map((m) => ({ membershipId: m.membershipId, name: m.name, email: m.email })),
      departments: departments ?? [],
      days: weekDays(week),
    });
    const adds: BoardShift[] = [];
    for (const r of result.rows) {
      const times = shiftTimes(r.date, r.start, r.end);
      if (!times) {
        result.problems.push({ line: r.line, problem: "time", value: `${r.start}–${r.end}` });
        continue;
      }
      adds.push(
        draftShift({
          membershipId: r.membershipId,
          departmentId: r.departmentId,
          ...times,
          breakMinutes: r.breakMinutes,
          roleLabel: r.roleLabel,
          notes: r.notes,
        }),
      );
    }
    const label = (p: ImportProblem, value?: string) =>
      t(`import.problems.${p}`, { value: value ?? "" });
    const proposal = scoped(
      inScope,
      adds,
      result.problems
        .sort((a, b) => a.line - b.line)
        .map((p) => t("import.line", { line: p.line, problem: label(p.problem, p.value) })),
      t,
    );
    return { message: "", data: proposal };
  });
}
