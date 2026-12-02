"use client";

import { useState } from "react";
import { Label, Select } from "@/components/ui/form-controls";

/**
 * The "Who" and "Day" fields of the shift form. Each person's option says if
 * they are already working, on leave or unavailable on the chosen day.
 */
export function PersonDayPicker({
  people,
  days,
  defaultPerson,
  defaultDate,
  status,
  labels,
}: {
  people: { membershipId: string; name: string }[];
  days: { value: string; label: string }[];
  defaultPerson: string;
  defaultDate: string;
  /** date → membershipId → short note (e.g. "On leave", "Working 09:00–17:00"). */
  status: Record<string, Record<string, string>>;
  labels: { person: string; day: string; openShift: string };
}) {
  const [date, setDate] = useState(defaultDate);
  const notes = status[date] ?? {};
  return (
    <>
      <div className="flex flex-col gap-2 sm:col-span-2">
        <Label htmlFor="shift-person">{labels.person}</Label>
        <Select id="shift-person" name="membershipId" defaultValue={defaultPerson}>
          <option value="">{labels.openShift}</option>
          {people.map((p) => (
            <option key={p.membershipId} value={p.membershipId}>
              {notes[p.membershipId] ? `${p.name} — ${notes[p.membershipId]}` : p.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex flex-col gap-2 sm:col-span-2">
        <Label htmlFor="shift-date">{labels.day}</Label>
        <Select id="shift-date" name="date" value={date} onChange={(e) => setDate(e.target.value)}>
          {days.map((d) => (
            <option key={d.value} value={d.value}>
              {d.label}
            </option>
          ))}
        </Select>
      </div>
    </>
  );
}
