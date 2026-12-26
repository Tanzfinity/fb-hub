import { Alert } from "@/components/ui/feedback";
import { hiddenReasons } from "../overview";
import type { Say } from "../pl-words";
import type { PlView } from "../profit-loss";

/** Says why figures of the page are hidden; nothing when none is. */
export function HiddenWhy({ t, views }: { t: Say; views: (PlView | null | undefined)[] }) {
  const reasons = hiddenReasons(views);
  if (reasons.length === 0) return null;
  return (
    <Alert tone="info">
      {reasons.length === 1 ? (
        t(`hidden.${reasons[0]}`)
      ) : (
        <ul className="flex list-disc flex-col gap-1 pl-4">
          {reasons.map((r) => (
            <li key={r}>{t(`hidden.${r}`)}</li>
          ))}
        </ul>
      )}
    </Alert>
  );
}
