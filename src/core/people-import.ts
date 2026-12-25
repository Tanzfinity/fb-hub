/**
 * Reading new staff from a spreadsheet (CSV or the first sheet of an .xlsx).
 * Pure: the server turns cells into text, this matches the columns, roles,
 * properties, departments and job positions and explains every row it cannot
 * use. Nothing is saved from here; confirming sends invitations, and the
 * database checks every row again.
 */

import { parseDate } from "@/lib/spreadsheet-parse";

export const PEOPLE_IMPORT_MAX_ROWS = 500;

export type PeopleImportContext = {
  /** The person may invite only into their own properties, so every row needs one. */
  propertyRequired?: boolean;
  roles: { id: string; key: string; name: string; assignable: boolean }[];
  locations: { id: string; name: string }[];
  /** Live departments only. */
  departments: { id: string; name: string; locationId: string }[];
  /** Live job positions only. */
  positions: { id: string; name: string }[];
  /** Lower-case emails of people already in the team. */
  memberEmails: Set<string>;
  /** Lower-case emails with an open invitation. */
  invitedEmails: Set<string>;
  /** Lower-case emails with an open invitation at a place the person does not manage. */
  elsewhereEmails?: Set<string>;
};

export type PeopleImportIssue =
  | "email"
  | "duplicate"
  | "openElsewhere"
  | "name"
  | "role"
  | "roleNotAllowed"
  | "property"
  | "propertyNeeded"
  | "propertyMissing"
  | "department"
  | "position"
  | "date";

export type PeopleImportStatus = "ready" | "invited" | "existing" | "problem";

export type PeopleImportRow = {
  line: number;
  email: string;
  fullName: string | null;
  roleId: string | null;
  roleName: string | null;
  locationId: string | null;
  locationName: string | null;
  departmentId: string | null;
  departmentName: string | null;
  positionId: string | null;
  positionName: string | null;
  startsOn: string | null;
  status: PeopleImportStatus;
  issues: PeopleImportIssue[];
};

export type PeopleImportFileProblem = "noHeader" | "empty" | "tooMany";

type Col =
  "first" | "last" | "name" | "email" | "role" | "property" | "department" | "position" | "start";

const HEADERS: Record<string, Col> = {
  "first name": "first",
  forename: "first",
  "given name": "first",
  "last name": "last",
  surname: "last",
  "family name": "last",
  name: "name",
  "full name": "name",
  email: "email",
  "e-mail": "email",
  "email address": "email",
  "e-mail address": "email",
  role: "role",
  property: "property",
  site: "property",
  location: "property",
  venue: "property",
  department: "department",
  dept: "department",
  "job position": "position",
  position: "position",
  "job title": "position",
  "start date": "start",
  starts: "start",
  "starts on": "start",
  start: "start",
};

const norm = (v: string) => v.trim().toLowerCase().replace(/\s+/g, " ");
const tidy = (v: string | undefined) => (v ?? "").trim().replace(/\s+/g, " ");
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Turns spreadsheet rows (header first) into invitation rows with their problems. */
export function parsePeopleRows(
  rows: string[][],
  ctx: PeopleImportContext,
): { rows: PeopleImportRow[]; problems: PeopleImportFileProblem[] } {
  const header = rows[0] ?? [];
  const cols = new Map<Col, number>();
  header.forEach((h, i) => {
    const col = HEADERS[norm(h)];
    if (col && !cols.has(col)) cols.set(col, i);
  });
  if (!cols.has("email") || !cols.has("role")) return { rows: [], problems: ["noHeader"] };

  const body = rows
    .slice(1)
    .map((cells, i) => ({ cells, line: i + 2 }))
    .filter(({ cells }) => cells.some((c) => c.trim() !== ""));
  if (body.length === 0) return { rows: [], problems: ["empty"] };
  if (body.length > PEOPLE_IMPORT_MAX_ROWS) return { rows: [], problems: ["tooMany"] };

  const get = (cells: string[], col: Col) => {
    const i = cols.get(col);
    return i === undefined ? "" : tidy(cells[i]);
  };

  const roleBy = new Map<string, PeopleImportContext["roles"][number]>();
  for (const r of ctx.roles) {
    roleBy.set(norm(r.key), r);
    roleBy.set(norm(r.key.replace(/_/g, " ")), r);
  }
  for (const r of ctx.roles) roleBy.set(norm(r.name), r);
  const locationBy = new Map(ctx.locations.map((l) => [norm(l.name), l]));
  const positionBy = new Map(ctx.positions.map((p) => [norm(p.name), p]));

  const emailCount = new Map<string, number>();
  for (const { cells } of body) {
    const e = get(cells, "email").toLowerCase();
    if (e) emailCount.set(e, (emailCount.get(e) ?? 0) + 1);
  }

  const out = body.map(({ cells, line }): PeopleImportRow => {
    const issues: PeopleImportIssue[] = [];
    const email = get(cells, "email").toLowerCase();
    if (!EMAIL.test(email) || email.length > 254) issues.push("email");
    else if ((emailCount.get(email) ?? 0) > 1) issues.push("duplicate");
    else if (ctx.elsewhereEmails?.has(email) && !ctx.memberEmails.has(email))
      issues.push("openElsewhere");

    const fullName =
      get(cells, "name") || tidy(`${get(cells, "first")} ${get(cells, "last")}`) || null;
    if (fullName && fullName.length > 120) issues.push("name");

    const roleText = get(cells, "role");
    const role = roleText ? roleBy.get(norm(roleText)) : undefined;
    if (!role) issues.push("role");
    else if (!role.assignable) issues.push("roleNotAllowed");

    const propertyText = get(cells, "property");
    const location = propertyText ? locationBy.get(norm(propertyText)) : undefined;
    if (propertyText && !location) issues.push("property");

    const departmentText = get(cells, "department");
    const positionText = get(cells, "position");
    if (!propertyText && (departmentText || positionText)) issues.push("propertyNeeded");
    else if (!propertyText && ctx.propertyRequired) issues.push("propertyMissing");

    const department =
      departmentText && location
        ? ctx.departments.find(
            (d) => d.locationId === location.id && norm(d.name) === norm(departmentText),
          )
        : undefined;
    if (departmentText && location && !department) issues.push("department");

    const position = positionText ? positionBy.get(norm(positionText)) : undefined;
    if (positionText && !position) issues.push("position");

    const startText = get(cells, "start");
    const startsOn = startText ? parseDate(startText) : null;
    if (startText && (!startsOn || startsOn < "2000-01-01" || startsOn > "2100-12-31"))
      issues.push("date");

    const status: PeopleImportStatus =
      issues.length > 0
        ? "problem"
        : ctx.memberEmails.has(email)
          ? "existing"
          : ctx.invitedEmails.has(email)
            ? "invited"
            : "ready";

    return {
      line,
      email,
      fullName,
      roleId: role?.id ?? null,
      roleName: role?.name ?? null,
      locationId: location?.id ?? null,
      locationName: location?.name ?? null,
      departmentId: department?.id ?? null,
      departmentName: department?.name ?? null,
      positionId: position?.id ?? null,
      positionName: position?.name ?? null,
      startsOn: issues.includes("date") ? null : startsOn,
      status,
      issues,
    };
  });
  return { rows: out, problems: [] };
}
