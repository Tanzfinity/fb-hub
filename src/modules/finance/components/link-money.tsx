import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import { BoxBody, FactRows } from "@/components/ui/open-row";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import { isBuilt } from "@/core/integrations/accounts/provider";
import { moneyNotices, type AccountsToSort } from "../link-money";
import type { Links } from "../links";
import { LinkMoneyForm, SortAccountsForm } from "./link-money-forms";

/** What the cash flow takes from the accounting software: the bank balances, and the bills where they are kept there. */
export async function LinkMoney({
  orgSlug,
  company,
  sort,
}: {
  orgSlug: string;
  company: Links["companies"][number];
  sort?: AccountsToSort;
}) {
  const t = await getTranslations("finance.links.money");
  const link = company.link;
  if (!link || link.status !== "connected" || !isBuilt("bank") || !isBuilt("bills")) return null;
  const notices = moneyNotices(link);
  return (
    <section aria-label={`${t("title")}, ${company.name}`} className="border-border border-t">
      <BoxBody>
        <h3 className="font-bold">{t("title")}</h3>
        <p className="text-muted-foreground text-sm">{t("intro")}</p>
        {notices.map((n) => (
          <Alert key={n} tone="warning" live={false}>
            {t(`notice.${n}`)}
          </Alert>
        ))}
        {sort ? (
          <div className="flex max-w-xl flex-col gap-3">
            <h4 className="font-semibold">{t("sort.title")}</h4>
            <p className="text-sm">{t("sort.why")}</p>
            <SortAccountsForm
              key={sort.accounts.map((a) => a.id).join()}
              orgSlug={orgSlug}
              sort={sort}
              name={company.name}
            />
          </div>
        ) : null}
      </BoxBody>
      <FactRows
        phoneFit
        facts={[
          {
            label: t("bank"),
            value: !link.reads_bank
              ? t("bankTyped")
              : link.bank_read_at
                ? t("bankRead", { when: formatDateTime(link.bank_read_at) })
                : t("bankNotRead"),
          },
          {
            label: t("bills"),
            value: !link.bills_from
              ? t("billsHere")
              : t(link.bills_read_at ? "billsRead" : "billsNotRead", {
                  day: formatDate(link.bills_from),
                  when: link.bills_read_at ? formatDateTime(link.bills_read_at) : "",
                }),
          },
        ]}
      />
      <BoxBody>
        <LinkMoneyForm
          key={link.seen}
          orgSlug={orgSlug}
          link={link}
          name={company.name}
          today={londonToday()}
        />
      </BoxBody>
    </section>
  );
}
