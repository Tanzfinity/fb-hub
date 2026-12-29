import { getTranslations } from "next-intl/server";
import { formatDate, formatDateTime } from "@/core/time";
import type { Letter } from "../types";

/** The letter as both sides read and print it: the same words, in the same order. Empty items are left out. */
export async function LetterPaper({ letter }: { letter: Letter }) {
  const t = await getTranslations("hr.letters.paper");
  const { content: c } = letter;
  const items = c.items.filter((i) => i.value);
  return (
    <article className="border-border bg-surface flex flex-col gap-5 rounded-(--radius-box) border px-5 py-6 md:px-10 md:py-9 print:border-0 print:p-0">
      <header className="flex flex-col gap-1">
        <h2 className="text-[22px] leading-tight font-bold break-words">{c.title}</h2>
        <p className="font-semibold break-words">
          {t("between", { employer: c.employer, person: letter.person })}
        </p>
        {c.employer_address ? (
          <p className="text-muted-foreground text-sm break-words whitespace-pre-line">
            {c.employer_address}
          </p>
        ) : null}
        {letter.sent_at ? (
          <p className="text-muted-foreground text-sm">
            {t("dated", { date: formatDate(letter.sent_at) })}
          </p>
        ) : null}
      </header>
      {items.length ? (
        <dl className="divide-border border-border divide-y border-y">
          {items.map((i) => (
            <div key={i.key} className="grid gap-x-6 gap-y-0.5 py-2.5 md:grid-cols-[14rem_1fr]">
              <dt className="text-muted-foreground">{i.label}</dt>
              <dd className="min-w-0 font-semibold break-words whitespace-pre-line">{i.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {c.sections.map((s, i) => (
        <section key={i} className="flex flex-col gap-1.5">
          {s.heading ? <h3 className="font-bold break-words">{s.heading}</h3> : null}
          {s.text ? <p className="max-w-[72ch] break-words whitespace-pre-line">{s.text}</p> : null}
        </section>
      ))}
      {letter.signed_for_by ? (
        <footer className="border-border flex flex-col gap-1 border-t pt-4">
          <p className="break-words">
            {t("employerSigned", {
              employer: c.employer,
              name: letter.signed_for_by,
              date: formatDate(letter.sent_at),
            })}
          </p>
          {letter.signed_at ? (
            <p className="break-words">
              {t("personSigned", {
                name: letter.signed_name ?? "",
                time: formatDateTime(letter.signed_at),
              })}
            </p>
          ) : null}
          <p className="text-muted-foreground text-xs break-all">
            {t("code", { code: letter.fingerprint.slice(0, 16) })}
          </p>
        </footer>
      ) : null}
    </article>
  );
}
