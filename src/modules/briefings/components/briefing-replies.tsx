import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Textarea } from "@/components/ui/form-controls";
import { BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatDateTime } from "@/core/time";
import { replyToBriefing } from "../actions";

export type BriefingReplies = {
  mine: boolean;
  /** It takes answers now. */
  open: boolean;
  threads: {
    person: string;
    name: string;
    notes: { from_reader: boolean; words: string; at: string }[];
  }[];
};

/** Answers to a briefing: its publisher sees every one, a reader only their own. */
export async function BriefingAnswers({
  slug,
  briefingId,
  replies: r,
  publisher,
}: {
  slug: string;
  briefingId: string;
  replies: BriefingReplies;
  publisher: string;
}) {
  const t = await getTranslations("briefings.replies");
  const notes = (thread: BriefingReplies["threads"][number]) => (
    <ol className="flex flex-col gap-3">
      {thread.notes.map((n, i) => (
        <li key={i} className="flex flex-col gap-0.5">
          <span className="text-muted-foreground text-sm">
            {n.from_reader !== r.mine
              ? t("youWrote", { time: formatDateTime(n.at) })
              : t("wrote", {
                  name: r.mine ? thread.name : publisher,
                  time: formatDateTime(n.at),
                })}
          </span>
          <span className="break-words whitespace-pre-line">{n.words}</span>
        </li>
      ))}
    </ol>
  );
  const form = (person?: string) =>
    r.open ? (
      <ActionForm action={replyToBriefing} autoComplete="off" className="md:max-w-xl">
        <input type="hidden" name="orgSlug" value={slug} />
        <input type="hidden" name="briefingId" value={briefingId} />
        {person ? <input type="hidden" name="person" value={person} /> : null}
        <Field
          id={`reply-${person ?? "me"}`}
          label={t("answer")}
          hint={person ? undefined : t("readBy", { name: publisher })}
        >
          <Textarea name="words" rows={3} required minLength={2} maxLength={1000} />
        </Field>
        <SubmitButton size="md" variant="secondary" className="self-start">
          {t("send")}
        </SubmitButton>
      </ActionForm>
    ) : null;
  if (r.mine)
    return (
      <TintBox heading="h2" tone="mauve" title={t("titleMine")} count={r.threads.length}>
        {r.threads.length ? (
          <OpenRows>
            {r.threads.map((x) => (
              <OpenRow
                key={x.person}
                title={x.name}
                meta={formatDateTime(x.notes.at(-1)?.at)}
                word={x.notes.at(-1)?.from_reader ? t("new") : undefined}
              >
                <div className="flex flex-col gap-4">
                  {notes(x)}
                  {form(x.person)}
                </div>
              </OpenRow>
            ))}
          </OpenRows>
        ) : (
          <BoxBody className="text-muted-foreground">{t("none")}</BoxBody>
        )}
      </TintBox>
    );
  if (!r.open && !r.threads.length) return null;
  return (
    <TintBox heading="h2" tone="mauve" title={t("title")}>
      <BoxBody>
        {r.threads[0] ? notes(r.threads[0]) : null}
        {form()}
      </BoxBody>
    </TintBox>
  );
}
