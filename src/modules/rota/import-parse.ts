/**
 * Reading shifts from a spreadsheet (CSV or the first sheet of an .xlsx).
 * Pure functions: the server turns cells into text, this matches the columns,
 * people and departments and explains every row it cannot use. Nothing is
 * saved from here; the rows become unsaved changes on the rota board.
 */

export type ImportPerson = { membershipId: string; name: string; email: string | null };
export type ImportDepartment = { id: string; name: string };

export type ImportRow = {
  line: number;
  date: string;
  start: string;
  end: string;
  breakMinutes: number;
  membershipId: string | null;
  departmentId: string | null;
  roleLabel: string | null;
  notes: string | null;
};

export type ImportProblem =
  | "noHeader"
  | "date"
  | "outsideWeek"
  | "time"
  | "person"
  | "personAmbiguous"
  | "department"
  | "break"
  | "tooMany";

export type ImportResult = {
  rows: ImportRow[];
  problems: { line: number; problem: ImportProblem; value?: string }[];
};

export const IMPORT_MAX_ROWS = 500;

type Col = "date" | "person" | "start" | "end" | "break" | "department" | "role" | "notes";

const HEADERS: Record<string, Col> = {
  date: "date",
  day: "date",
  person: "person",
  name: "person",
  employee: "person",
  staff: "person",
  email: "person",
  start: "start",
  "start time": "start",
  from: "start",
  end: "end",
  "end time": "end",
  finish: "end",
  to: "end",
  break: "break",
  "break (minutes)": "break",
  "break minutes": "break",
  department: "department",
  dept: "department",
  role: "role",
  "job title": "role",
  position: "role",
  notes: "notes",
  note: "notes",
};

const norm = (v: string) => v.trim().toLowerCase().replace(/\s+/g, " ");

/** Splits CSV text into rows (quoted fields, doubled quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ""));
}

/** DD/MM/YYYY, D/M/YY or YYYY-MM-DD → YYYY-MM-DD (UK order; never US). */
export function parseDate(v: string): string | null {
  const s = v.trim();
  let y: number, m: number, d: number;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (match) [y, m, d] = [+match[1], +match[2], +match[3]];
  else {
    match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(s);
    if (!match) return null;
    [d, m, y] = [+match[1], +match[2], +match[3]];
    if (y < 100) y += 2000;
  }
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d)
    return null;
  return date.toISOString().slice(0, 10);
}

/** 9, 9:30, 09:30, 0930 or 21.30 → HH:MM (24-hour). */
export function parseTime(v: string): string | null {
  const s = v.trim().replace(".", ":");
  const match = /^(\d{1,2})(?::?(\d{2}))?$/.exec(s);
  if (!match) return null;
  const h = +match[1];
  const min = match[2] ? +match[2] : 0;
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

const OPEN = new Set(["", "open", "open shift", "-", "unassigned"]);

export function parseShiftRows(
  rows: string[][],
  ctx: { people: ImportPerson[]; departments: ImportDepartment[]; days: string[] },
): ImportResult {
  const problems: ImportResult["problems"] = [];
  if (!rows.length) return { rows: [], problems: [{ line: 1, problem: "noHeader" }] };
  const col = new Map<Col, number>();
  rows[0].forEach((h, i) => {
    const key = HEADERS[norm(h)];
    if (key && !col.has(key)) col.set(key, i);
  });
  if (!col.has("date") || !col.has("start") || !col.has("end"))
    return { rows: [], problems: [{ line: 1, problem: "noHeader" }] };

  const byName = new Map<string, ImportPerson[]>();
  for (const p of ctx.people) {
    for (const k of [norm(p.name), p.email ? norm(p.email) : null]) {
      if (!k) continue;
      byName.set(k, [...(byName.get(k) ?? []), p]);
    }
  }
  const depts = new Map(ctx.departments.map((d) => [norm(d.name), d.id]));
  const week = new Set(ctx.days);
  const get = (r: string[], k: Col) => {
    const i = col.get(k);
    return i === undefined ? "" : (r[i] ?? "").trim();
  };

  const out: ImportRow[] = [];
  const body = rows.slice(1);
  if (body.length > IMPORT_MAX_ROWS) {
    problems.push({ line: IMPORT_MAX_ROWS + 2, problem: "tooMany" });
  }
  body.slice(0, IMPORT_MAX_ROWS).forEach((r, i) => {
    const line = i + 2;
    const date = parseDate(get(r, "date"));
    if (!date) return problems.push({ line, problem: "date", value: get(r, "date") });
    if (!week.has(date)) return problems.push({ line, problem: "outsideWeek", value: date });
    const start = parseTime(get(r, "start"));
    const end = parseTime(get(r, "end"));
    if (!start || !end || start === end)
      return problems.push({ line, problem: "time", value: `${get(r, "start")}–${get(r, "end")}` });
    const breakText = get(r, "break");
    const breakMinutes = breakText === "" ? 0 : Number(breakText);
    if (!Number.isInteger(breakMinutes) || breakMinutes < 0 || breakMinutes > 600)
      return problems.push({ line, problem: "break", value: breakText });
    const who = get(r, "person");
    let membershipId: string | null = null;
    if (!OPEN.has(norm(who))) {
      const found = byName.get(norm(who)) ?? [];
      if (found.length === 0) return problems.push({ line, problem: "person", value: who });
      if (found.length > 1) return problems.push({ line, problem: "personAmbiguous", value: who });
      membershipId = found[0].membershipId;
    }
    const deptText = get(r, "department");
    let departmentId: string | null = null;
    if (deptText) {
      departmentId = depts.get(norm(deptText)) ?? null;
      if (!departmentId) return problems.push({ line, problem: "department", value: deptText });
    }
    out.push({
      line,
      date,
      start,
      end,
      breakMinutes,
      membershipId,
      departmentId,
      roleLabel: get(r, "role").slice(0, 60) || null,
      notes: get(r, "notes").slice(0, 300) || null,
    });
  });
  return { rows: out, problems };
}
