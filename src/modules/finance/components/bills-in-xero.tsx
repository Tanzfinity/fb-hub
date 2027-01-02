import { getTranslations } from "next-intl/server";
import { Alert, Badge } from "@/components/ui/feedback";
import { ListRow } from "@/components/ui/list-row";
import { BoxBody, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { ShowMoreRows } from "@/components/ui/show-more";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { formatDate, formatDateTime } from "@/core/time";
import { wordOf, WORD_TONE, type Sends, type SendRow } from "../sends";
import { SendManyForm } from "./send-forms";

/** "Bills and Xero": what needs a person first, then the newest, and those that go only when a person says so (drawing 3). */
export async function BillsInXero({
  sends,
  orgSlug,
  href,
}: {
  sends: Sends;
  orgSlug: string;
  href: (id: string) => string;
}) {
  const t = await getTranslations("finance.sends");
  const { counts: n, rows } = sends;
  const why = (r: SendRow): string | null => {
    if (r.pay || r.problem_pay) return t("payLook");
    if (r.state === "needs_you" && !r.sending_on && r.reason !== "lost") return null;
    if (r.state === "needs_you")
      return t(
        `askShort.${
          r.reason === "same" || r.reason === "twice" || r.reason === "lost"
            ? r.reason
            : ["mixed_vat", "no_vat", "which_account", "which_part", "which_supplier"].includes(
                  r.reason ?? "",
                )
              ? "question"
              : "cant"
        }`,
      );
    return r.needs && r.problem ? t(`problemShort.${r.problem}`) : null;
  };
  return (
    <TintBox
      heading="h2"
      tone="mauve"
      title={t("list")}
      count={
        n.needs_you ? (
          <Badge tone="warning">{`${t("word.needsYou")}: ${n.needs_you}`}</Badge>
        ) : undefined
      }
    >
      <FactRows
        phoneFit
        facts={[
          n.draft > 0 && { label: t("counts.draft"), value: n.draft },
          n.approved > 0 && { label: t("counts.approved"), value: n.approved },
          n.paid > 0 && { label: t("counts.paid"), value: n.paid },
          sends.on_the_way > 0 && { label: t("counts.onTheWay"), value: sends.on_the_way },
          sends.not_approved > 0 && { label: t("counts.notApproved"), value: sends.not_approved },
        ]}
      />
      {rows.length ? (
        <ShowMoreRows
          as="ul"
          step={8}
          aria-label={t("list")}
          className="divide-border border-border divide-y border-t"
        >
          {rows.map((r) => {
            const word = wordOf(r, r.needs);
            return (
              <li key={r.bill_id}>
                <ListRow
                  href={href(r.bill_id)}
                  title={r.supplier}
                  fullTitle
                  meta={[r.number, formatDate(r.bill_date), why(r)].filter(Boolean).join(", ")}
                  trailing={
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <span className="font-bold tabular-nums">
                        {formatPence(r.credit ? -r.total_here : r.total_here)}
                      </span>
                      <Badge tone={WORD_TONE[word]}>{t(`word.${word}`)}</Badge>
                    </span>
                  }
                />
              </li>
            );
          })}
        </ShowMoreRows>
      ) : null}
      <BoxBody>
        {rows.length ? null : <p>{t("none")}</p>}
        {/* about a day's work: Xero allows 1,000 calls, and a bill takes six */}
        {sends.on_the_way > 100 ? <p>{t("longList")}</p> : null}
        {await SendsUnread({ sends })}
        <p className="text-muted-foreground text-sm">
          {t("never")}
          {sends.on || sends.unread ? "" : ` ${t("offNote")}`}
        </p>
      </BoxBody>
      {sends.to_send.length ? (
        <OpenRows>
          <OpenRow phoneFit title={t("byHandTitle", { n: sends.to_send.length })}>
            <p className="mb-3 text-sm">{t("byHandHint")}</p>
            <SendManyForm
              key={sends.to_send.map((b) => b.bill_id).join()}
              orgSlug={orgSlug}
              bills={sends.to_send}
            />
          </OpenRow>
        </OpenRows>
      ) : null}
    </TintBox>
  );
}

/** Since when nobody reads the bills that were sent: what is paid there is missing in the list to pay and in the cash flow. */
export async function SendsUnread({ sends }: { sends: Sends | null }) {
  if (!sends?.unread?.since) return null;
  const t = await getTranslations("finance.sends");
  const { since, bills, disconnected } = sends.unread;
  return (
    <Alert tone="warning" live={false}>
      {t("unreadList", {
        bills,
        when: formatDateTime(since),
        ended: disconnected ? "yes" : "no",
      })}
    </Alert>
  );
}
