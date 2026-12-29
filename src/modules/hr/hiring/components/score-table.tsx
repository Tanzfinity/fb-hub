import { useTranslations } from "next-intl";
import type { Interview } from "../shared";

/** What each interviewer gave for each line, side by side. No total, no average and no order between people. */
export function ScoreTable({ interview }: { interview: Interview }) {
  const t = useTranslations("hr.hiring.scores");
  const sheets = interview.people.filter((p) => p.answers);
  if (!sheets.length) return null;
  const questions = sheets[0]!.answers!.map((a) => a.q);
  return (
    <div className="flex flex-col gap-4">
      {questions.map((q, i) => (
        <section key={i} className="flex flex-col gap-1">
          <h4 className="font-semibold break-words">{q}</h4>
          <ul className="flex flex-col gap-1">
            {sheets.map((s) => {
              const a = s.answers![i];
              return (
                <li
                  key={s.membership_id}
                  className="border-border flex flex-wrap justify-between gap-x-4 border-t py-1.5"
                >
                  <span className="min-w-0 break-words">
                    {s.name}
                    {a?.note ? (
                      <span className="text-muted-foreground block text-sm">{a.note}</span>
                    ) : null}
                  </span>
                  <span className="font-bold whitespace-nowrap">
                    {a?.score ? t("of", { score: a.score }) : t("noScore")}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {sheets.some((s) => s.note) ? (
        <section className="flex flex-col gap-1">
          <h4 className="font-semibold">{t("overall")}</h4>
          {sheets.map((s) =>
            s.note ? (
              <p key={s.membership_id} className="break-words whitespace-pre-line">
                <span className="font-semibold">{s.name}:</span> {s.note}
              </p>
            ) : null,
          )}
        </section>
      ) : null}
    </div>
  );
}
