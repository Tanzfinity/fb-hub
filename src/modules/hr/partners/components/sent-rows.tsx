import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { formatDate, formatDateTime } from "@/core/time";
import { sendAgain } from "../actions";
import { batchWord, type Batch } from "../data";

const RED = ["refused", "noAnswer", "notSent"];

/** What was sent: when, what, how many and how it went. Names of refused people are looked up now, for whoever may see them. */
export async function SentRows({
  slug,
  batches,
  headingId,
}: {
  slug: string;
  batches: Batch[];
  headingId: string;
}) {
  const t = await getTranslations("hr.partners");
  if (!batches.length) return <EmptyState title={t("sentNone")} />;
  return (
    <OpenRows>
      {batches.map((b) => {
        const word = batchWord(b);
        const again = !b.file && b.connected && (b.refused > 0 || b.open > 0) && word !== "waiting";
        return (
          <OpenRow
            key={b.id}
            phoneFit
            title={[t(`kinds.${b.kind}`), b.practice ? t("practice") : ""]
              .filter(Boolean)
              .join(" · ")}
            meta={[formatDateTime(b.at), t("people", { n: b.people, kind: b.kind })].join(" · ")}
            word={t(`words.${word}`, { n: b.refused })}
            alert={RED.includes(word)}
          >
            <div className="flex flex-col gap-4">
              <FactRows
                phoneFit
                className="-mx-5 -mt-4 border-b"
                facts={[
                  b.from && b.to
                    ? {
                        label: t("days"),
                        value: t("fromTo", { from: formatDate(b.from), to: formatDate(b.to) }),
                      }
                    : null,
                  { label: t("by"), value: b.by },
                  { label: t("received"), value: b.received },
                  { label: t("refused"), value: b.refused, alert: b.refused > 0 },
                  b.open ? { label: t(b.file ? "noAnswerYet" : "open"), value: b.open } : null,
                  b.cancelled ? { label: t("cancelled"), value: b.cancelled } : null,
                  ...b.tries.map((x, i) => ({
                    label: t("try", { n: i + 1 }),
                    value: [
                      formatDateTime(x.at),
                      t(`tries.${x.code ?? x.status}` as "tries.timeout"),
                    ].join(" · "),
                  })),
                ]}
              />
              {b.stopped_at ? <p>{t("stoppedOn", { date: formatDate(b.stopped_at) })}</p> : null}
              {b.refusals.length ? (
                <section className="flex flex-col gap-1">
                  <h3 id={`${headingId}-${b.id}`} className="font-semibold">
                    {t("refusedTitle")}
                  </h3>
                  <ul className="flex flex-col" aria-labelledby={`${headingId}-${b.id}`}>
                    {b.refusals.map((r, i) => {
                      const why = t(`refusal.${r.code}` as "refusal.other");
                      return (
                        <li key={i} className="flex min-h-11 flex-wrap items-center gap-x-2">
                          {r.membership_id ? (
                            <Link
                              href={`/app/${slug}/staff/${r.membership_id}`}
                              prefetch={false}
                              className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
                            >
                              {r.name}
                            </Link>
                          ) : (
                            <span className="font-semibold">{r.name ?? t("noName")}</span>
                          )}
                          <span>{why}</span>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ) : null}
              {again ? (
                <ActionForm action={sendAgain}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="batchId" value={b.id} />
                  <p className="text-muted-foreground">{t("sendAgainHint")}</p>
                  <SubmitButton variant="secondary" className="self-start max-md:w-full">
                    {t("sendAgain")}
                  </SubmitButton>
                </ActionForm>
              ) : null}
            </div>
          </OpenRow>
        );
      })}
    </OpenRows>
  );
}
