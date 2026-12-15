// Spa & Wellness: turns a booking system's records into the rows spa_import accepts.
// Allow-list only: external id, date, start, minutes, treatment code, status and optional
// therapist and room references. Every other field a provider sends (notes, health or
// contact details) is dropped here, and again in SQL (public.spa_import).
import type { ExternalRecord } from "@/core/integrations/types";

export type SpaImportStatus = "booked" | "checked_in" | "completed" | "cancelled" | "no_show";

export type SpaImportRow = {
  externalId: string;
  date: string;
  start: string;
  minutes: number;
  treatmentCode: string;
  status: SpaImportStatus;
  therapistRef?: string;
  roomRef?: string;
};

const STATUS: Record<string, SpaImportStatus> = {
  booked: "booked",
  confirmed: "booked",
  checked_in: "checked_in",
  arrived: "checked_in",
  completed: "completed",
  cancelled: "cancelled",
  canceled: "cancelled",
  no_show: "no_show",
};

function text(v: unknown, max: number): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t.length > 0 && t.length <= max ? t : undefined;
}

function validDate(v: unknown): string | undefined {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : undefined;
}

export function toImportRows(records: ExternalRecord[]): SpaImportRow[] {
  const rows: SpaImportRow[] = [];
  for (const r of records) {
    if (r.externalType !== "spa_booking") continue;
    const d = r.data;
    const externalId = text(r.externalId, 200);
    const date = validDate(d.date);
    const start =
      typeof d.start === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(d.start)
        ? d.start
        : undefined;
    const minutes = Number(d.duration_minutes);
    const status =
      STATUS[
        String(d.status ?? "")
          .trim()
          .toLowerCase()
          .replace(/[\s-]+/g, "_")
      ];
    if (
      !externalId ||
      !date ||
      !start ||
      !Number.isInteger(minutes) ||
      minutes < 5 ||
      minutes > 480 ||
      !status
    ) {
      continue;
    }
    const row: SpaImportRow = {
      externalId,
      date,
      start,
      minutes,
      treatmentCode: text(d.treatment_code, 40) ?? "",
      status,
    };
    const therapistRef = text(d.therapist_ref, 80);
    const roomRef = text(d.room_ref, 80);
    if (therapistRef) row.therapistRef = therapistRef;
    if (roomRef) row.roomRef = roomRef;
    rows.push(row);
  }
  return rows;
}
