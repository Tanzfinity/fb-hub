import { getTranslations } from "next-intl/server";
import { cn } from "@/lib/utils";
import type { BookingTone } from "../diary";
import { BLOCK_CLASS, CLOSED_CLASS, TONE_BLOCK, TONE_CLASS, TURNOVER_CLASS } from "./booking-tone";

/** The key under the diary board (`diary-board.tsx`): every colour and pattern, in words. */
export async function DiaryKey() {
  const t = await getTranslations("spa.board");
  const td = await getTranslations("spa.diary");
  const tone = (key: BookingTone, label = t(`tone.${key}`)) => ({
    cls: cn(TONE_CLASS[key], TONE_BLOCK[key] && `${TONE_BLOCK[key]} block-3d-small`),
    label,
  });
  const items = [
    tone("booked"),
    tone("confirmed"),
    tone("checked_in"),
    tone("completed"),
    tone("cancelled", t("key.off")),
    {
      cls: "border-danger bg-surface block-3d block-3d-inset block-3d-clash block-3d-small",
      label: t("key.clash"),
    },
    { cls: BLOCK_CLASS, label: t("blocked") },
    { cls: cn(CLOSED_CLASS, "border-border"), label: t("closed") },
    { cls: TURNOVER_CLASS, label: td("keyTurnover") },
  ];
  return (
    <ul
      className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-2 text-sm"
      aria-label={td("key")}
    >
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-2">
          <span className={cn("inline-block size-5 rounded border-2", i.cls)} aria-hidden />
          {i.label}
        </li>
      ))}
      <li>{t("key.imported")}</li>
    </ul>
  );
}
