"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { separatorOf } from "@/core/integrations/payroll/columns";
import { parseCsv } from "@/lib/spreadsheet-parse";
import { saveTips } from "../tip-actions";
import { penceOf, poundsText, readTroncList, shareTips, type TipPeriod } from "../tips";

type Row = {
  key: string;
  membershipId: string | null;
  person: string;
  agency: boolean;
  position: string | null;
  positionId?: string;
  minutes: number;
  points: number;
  waiting: number;
  /** Put on the list by hand: no time records behind it. */
  added: boolean;
  /** What was typed; null: the share that was worked out. */
  text: string | null;
};
type Position = { id: string; name: string; points: number };

const minutesOf = (text: string) => {
  const h = Number(text.replace(",", "."));
  return Number.isFinite(h) && h > 0 && h <= 1000 ? Math.round(h * 60) : 0;
};
const hoursText = (minutes: number) => String(Math.round((minutes / 60) * 100) / 100);
/** The order of the database: people of the business by number, then agency workers as they were typed. */
const inOrder = (rows: Row[]) => [
  ...rows
    .filter((r) => r.membershipId)
    .sort((a, b) => (a.membershipId! < b.membershipId! ? -1 : 1)),
  ...rows.filter((r) => !r.membershipId),
];

function firstRows(p: TipPeriod, positions: Position[]): Row[] {
  const saved = new Map(p.shares.map((s) => [s.membership_id, s]));
  const we = p.shared_by === "we";
  const typedText = (s: TipPeriod["shares"][number] | undefined) =>
    s && (!we || s.pence !== s.proposed_pence) ? poundsText(s.pence) : null;
  const worked = (p.worked ?? []).map((w) => ({
    key: w.membership_id,
    membershipId: w.membership_id,
    person: w.person,
    agency: w.agency,
    position: w.position,
    minutes: w.minutes,
    points: w.points,
    waiting: w.waiting,
    added: false,
    text: typedText(saved.get(w.membership_id)),
  }));
  const seen = new Set(worked.map((w) => w.membershipId));
  const rest = p.shares
    .filter((s) => !s.membership_id || (!seen.has(s.membership_id) && (!we || s.typed)))
    .map((s) => ({
      key: s.id,
      membershipId: s.membership_id,
      person: s.person,
      agency: s.agency,
      position: positions.find((x) => x.id === s.position_id)?.name ?? null,
      positionId: s.position_id ?? undefined,
      minutes: s.minutes ?? 0,
      points:
        (s.membership_id
          ? p.others?.find((o) => o.membership_id === s.membership_id)?.points
          : positions.find((x) => x.id === s.position_id)?.points) ?? 1,
      waiting: 0,
      added: true,
      text: typedText(s),
    }));
  return inOrder([...worked, ...rest]);
}

/**
 * One open month: everybody's share, worked out while somebody types. With an independent tronc nothing is worked out:
 * the operator's results are typed in or read from their file, here in the browser.
 */
