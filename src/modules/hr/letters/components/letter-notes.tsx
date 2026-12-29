import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { BoxBody } from "@/components/ui/open-row";
import { Field, Textarea } from "@/components/ui/form-controls";
import { TintBox } from "@/components/ui/tint-box";
import { formatDateTime } from "@/core/time";
import { sayAboutLetter } from "../actions";
import type { Letter } from "../types";

/** Questions about a letter and their answers. Both sides read all of it. */
export async function LetterNotes({
  orgSlug,
  letter,
  side,
  open,
}: {
  orgSlug: string;
  letter: Letter;
  side: "person" | "hr";
  /** Whether more can be written. */
  open: boolean;
}) {
  const t = await getTranslations("hr.letters.notes");
  if (!open && !letter.notes.length) return null;
  return (
    <TintBox
      id="question"
      heading="h2"
      tone="mauve"
      title={t(side === "person" ? "titleMine" : "title")}
      className="scroll-mt-24 print:hidden"
    >
      {letter.notes.length ? (
        <ul className="divide-border border-border divide-y border-t">
          {letter.notes.map((n, i) => (
            <li key={i} className="px-5 py-3">
              <p className="text-muted-foreground text-sm">
                {t("by", { name: n.by_name, time: formatDateTime(n.at) })}
              </p>
              <p className="break-words whitespace-pre-line">{n.body}</p>
            </li>
          ))}
        </ul>
      ) : null}
      {open ? (
        <BoxBody>
          <ActionForm action={sayAboutLetter}>
            <input type="hidden" name="orgSlug" value={orgSlug} />
            <input type="hidden" name="letterId" value={letter.id} />
            <Field
              id="letter-note"
              label={t(side === "person" ? "ask" : "answer")}
              hint={t(
                side === "hr" ? "answerHint" : letter.state === "sent" ? "askHint" : "askHintDone",
              )}
            >
              <Textarea name="text" required minLength={2} maxLength={1000} rows={3} />
            </Field>
            <SubmitButton size="md" variant="secondary" className="self-start">
              {t(side === "person" ? "sendQuestion" : "sendAnswer")}
            </SubmitButton>
          </ActionForm>
        </BoxBody>
      ) : null}
    </TintBox>
  );
}
