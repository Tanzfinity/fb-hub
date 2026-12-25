"use client";

import { useState } from "react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { setSheetReaders } from "../actions";
import { MAX_READER_DEPARTMENTS, MAX_READER_PEOPLE } from "../constants";
import type { ReaderOptions } from "../data";

type Labels = {
  departments: string;
  people: string;
  departmentUnavailable: string;
  personUnavailable: string;
  searchLabel: string;
  searchPlaceholder: string;
  departmentFilter: string;
  allDepartments: string;
  noPeople: string;
  noDepartments: string;
  limits: string;
  save: string;
  /** Pre-rendered for the current counts is not possible on the server, so the page passes a template. */
  selectedTemplate: string;
};

function toggle(set: Set<string>, id: string, on: boolean): Set<string> {
  const next = new Set(set);
  if (on) next.add(id);
  else next.delete(id);
  return next;
}

/** People matching the search text and, when chosen, a department (by id, never by name). */
export function filterPeople<P extends { name: string; department_ids?: string[] }>(
  people: P[],
  query: string,
  departmentId: string,
): P[] {
  const q = query.trim().toLowerCase();
  return people.filter(
    (p) =>
      (!q || p.name.toLowerCase().includes(q)) &&
      (!departmentId || (p.department_ids ?? []).includes(departmentId)),
  );
}

/** Department tick list and a searchable people list; saved together with Save readers. */
export function ReadersPicker({
  orgSlug,
  eventId,
  options,
  initialDepartments,
  initialPeople,
  labels,
}: {
  orgSlug: string;
  eventId: string;
  options: ReaderOptions;
  initialDepartments: string[];
  initialPeople: string[];
  labels: Labels;
}) {
  const [departments, setDepartments] = useState(() => new Set(initialDepartments));
  const [people, setPeople] = useState(() => new Set(initialPeople));
  const [query, setQuery] = useState("");
  const [deptFilter, setDeptFilter] = useState("");
  const shown = filterPeople(options.people, query, deptFilter);
  const summary = labels.selectedTemplate
    .replace("{departments}", String(departments.size))
    .replace("{people}", String(people.size));
  const tooMany = departments.size > MAX_READER_DEPARTMENTS || people.size > MAX_READER_PEOPLE;

  return (
    <ActionForm action={setSheetReaders}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="eventId" value={eventId} />
      {[...departments].map((id) => (
        <input key={`d-${id}`} type="hidden" name="departmentIds" value={id} />
      ))}
      {[...people].map((id) => (
        <input key={`p-${id}`} type="hidden" name="userIds" value={id} />
      ))}

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-bold">{labels.departments}</legend>
        {options.departments.length === 0 ? (
          <p className="text-muted-foreground text-sm">{labels.noDepartments}</p>
        ) : (
          <ul className="grid gap-x-6 sm:grid-cols-2">
            {options.departments.map((d) => {
              const checked = departments.has(d.id);
              const blocked = !d.events_open && !checked;
              const hintId = `dept-hint-${d.id}`;
              return (
                <li key={d.id}>
                  <label className="has-focus-visible:outline-ring flex min-h-11 items-start gap-3 py-2 has-focus-visible:outline-2 has-disabled:opacity-60">
                    <input
                      data-controlled={checked}
                      type="checkbox"
                      className="accent-primary mt-0.5 size-5 shrink-0"
                      checked={checked}
                      disabled={blocked}
                      aria-describedby={!d.events_open ? hintId : undefined}
                      onChange={(e) => setDepartments((s) => toggle(s, d.id, e.target.checked))}
                    />
                    <span className="flex min-w-0 flex-col">
                      <span className="font-semibold">{d.name}</span>
                      {!d.events_open ? (
                        <span id={hintId} className="text-muted-foreground text-sm">
                          {labels.departmentUnavailable}
                        </span>
                      ) : null}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 font-bold">{labels.people}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="reader-search">{labels.searchLabel}</Label>
            <Input
              id="reader-search"
              type="search"
              value={query}
              placeholder={labels.searchPlaceholder}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="reader-dept">{labels.departmentFilter}</Label>
            <Select
              id="reader-dept"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
            >
              <option value="">{labels.allDepartments}</option>
              {options.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </div>
        </div>
        {shown.length === 0 ? (
          <p className="text-muted-foreground text-sm">{labels.noPeople}</p>
        ) : (
          <ul className="border-border divide-border max-h-72 divide-y overflow-y-auto border-y">
            {shown.map((p) => {
              const checked = people.has(p.id);
              // Like departments: someone Events is closed to cannot be newly chosen, but an
              // existing choice can still be removed.
              const closed = p.events_open === false;
              const hintId = `person-hint-${p.id}`;
              return (
                <li key={p.id}>
                  <label className="has-focus-visible:outline-ring flex min-h-11 items-start gap-3 py-2 has-focus-visible:outline-2 has-disabled:opacity-60">
                    <input
                      data-controlled={checked}
                      type="checkbox"
                      className="accent-primary mt-0.5 size-5 shrink-0"
                      checked={checked}
                      disabled={closed && !checked}
                      aria-describedby={closed ? hintId : undefined}
                      onChange={(e) => setPeople((s) => toggle(s, p.id, e.target.checked))}
                    />
                    <span className="flex min-w-0 flex-col">
                      <span className="font-semibold">{p.name}</span>
                      {p.departments.length ? (
                        <span className="text-muted-foreground text-sm">
                          {p.departments.join(", ")}
                        </span>
                      ) : null}
                      {closed ? (
                        <span id={hintId} className="text-muted-foreground text-sm">
                          {labels.personUnavailable}
                        </span>
                      ) : null}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </fieldset>

      <p className="text-sm" aria-live="polite">
        {summary}{" "}
        <span
          id={`reader-limits-${eventId}`}
          className={tooMany ? "font-bold text-(--danger-text)" : "text-muted-foreground"}
        >
          {labels.limits}
        </span>
      </p>
      <SubmitButton
        className="self-start"
        disabled={tooMany}
        aria-describedby={tooMany ? `reader-limits-${eventId}` : undefined}
      >
        {labels.save}
      </SubmitButton>
    </ActionForm>
  );
}
