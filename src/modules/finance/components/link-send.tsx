import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import { BoxBody } from "@/components/ui/open-row";
import { isBuilt } from "@/core/integrations/accounts/provider";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import type { Links } from "../links";
import { sendNotices } from "../link-money";
import { LinkSendForm } from "./send-forms";

/** Whether approved bills of this company go to its accounting software as drafts. */
export async function LinkSend({
  orgSlug,
  company,
}: {
  orgSlug: string;
  company: Links["companies"][number];
}) {
  const t = await getTranslations("finance.links.send");
  const link = company.link;
  if (!link || link.status !== "connected" || !isBuilt("send")) return null;
  const there = link.bills_in === "provider";
  return (
    <section aria-label={`${t("title")}, ${company.name}`} className="border-border border-t">
      <BoxBody>
        <h3 className="font-bold">{t("title")}</h3>
        <p className="text-muted-foreground text-sm">{t(there ? "keptThere" : "intro")}</p>
        {sendNotices(link).map((n) => (
          <Alert key={n} tone="warning" live={false}>
            {t(`notice.${n}`)}
          </Alert>
        ))}
        {link.can_send || link.has_sent ? (
          <p className="text-sm">
            {[
              link.can_send && link.send_from
                ? t("isOn", { day: formatDate(link.send_from) })
                : t("isOff"),
              link.sent_read_at && t("readAt", { when: formatDateTime(link.sent_read_at) }),
            ]
              .filter(Boolean)
              .join(" ")}
          </p>
        ) : null}
        {there ? null : (
          <LinkSendForm
            key={link.seen}
            orgSlug={orgSlug}
            link={link}
            name={company.name}
            today={londonToday()}
          />
        )}
      </BoxBody>
    </section>
  );
}
