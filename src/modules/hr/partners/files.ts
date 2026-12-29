// The files that go to and come from a company that HR works with: one layout for every company of
// a kind (docs/integrations/HR_PARTNER_FORMAT.md). Pure, and used in the browser too: a file that
// comes in is read there and only its rows are sent. The database checks every row again.
import {
  HR_SHAPE,
  isHrKind,
  pickAllowed,
  SHAPE_VERSION,
  type Direction,
  type HrKind,
  type Scalar,
} from "@/core/integrations/hr/shape";
import { csvCell } from "@/lib/csv-cell";
import { parseCsv, parseDate } from "@/lib/spreadsheet-parse";

export const LAYOUT = "taventra-hr";
export const MAX_FILE_BYTES = 5_000_000;
export const MAX_FILE_ROWS = 5_000;
const MAX_CELL = 300;
const META = ["layout", "version", "kind", "direction", "business", "batch", "from", "to"] as const;

export type PartnerFile = {
  kind: HrKind;
  business: string;
  batch: string;
  from: string | null;
  to: string | null;
  fields: string[];
  rows: Record<string, unknown>[];
};
export type FileFormat = "csv" | "json";

export function writePartnerFile(
  file: PartnerFile,
  format: FileFormat,
  direction: Direction = "out",
): string {
  const fields = HR_SHAPE[file.kind][direction]
    .map((f) => f.key)
    .filter((k) => file.fields.includes(k));
  const rows = file.rows.map((r) => pickAllowed(file.kind, direction, r, fields));
  const meta: Record<(typeof META)[number], Scalar> = {
    layout: LAYOUT,
    version: SHAPE_VERSION,
    kind: file.kind,
    direction,
    business: file.business,
    batch: file.batch,
    from: file.from,
    to: file.to,
  };
  if (format === "json") return `${JSON.stringify({ ...meta, fields, rows }, null, 2)}\n`;
  const line = (cells: Scalar[]) => cells.map(csvCell).join(",");
  return `\uFEFF${[
    line([...META]),
    line(META.map((k) => meta[k])),
    line(fields),
    ...rows.map((r) => line(fields.map((k) => r[k] ?? null))),
  ].join("\r\n")}\r\n`;
}

export type FileProblem =
  | "tooBig"
  | "notText"
  | "broken"
  | "notOurs"
  | "wrongVersion"
  | "wrongWay"
  | "wrongKind"
  | "missingColumn"
  | "empty"
  | "tooMany";
export type ReadFile =
  | {
      ok: true;
      kind: HrKind;
      business: string;
      batch: string;
      rows: Record<string, string>[];
      /** Columns that aren't in the layout: not read. */
      ignored: number;
    }
  | { ok: false; problem: FileProblem };

const no = (problem: FileProblem): ReadFile => ({ ok: false, problem });

