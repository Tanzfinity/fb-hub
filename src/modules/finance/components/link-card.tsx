import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/feedback";
import { BoxBody, FactRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatDateTime } from "@/core/time";
import type { AccountsToSort } from "../link-money";
import type { Links } from "../links";
import { CheckButton, ConnectButton, DisconnectButton } from "./link-forms";
import { LinkMoney } from "./link-money";
import { LinkSend } from "./link-send";
import { LinkSplit } from "./link-split";

/** One company and its accounting software: connected, to sign in again, or not connected. */
export async function LinkCard({
  orgSlug,
  company,
  links,
  sort,
}: {
  orgSlug: string;
  company: Links["companies"][number];
  links: Links;
  sort?: AccountsToSort;
}) {
  const t = await getTranslations("finance.links");
  const link = company.link;
  const again = link?.status === "sign_in_again";
  const on = links.off === null && !company.archived;
  const practice = links.provider === "mock_xero";
  return (
    <TintBox
      heading="h2"
      tone={link && !again ? "peach" : "cream"}
      title={company.name}
      action={
        <Badge tone={again ? "warning" : link ? "success" : "neutral"}>
          {t(
            again
              ? "toSignIn"
              : link
                ? practice
                  ? "connectedPractice"
                  : "connected"
                : "notConnected",
          )}
        </Badge>
      }
    >
      {link ? (
        <FactRows
          phoneFit
          facts={[
            { label: t("organisation"), value: link.external_name },
            {
              label: t("connectedOn"),
              value: link.connected_by
                ? t("connectedBy", {
                    when: formatDateTime(link.connected_at),
                    who: link.connected_by,
                  })
                : formatDateTime(link.connected_at),
            },
            again && link.lost_at
              ? { label: t("lostOn"), value: formatDateTime(link.lost_at), alert: true }
              : {
                  label: t("checkedOn"),
                  value: link.checked_at ? formatDateTime(link.checked_at) : t("notChecked"),
                },
          ]}
        />
      ) : null}
      {link ? <LinkSplit orgSlug={orgSlug} company={company} links={links} /> : null}
      {on && link && links.may_manage ? (
        <>
          <LinkMoney orgSlug={orgSlug} company={company} sort={sort} />
          <LinkSend orgSlug={orgSlug} company={company} />
        </>
      ) : null}
      <BoxBody>
        <p className="text-muted-foreground text-sm">
          {t(
            again
              ? "againHint"
              : link
                ? on
                  ? "connectedHint"
                  : "offHint"
                : practice
                  ? "practiceHint"
                  : "connectHint",
          )}
        </p>
        {company.archived ? <p className="text-sm">{t("archived")}</p> : null}
        {links.may_manage ? (
          <div className="flex flex-wrap items-start gap-2">
            {on && link && !again ? (
              <CheckButton orgSlug={orgSlug} link={link.id} name={company.name} />
            ) : null}
            {on ? (
              <ConnectButton
                orgSlug={orgSlug}
                company={company.id}
                name={company.name}
                how={again || link?.sign_in_for.length ? "again" : link ? "renew" : "first"}
              />
            ) : null}
            {link ? (
              <DisconnectButton
                orgSlug={orgSlug}
                link={link.id}
                name={company.name}
                external={link.external_name}
              />
            ) : null}
          </div>
        ) : null}
      </BoxBody>
    </TintBox>
  );
}
