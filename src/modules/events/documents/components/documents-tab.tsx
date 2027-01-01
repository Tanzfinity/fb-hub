// The "Proposals and contracts" tab of a booking (events managers only).
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { displayName } from "@/core/people";
import { formatPence } from "@/core/money";
import { formatDate } from "@/core/time";
import type { DocumentRow } from "../data";
import { DOCUMENT_KINDS, STATE_TONE } from "../types";

export async function DocumentsTab({
  base,
  documents,
  failed,
  drafts,
  open,
  toConfirm,
  deposit,
  people,
}: {
  /** /app/{slug}/events/{event}/documents */
  base: string;
  documents: DocumentRow[];
  failed: boolean;
  drafts: { proposal: unknown; contract: unknown };
  /** The booking can still change. */
  open: boolean;
  /** A contract is accepted and the booking is not confirmed yet. */
  toConfirm: boolean;
  deposit: { pence: number; dueOn: string | null; paid: boolean } | null;
  people: { userId: string; name: string }[];
}) {
  const t = await getTranslations("events.documents");
  return (
    <>
      {failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}
      {toConfirm ? (
        <Alert tone="warning" live={false} title={t("toConfirm.title")}>
          {deposit && !deposit.paid
            ? t(deposit.dueOn ? "toConfirm.depositBy" : "toConfirm.deposit", {
                amount: formatPence(deposit.pence),
                date: deposit.dueOn ? formatDate(deposit.dueOn) : "",
              })
            : null}{" "}
          {t("toConfirm.body")}
        </Alert>
      ) : null}
      {DOCUMENT_KINDS.map((kind) => {
        const own = documents.filter((d) => d.kind === kind);
        const label = drafts[kind] || own.length ? "change" : "write";
        return (
          <ListRows
            key={kind}
            tone={kind === "proposal" ? "peach" : "mauve"}
            title={t(`plural.${kind}`)}
            count={own.length || undefined}
            description={t(`about.${kind}`)}
            action={
              open ? (
                <Button asChild size="sm" variant="secondary">
                  <Link href={`${base}/${kind}`}>{t(`${label}.${kind}`)}</Link>
                </Button>
              ) : undefined
            }
          >
            {own.length ? (
              own.map((d) => (
                <ListRow
                  key={d.id}
                  href={`${base}/view/${d.id}`}
                  fullTitle
                  phoneFit
                  title={t("versionN", { version: d.version })}
                  meta={[
                    t("madeOn", { date: formatDate(d.issued_at) }),
                    displayName(people, d.issued_by),
                    d.accepted_on
                      ? t("acceptedBy", {
                          name: d.accepted_name ?? "",
                          date: formatDate(d.accepted_on),
                        })
                      : t("validUntil", { date: formatDate(d.valid_until) }),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  status={
                    d.state
                      ? { label: t(`states.${d.state}`), tone: STATE_TONE[d.state] }
                      : undefined
                  }
                />
              ))
            ) : (
              <p className="text-muted-foreground px-5 py-4">{t(`none.${kind}`)}</p>
            )}
          </ListRows>
        );
      })}
    </>
  );
}
