"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { UserPlus } from "lucide-react";
import { Input } from "@/components/ui/form-controls";
import { Popover } from "./cell-menu";

/** Someone who could take a row's shifts, or be added to the board. */
export type Candidate = {
  membershipId: string;
  name: string;
  /** Job title, if known. */
  role: string | null;
  /** Their hours this week, leave and so on, already worded. */
  note: string;
};

function CandidateList({
  groups,
  onPick,
  empty,
}: {
  groups: { title: string; people: Candidate[] }[];
  onPick: (membershipId: string) => void;
  empty: string;
}) {
  const t = useTranslations("rota.board.person");
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = groups
    .map((g) => ({
      ...g,
      people: q
        ? g.people.filter((p) => `${p.name} ${p.role ?? ""}`.toLowerCase().includes(q))
        : g.people,
    }))
    .filter((g) => g.people.length);
  const total = groups.reduce((n, g) => n + g.people.length, 0);
  return (
    <div className="flex flex-col gap-2">
      {total > 8 ? (
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("search")}
          aria-label={t("search")}
          className="h-8 text-sm"
        />
      ) : null}
      {shown.length === 0 ? <p className="text-muted-foreground text-xs">{empty}</p> : null}
      {shown.map((g) => (
        <div key={g.title} className="flex flex-col">
          <p className="text-muted-foreground px-2 pb-1 text-[11px] font-semibold uppercase">
            {g.title}
          </p>
          <ul className="flex flex-col">
            {g.people.map((p) => (
              <li key={p.membershipId}>
                <button
                  type="button"
                  onClick={() => onPick(p.membershipId)}
                  className="hover:bg-surface-muted focus-visible:ring-ring flex w-full flex-col items-start rounded-md px-2 py-1.5 text-left focus-visible:ring-2 focus-visible:outline-none"
                >
                  <span className="text-sm font-medium">{p.name}</span>
                  <span className="text-muted-foreground text-[11px]">
                    {[p.role, p.note].filter(Boolean).join(" · ")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/**
 * The person's name on the rota board. Pressing it lists the other staff in
 * their department (then everyone else); choosing someone gives them this
 * person's shifts this week, as unsaved changes to review and save.
 */
export function PersonMenu({
  name,
  shiftCount,
  candidates,
  onPick,
}: {
  name: string;
  shiftCount: number;
  /** Called when the menu opens, so the list reflects the current draft. */
  candidates: () => { title: string; people: Candidate[] }[];
  onPick: (membershipId: string) => void;
}) {
  const t = useTranslations("rota.board.person");
  const [open, setOpen] = useState(false);
  return (
    <Popover
      label={t("changeLabel", { name })}
      open={open}
      setOpen={setOpen}
      trigger={<span className="block truncate text-sm font-semibold">{name}</span>}
      className="text-foreground hover:text-primary h-auto w-full max-w-full justify-start px-0 text-left underline-offset-2 hover:bg-transparent hover:underline"
    >
      <p className="text-xs font-semibold">{t("changeTitle", { name })}</p>
      <p className="text-muted-foreground text-xs">
        {shiftCount ? t("changeHelp", { n: shiftCount }) : t("changeNoShifts")}
      </p>
      {shiftCount && open ? (
        <CandidateList
          groups={candidates()}
          empty={t("nobody")}
          onPick={(id) => {
            onPick(id);
            setOpen(false);
          }}
        />
      ) : null}
    </Popover>
  );
}

/** "+ Add person" under the last row: puts someone not shown yet on the board. */
export function AddPersonMenu({
  candidates,
  onPick,
}: {
  candidates: () => { title: string; people: Candidate[] }[];
  onPick: (membershipId: string) => void;
}) {
  const t = useTranslations("rota.board.person");
  const [open, setOpen] = useState(false);
  return (
    <Popover
      label={t("addLabel")}
      open={open}
      setOpen={setOpen}
      trigger={
        <span className="flex items-center gap-1.5 text-sm font-semibold">
          <UserPlus className="size-4" aria-hidden />
          {t("add")}
        </span>
      }
      className="text-primary hover:text-primary h-8 w-full justify-start px-2"
    >
      <p className="text-xs font-semibold">{t("addTitle")}</p>
      <p className="text-muted-foreground text-xs">{t("addHelp")}</p>
      {open ? (
        <CandidateList
          groups={candidates()}
          empty={t("nobodyToAdd")}
          onPick={(id) => {
            onPick(id);
            setOpen(false);
          }}
        />
      ) : null}
    </Popover>
  );
}
