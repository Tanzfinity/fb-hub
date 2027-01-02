import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import { BoxBody, FactRows } from "@/components/ui/open-row";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import { isBuilt } from "@/core/integrations/accounts/provider";
import { moneyNotices } from "../link-money";
import type { Links } from "../links";
import { ConnectButton } from "./link-forms";
import { BankSwitch, BillsPlace } from "./link-money-forms";

/** What the cash flow takes from the accounting software: the bank balances, and the bills where they are kept there. */
export async function LinkMoney({
  orgSlug,
  company,
}: {
  orgSlug: string;
  company: Links["companies"][number];
}) {
  const t = await getTranslations("finance.links.money");
  const link = company.link;
  if (!link || link.status !== "connected" || !isBuilt("bank") || !isBuilt("bills")) return null;
  const notices = moneyNotices(link);
  const at = { orgSlug, link: link.id, seen: link.seen, name: company.name };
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
        {link.sign_in_for.length ? (
          <ConnectButton orgSlug={orgSlug} company={company.id} name={company.name} again />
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
        <BankSwitch {...at} on={link.reads_bank} />
        <BillsPlace
          key={link.seen}
          {...at}
          place={link.bills_in}
          from={link.bills_from}
          today={londonToday()}
        />
      </BoxBody>
    </section>
  );
}
