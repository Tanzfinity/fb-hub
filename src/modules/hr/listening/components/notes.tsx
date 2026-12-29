import { useTranslations } from "next-intl";
import { formatDateTime } from "@/core/time";
import type { Note } from "../shared";

/** A question and its answers, oldest first. */
export function Notes({ notes, side }: { notes: Note[]; side: "person" | "hr" }) {
  const t = useTranslations("hr.listening.ask");
  return (
    <ol className="flex flex-col gap-3">
      {notes.map((n, i) => (
        <li key={i} className="flex flex-col gap-0.5">
          <span className="text-muted-foreground text-sm">
            {side === "person" && n.from_person
              ? t("youWrote", { time: formatDateTime(n.at) })
              : t("wrote", { name: n.by, time: formatDateTime(n.at) })}
          </span>
          <span className="break-words whitespace-pre-line">{n.words}</span>
        </li>
      ))}
    </ol>
  );
}