/** Bytes to words: UTF-8, or what Excel on Windows saves. Null when it isn't a text file. */
export function decodeFile(bytes: Uint8Array): string | null {
  if (bytes.includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Takes off the apostrophe that csvCell() puts in front of what a spreadsheet would run. */
const plain = (s: string) => (/^'[=+\-@\t\r]/.test(s) ? s.slice(1) : s).trim();

function cell(v: unknown): string | null {
  if (v === null || v === undefined) return "";
  return typeof v === "string" || typeof v === "number" ? String(v) : null;
}

type Raw = { meta: Record<string, string>; columns: string[]; rows: (string | null)[][] };

function readJson(text: string): Raw | null {
  let v: unknown;
  try {
    v = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
  if (!v || typeof v !== "object" || !Array.isArray((v as { rows?: unknown }).rows)) return null;
  const file = v as Record<string, unknown> & { rows: unknown[] };
  if (file.rows.length > MAX_FILE_ROWS)
    return { meta: {}, columns: [], rows: file.rows.map(() => []) };
  if (file.rows.some((r) => !r || typeof r !== "object" || Array.isArray(r))) return null;
  const rows = file.rows as Record<string, unknown>[];
  const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return {
    meta: Object.fromEntries(META.map((k) => [k, cell(file[k]) ?? ""])),
    columns,
    rows: rows.map((r) => columns.map((c) => cell(Object.hasOwn(r, c) ? r[c] : null))),
  };
}

function readCsv(text: string): Raw | null {
  // An odd number of quotes: a field that never ends would swallow the rest without a word.
  if ((text.match(/"/g)?.length ?? 0) % 2 === 1) return null;
  const [names = [], values = [], columns = [], ...rows] = parseCsv(text);
  return {
    meta: Object.fromEntries(names.map((n, i) => [plain(n), plain(values[i] ?? "")])),
    columns: columns.map(plain).filter((c, i, all) => c !== "" || i < all.length - 1),
    rows,
  };
}

/** Reads a file that came back. What it doesn't understand it refuses whole; it never guesses. */
export function readPartnerFile(bytes: Uint8Array, wanted: HrKind): ReadFile {
  if (bytes.byteLength > MAX_FILE_BYTES) return no("tooBig");
  if (bytes.byteLength === 0) return no("empty");
  const text = decodeFile(bytes);
  if (text === null) return no("notText");
  const raw = /^\s*[{[]/.test(text.replace(/^\uFEFF/, "")) ? readJson(text) : readCsv(text);
  if (!raw) return no("broken");
  if (raw.rows.length > MAX_FILE_ROWS) return no("tooMany");
  const { meta, columns } = raw;
  if (meta.layout !== LAYOUT) return no("notOurs");
  if (meta.version !== String(SHAPE_VERSION)) return no("wrongVersion");
  if (!isHrKind(meta.kind) || meta.kind !== wanted) return no("wrongKind");
  if (meta.direction !== "in") return no("wrongWay");
  if (new Set(columns).size !== columns.length) return no("broken");
  if (raw.rows.length === 0) return no("empty");
  const shape = HR_SHAPE[wanted].in;
  const first = shape[0].key;
  if (!columns.includes(first)) return no("missingColumn");
  const rows: Record<string, string>[] = [];
  for (const cells of raw.rows) {
    const row: Record<string, string> = {};
    for (const f of shape) {
      const i = columns.indexOf(f.key);
      const v = i === -1 ? "" : cells[i];
      if (v === null) return no("broken");
      const words = plain(v ?? "");
      if (words.length > MAX_CELL) return no("broken");
      // Excel turns 2026-12-05 into 05/12/2026 when it saves.
      if (words) row[f.key] = f.type === "date" ? (parseDate(words) ?? words) : words;
    }
    rows.push(row);
  }
  return {
    ok: true,
    kind: wanted,
    business: meta.business ?? "",
    batch: meta.batch ?? "",
    rows,
    ignored: columns.filter((c) => !shape.some((f) => f.key === c)).length,
  };
}

/** Made-up examples for the layout page: what goes out and what may come back. */
export function exampleFile(kind: HrKind, direction: Direction, format: FileFormat): string {
  const job = kind === "job_board" || kind === "applicant_system";
  const example: Record<string, Scalar> = {
    person_ref: "practice-01",
    name: job && direction === "in" ? "Dana Practice" : "Pat Practice",
    payroll_number: "P1001",
    start_on: "2024-04-04",
    end_on: null,
    worked_minutes: 9000,
    holiday_minutes: 480,
    bonus_pence: 15000,
    tips_pence: 4250,
    sick_days: 0,
    ni_number: "QQ123456C",
    home_address: "1 Example Street, Exampletown, EX1 1AA",
    birth_on: "1990-07-20",
    pay_pence: 195000,
    holiday_pay_pence: 10400,
    joined_on: "2026-04-01",
    left_on: null,
    vacancy_ref: "practice-job",
    title: "Practice waiter",
    about: "A made-up job. Nobody is wanted.",
    place: "Practice Hotel, Exampletown",
    hours: "30 hours a week",
    pay: "£13.00 to £14.00 an hour",
    link: "https://example.test/jobs/practice",
    applicant_ref: "practice-a1",
    email: "dana.practice@example.test",
    phone: "01632 960001",
    stage: "new",
    result: "received",
    reason: null,
    pay_slip_on: "2026-12-05",
    state: kind === "health_scheme" ? "accepted" : "joined",
    state_on: "2026-12-05",
  };
  return writePartnerFile(
    {
      kind,
      business: "00000000-0000-4000-8000-000000000000",
      batch: "00000000-0000-4000-8000-000000000001",
      from: job ? null : "2026-11-01",
      to: job ? null : "2026-11-30",
      fields: HR_SHAPE[kind][direction].map((f) => f.key),
      rows: [example],
    },
    format,
    direction,
  );
}