export function TipsForm({
  period: p,
  positions,
  orgSlug,
  openFrom,
}: {
  period: TipPeriod;
  positions: Position[];
  orgSlug: string;
  /** The first day it can be confirmed, in words; null: now. */
  openFrom: string | null;
}) {
  const t = useTranslations("hr.tips");
  const tc = useTranslations("common");
  const we = p.shared_by === "we";
  const next = useRef(0);
  const [total, setTotal] = useState(poundsText(p.pence));
  const [rows, setRows] = useState<Row[]>(() => firstRows(p, positions));
  const [how, setHow] = useState(p.paid_how);
  const [operator, setOperator] = useState(p.operator ?? "");
  const [reason, setReason] = useState(p.reason ?? "");
  const [person, setPerson] = useState("");
  const [hours, setHours] = useState("");
  const [name, setName] = useState("");
  const [position, setPosition] = useState("");
  const [read, setRead] = useState<{ found: number; unknown: string[] } | null>(null);

  const pence = penceOf(total);
  const worked = we ? shareTips(BigInt(pence ?? 0), rows, p.way ?? "hours").shares : null;
  const shares = rows.map((r, i) => (r.text === null ? Number(worked?.[i] ?? 0) : penceOf(r.text)));
  const bad = pence === null || pence === 0 || shares.some((s) => s === null);
  const left = (pence ?? 0) - shares.reduce<number>((a, s) => a + (s ?? 0), 0);
  const needsReason =
    we &&
    rows.some(
      (r, i) =>
        shares[i] !== Number(worked?.[i] ?? 0) || r.waiting > 0 || (r.added && !!r.membershipId),
    );
  const set = (key: string, change: Partial<Row>) =>
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...change } : r)));
  // Read by name; worked out in the fixed order of `rows`.
  const byPerson = rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => a.r.person.localeCompare(b.r.person, "en-GB"));
  const others = (p.others ?? []).filter(
    (o) => !rows.some((r) => r.membershipId === o.membership_id),
  );

  function addPerson(id: string, text: string | null) {
    const o = p.others?.find((x) => x.membership_id === id);
    if (!o) return null;
    return {
      key: o.membership_id,
      membershipId: o.membership_id,
      person: o.person,
      agency: o.agency,
      position: null,
      minutes: we ? minutesOf(hours) : 0,
      points: o.points ?? 1,
      waiting: 0,
      added: true,
      text,
    } satisfies Row;
  }
  async function readFile(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    const { found, unknown } = readTroncList(
      parseCsv(text, separatorOf(text.split(/\r|\n/)[0] ?? "")),
      p.others ?? [],
    );
    setRead({ found: found.size, unknown });
    if (found.size)
      setRows((all) =>
        inOrder([
          ...all.filter((r) => !r.membershipId || !found.has(r.membershipId)),
          ...[...found].flatMap(([id, x]) => addPerson(id, poundsText(x)) ?? []),
        ]),
      );
  }
  const payload = JSON.stringify({
    pence: pence ?? 0,
    paid_how: how,
    operator: we ? "" : operator,
    reason,
    basis: p.basis ?? "",
    shares: rows.map((r, i) =>
      r.membershipId
        ? {
            membership_id: r.membershipId,
            pence: shares[i] ?? 0,
            ...(we && r.added ? { minutes: r.minutes } : {}),
          }
        : {
            person: r.person,
            agency: true,
            pence: shares[i] ?? 0,
            ...(we ? { minutes: r.minutes } : {}),
            ...(r.positionId ? { position_id: r.positionId } : {}),
          },
    ),
  });

  return (
    <ActionForm action={saveTips} className="gap-6">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="id" value={p.id} />
      <input type="hidden" name="version" value={p.version} />
      <input type="hidden" name="payload" value={payload} />
      <TintBox
        heading="h2"
        tone="peach"
        title={we ? t("sharesTitle") : t("tronc")}
        count={rows.length}
        description={we ? `${t("worked")}. ${t("sharesHint")} ${t("leaveOut")}` : t("troncHint")}
      >
        <BoxBody>
          <div className="grid gap-4 md:max-w-3xl md:grid-cols-2">
            <Field id="tips-total" label={t("total")} hint={t("totalHint")}>
              <Input
                inputMode="decimal"
                maxLength={15}
                value={total}
                onChange={(e) => setTotal(e.target.value)}
              />
            </Field>
            {we ? null : (
              <Field id="tips-operator" label={t("operator")} hint={t("operatorHint")}>
                <Input
                  maxLength={120}
                  value={operator}
                  onChange={(e) => setOperator(e.target.value)}
                />
              </Field>
            )}
          </div>
          {we ? null : (
            <>
              <Field id="tips-file" label={t("read")} hint={t("readHint")}>
                <Input
                  type="file"
                  accept=".csv,.txt,text/csv,text/plain"
                  className="py-2"
                  onChange={(e) => void readFile(e.target.files?.[0])}
                />
              </Field>
              {read ? (
                <Alert tone={read.unknown.length || !read.found ? "warning" : "success"}>
                  {t("readDone", { n: read.found })}{" "}
                  {read.unknown.length
                    ? t("readUnknown", { names: read.unknown.slice(0, 20).join("; ") })
                    : null}
                </Alert>
              ) : null}
            </>
          )}
        </BoxBody>
        <ul className="divide-border border-border divide-y border-t">
          {byPerson.map(({ r, i }) => (
            <li
              key={r.key}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 md:flex-nowrap"
            >
              <span className="flex min-w-0 flex-1 basis-40 flex-col">
                <span className="font-semibold break-words">{r.person}</span>
                <span className="text-muted-foreground text-sm">
                  {[
                    r.agency ? t("agency") : "",
                    r.position ?? "",
                    we ? t("my.hours", { n: hoursText(r.minutes) }) : "",
                    we && p.way === "points" ? `${t("points")} ${r.points}` : "",
                    r.added && we ? t("added") : "",
                    r.waiting ? t("waitingHours", { n: r.waiting }) : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                {we && r.text !== null ? (
                  <span className="text-sm">
                    {t("worksOut")} {formatPence(Number(worked?.[i] ?? 0))}{" "}
                    <button
                      type="button"
                      className="text-accent-text min-h-11 font-semibold underline underline-offset-4 md:min-h-0"
                      onClick={() => set(r.key, { text: null })}
                    >
                      {t("reset")}
                      <span className="sr-only">, {r.person}</span>
                    </button>
                  </span>
                ) : null}
              </span>
              <span className="flex items-center gap-2">
                <Input
                  aria-label={`${t("share")}, ${r.person}`}
                  aria-invalid={shares[i] === null || undefined}
                  inputMode="decimal"
                  maxLength={13}
                  className="w-32 text-right tabular-nums"
                  value={r.text ?? poundsText(shares[i] ?? 0)}
                  onChange={(e) => set(r.key, { text: e.target.value })}
                />
                {r.added ? (
                  <Button
                    type="button"
                    variant="secondary"
                    aria-label={t("remove", { name: r.person })}
                    onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}
                  >
                    {t("removeWord")}
                  </Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
        <OpenRows>
          <OpenRow title={t("add")} openLabel={t("addButton")} closeLabel={tc("closeRow")}>
            <div className="flex flex-col gap-5">
              {we ? (
                <Field id="add-hours" label={t("agencyHours")}>
                  <Input
                    inputMode="decimal"
                    maxLength={7}
                    className="max-w-40"
                    value={hours}
                    onChange={(e) => setHours(e.target.value)}
                  />
                </Field>
              ) : null}
              <div className="flex flex-col gap-3 md:flex-row md:items-end">
                <div className="min-w-0 flex-1 md:max-w-sm">
                  <Field id="add-person" label={t("addPerson")}>
                    <Select value={person} onChange={(e) => setPerson(e.target.value)}>
                      <option value="">{t("choose")}</option>
                      {others.map((o) => (
                        <option key={o.membership_id} value={o.membership_id}>
                          {o.person}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!person}
                  onClick={() => {
                    const row = addPerson(person, we ? null : "0.00");
                    if (row) setRows((all) => inOrder([...all, row]));
                    setPerson("");
                    setHours("");
                  }}
                >
                  <span>
                    {t("addButton")}
                    <span className="sr-only">, {t("addPerson")}</span>
                  </span>
                </Button>
              </div>
              <div className="flex flex-col gap-3 md:flex-row md:items-end">
                <div className="min-w-0 flex-1 md:max-w-sm">
                  <Field id="add-agency" label={t("addAgency")}>
                    <Input
                      maxLength={120}
                      autoComplete="off"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </Field>
                </div>
                {we ? (
                  <div className="min-w-0 flex-1 md:max-w-xs">
                    <Field id="add-position" label={t("position")}>
                      <Select value={position} onChange={(e) => setPosition(e.target.value)}>
                        <option value="">{t("noPosition")}</option>
                        {positions.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                ) : null}
                <Button
                  type="button"
                  variant="secondary"
                  disabled={name.trim().length < 2}
                  onClick={() => {
                    const at = positions.find((x) => x.id === position);
                    setRows((all) => [
                      ...all,
                      {
                        key: `new-${next.current++}`,
                        membershipId: null,
                        person: name.trim(),
                        agency: true,
                        position: at?.name ?? null,
                        positionId: at?.id,
                        minutes: we ? minutesOf(hours) : 0,
                        points: at?.points ?? 1,
                        waiting: 0,
                        added: true,
                        text: we ? null : "0.00",
                      },
                    ]);
                    setName("");
                    setHours("");
                    setPosition("");
                  }}
                >
                  <span>
                    {t("addButton")}
                    <span className="sr-only">, {t("addAgency")}</span>
                  </span>
                </Button>
              </div>
            </div>
          </OpenRow>
        </OpenRows>
      </TintBox>
      <TintBox heading="h2" tone="mauve" title={t("confirm")} description={t("confirmHint")}>
        <BoxBody>
          <p
            role="status"
            className={left === 0 && !bad ? "font-bold" : "font-bold text-(--danger-text)"}
          >
            {bad
              ? t("badAmount")
              : left > 0
                ? t("left", { amount: formatPence(left) })
                : left < 0
                  ? t("over", { amount: formatPence(-left) })
                  : t("leftNone")}
          </p>
          <div className="grid gap-4 md:max-w-3xl md:grid-cols-2">
            <Field
              id="tips-how"
              label={t("how")}
              hint={rows.some((r) => r.agency) ? t("agencyNote") : undefined}
            >
              <Select value={how} onChange={(e) => setHow(e.target.value as "payroll" | "other")}>
                <option value="payroll">{t("payroll")}</option>
                <option value="other">{we ? t("other") : t("otherTronc")}</option>
              </Select>
            </Field>
            {we ? (
              <Field
                id="tips-reason"
                label={needsReason ? t("reason") : t("reasonOptional")}
                hint={needsReason ? t("reasonHint") : undefined}
              >
                <Input maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
            ) : null}
          </div>
          {openFrom ? (
            <p className="text-muted-foreground">{t("notOver", { date: openFrom })}</p>
          ) : null}
          <div className="flex flex-wrap gap-3 max-md:flex-col">
            {/* Saving comes first: Enter in a box presses the first button, and must not confirm. */}
            <SubmitButton variant="secondary" disabled={bad}>
              {t("save")}
            </SubmitButton>
            <SubmitButton
              name="confirm"
              value="1"
              disabled={bad || left !== 0 || !!openFrom || !rows.length}
            >
              {t("confirm")}
            </SubmitButton>
          </div>
        </BoxBody>
      </TintBox>
    </ActionForm>
  );
}
