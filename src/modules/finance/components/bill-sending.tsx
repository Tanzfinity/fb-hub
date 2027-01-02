import { getTranslations } from "next-intl/server";
import { Alert, Badge } from "@/components/ui/feedback";
import { BoxBody, FactRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { formatDate, formatDateTime } from "@/core/time";
import {
  amountThere,
  canRetry,
  canSend,
  penceOf,
  wordOf,
  WORD_TONE,
  type BillSending,
  type Candidate,
  type SendProblem,
} from "../sends";
import { CloseSendButton, LookedButton, SendAnswerForm, SendBillButton } from "./send-forms";

type T = Awaited<ReturnType<typeof getTranslations<"finance.sends">>>;
type Option = { value: string; label: string; hint?: string };

/** "This bill in Xero": what became of it there, what it asks, and where the two disagree (drawing 3). */
export async function BillInXero({
  orgSlug,
  sending: s,
  supplier,
  voided,
  paidHere,
}: {
  orgSlug: string;
  sending: BillSending;
  supplier: string;
  voided: boolean;
  /** Somebody marked it as paid here, and nothing is left. */
  paidHere: boolean;
}) {
  const t = await getTranslations("finance.sends");
  const open = s.problems.filter((p) => !p.looked);
  const word = wordOf(s, open.length > 0);
  const paid = penceOf(s.paid);
  const lines = said(t, s, voided, paidHere);
  const asks = s.state === "needs_you";
  return (
    <TintBox
      heading="h2"
      tone="mauve"
      title={t(s.credit ? "oneCredit" : "one")}
      count={<Badge tone={WORD_TONE[word]}>{t(`word.${word}`)}</Badge>}
    >
      <FactRows
        phoneFit
        facts={[
          !!s.name && { label: t("organisation"), value: s.name },
          s.state === "sent" &&
            !!s.sent_at && {
              label: t(s.ours ? "fact.sent" : "fact.joined"),
              value: formatDate(s.sent_at),
            },
          s.state === "sent" &&
            // the day that it was read there: for one paid in the meantime it would be later than the payment
            !!s.approved_on &&
            s.status !== "paid" && { label: t("fact.approved"), value: formatDate(s.approved_on) },
          paid > 0 && {
            label: t(s.status === "paid" ? "fact.paid" : "fact.part"),
            value: s.paid_on
              ? t("fact.amountOn", {
                  amount: amountThere(paid, s.currency),
                  day: formatDate(s.paid_on),
                })
              : amountThere(paid, s.currency),
          },
          s.photos_sent > 0 && { label: t("fact.photos"), value: s.photos_sent },
          s.photos_waiting > 0 && { label: t("fact.photosWaiting"), value: s.photos_waiting },
          s.state === "sent" &&
            !!s.read_at && { label: t("fact.read"), value: formatDateTime(s.read_at) },
        ]}
      />
      <BoxBody>
        {s.unread_since ? (
          <Alert tone="warning" live={false}>
            {t("unread", {
              when: formatDateTime(s.unread_since),
              ended: s.disconnected ? "yes" : "no",
            })}
          </Alert>
        ) : null}
        {lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
        {asks ? (
          <Question t={t} orgSlug={orgSlug} s={s} supplier={supplier} voided={voided} />
        ) : null}
        {s.problems.length ? (
          <section aria-labelledby="bill-there" className="flex flex-col gap-4">
            <h3 id="bill-there" className="font-bold">
              {t("problemsTitle")}
            </h3>
            {s.problems.map((p) => (
              <Problem
                key={`${p.kind} ${p.stamp}`}
                t={t}
                orgSlug={orgSlug}
                bill={s.bill_id}
                p={p}
                may={s.may}
              />
            ))}
          </section>
        ) : null}
        {canSend(s, voided) ? (
          <SendBillButton orgSlug={orgSlug} bill={s.bill_id} again={s.state !== "none"} />
        ) : null}
        <p className="text-muted-foreground text-sm">
          {t("never")}
          {s.provider === "mock_xero" ? ` ${t("practice")}` : ""}
        </p>
      </BoxBody>
    </TintBox>
  );
}

/** Where it stands, in a sentence or none. */
function said(t: T, s: BillSending, voided: boolean, paidHere: boolean): string[] {
  const lines: string[] = [];
  if (s.state === "none" || s.state === "waiting")
    lines.push(s.block ? t(`block.${s.block}`) : t("onItsWay"));
  if (s.state === "needs_you" && !s.sending_on) lines.push(t("block.off"));
  if (s.state === "removed") lines.push(t(s.reason === "by_hand" ? "byHandSaid" : "goneVoid"));
  if (s.state === "sent") {
    const there = s.status !== "voided" && s.status !== "deleted";
    if (voided && s.ours && there && !s.problems.length) lines.push(t("removing"));
    if (s.status === "submitted") lines.push(t("submitted"));
    if (s.status === "paid" && paidHere) lines.push(t("both"));
  }
  return lines;
}

const candidate = (t: T, c: Candidate) => ({
  label: t("answer.candidate", {
    supplier: c.supplier,
    number: c.number ?? t("answer.noNumber"),
    day: c.bill_date ? formatDate(c.bill_date) : t("answer.noDay"),
  }),
  hint: [amountThere(c.total, c.currency), t(`status.${c.status}`)].join(", "),
});

function options(t: T, s: BillSending, supplier: string): Option[] {
  const d = s.detail;
  switch (s.reason) {
    // it belongs to another bill here, so it can't be this one as well
    case "twice":
      return [{ value: "not_same:true", label: t("answer.not_same_twice") }];
    case "same": {
      const list = d.candidates ?? [];
      const no = { value: "not_same:true", label: t("answer.not_same") };
      if (list.length === 1)
        return [{ value: `same:${list[0].id}`, label: t("answer.same"), hint: undefined }, no];
      return [...list.map((c) => ({ value: `same:${c.id}`, ...candidate(t, c) })), no];
    }
    case "mixed_vat":
      return [{ value: "mixed_vat:true", label: t("answer.mixed_vat") }];
    case "which_account":
      return (d.accounts ?? []).map((a) => ({ value: `account:${a.id}`, label: a.name }));
    case "which_part":
      return (d.parts ?? []).map((a) => ({ value: `part:${a.id}`, label: a.name }));
    case "which_supplier":
      return [
        ...(d.suppliers ?? []).map((a) => ({
          value: `supplier:${a.id}`,
          label: t("answer.isSupplier", { name: a.name }),
        })),
        { value: "supplier:new", label: t("answer.newSupplier", { supplier }) },
      ];
    case "no_vat":
      return (d.choices ?? []).map((c) => ({
        value: `no_vat:${c}`,
        label: t(`vatKind.${c as "NONE"}`),
      }));
    default:
      return [];
  }
}

function Question({
  t,
  orgSlug,
  s,
  supplier,
  voided,
}: {
  t: T;
  orgSlug: string;
  s: BillSending;
  supplier: string;
  voided: boolean;
}) {
  if (s.pay)
    return (
      <Alert tone="warning" live={false}>
        {t("payAsk")}
      </Alert>
    );
  const d = s.detail;
  const text = t(`ask.${s.reason as "same"}`, {
    day: d.to ? formatDate(d.to) : "",
    at20: formatPence(penceOf(d.at20)),
    rest: formatPence(penceOf(d.rest)),
    account: d.account_name ?? "",
    supplier,
    n: d.accounts?.length ?? 0,
  });
  const named = s.reason === "twice" || d.candidates?.length === 1 ? (d.candidates ?? []) : [];
  const answers = voided ? [] : options(t, s, supplier);
  const seen = s.seen ?? "";
  return (
    <div className="flex flex-col gap-4">
      <Alert tone="warning" live={false}>
        <p>{text}</p>
        {named.map((c) => (
          <p key={c.id} className="mt-1 font-semibold">
            {candidate(t, c).label}, {candidate(t, c).hint}
          </p>
        ))}
      </Alert>
      {s.may && s.sending_on && answers.length ? (
        <SendAnswerForm
          key={seen}
          orgSlug={orgSlug}
          bill={s.bill_id}
          seen={seen}
          legend={t("answers")}
          options={answers}
        />
      ) : null}
      {s.may ? (
        <div className="flex flex-wrap items-start gap-3">
          {s.sending_on && !voided && canRetry(s.reason) ? (
            <SendBillButton orgSlug={orgSlug} bill={s.bill_id} again />
          ) : null}
          <CloseSendButton
            orgSlug={orgSlug}
            bill={s.bill_id}
            seen={seen}
            label={t(s.reason === "lost" ? "closeLost" : "closeDone")}
          />
        </div>
      ) : null}
    </div>
  );
}

/** Where the two disagree. Nothing is changed by itself: a person puts one of them right, or says that they have looked. */
function Problem({
  t,
  orgSlug,
  bill,
  p,
  may,
}: {
  t: T;
  orgSlug: string;
  bill: string;
  p: SendProblem;
  may: boolean;
}) {
  const f = p.facts;
  const text = p.pay
    ? t("payLook")
    : t(`problem.${p.kind}`, {
        status: f.status ?? "deleted",
        approved: f.status === "approved" || f.status === "paid" ? "yes" : "no",
        amount: formatPence(penceOf(f.pence)),
        day: f.on ? formatDate(f.on) : "",
      });
  const more = p.pay ? [] : details(t, p);
  return (
    <div className="flex flex-col gap-3">
      <Alert tone={p.looked ? "info" : "warning"} live={false}>
        <p>{text}</p>
        {more.length ? (
          <ul className="mt-1 list-disc pl-5">
            {more.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        ) : null}
        {p.looked ? <p className="mt-1">{t("lookedAlready")}</p> : null}
      </Alert>
      {may && !p.looked && !p.pay ? (
        <LookedButton
          orgSlug={orgSlug}
          bill={bill}
          kind={p.kind}
          stamp={p.stamp}
          about={t(`problemShort.${p.kind}`)}
        />
      ) : null}
    </div>
  );
}

function details(t: T, { kind, facts: f }: SendProblem): string[] {
  if (kind === "differs")
    return (f.fields ?? []).map(({ what, here, there }) => {
      const name = t(`differs.${what}`);
      if (what === "photos") return `${name}. ${t("differs.added")}`;
      const show = (v: string | number | null) =>
        v === null
          ? t("differs.none")
          : what === "total" || what === "vat"
            ? formatPence(penceOf(v))
            : what === "bill_date"
              ? formatDate(String(v))
              : String(v);
      return here === null && there === null
        ? `${name}. ${t("differs.changed")}`
        : `${name}. ${t("differs.both", { here: show(here), there: show(there) })}`;
    });
  if (kind === "photos") return (f.pages ?? []).map((g) => t(`photo.${g.why}`, { n: g.n }));
  if (kind === "payment_missing")
    return (f.payments ?? []).map(
      (y) =>
        `${t("payment", { amount: formatPence(y.pence), day: formatDate(y.on) })}. ${t(`why.${y.why as "unknown"}`)}`,
    );
  return kind === "paid_there_owed_here" ? [t(`why.${f.why ?? "unknown"}`)] : [];
}
