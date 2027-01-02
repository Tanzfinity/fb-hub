import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { can, type Workspace } from "@/core/tenancy";
import { leftOutWords } from "../accounts-words";
import { loadLeftOut, type Period } from "../link-figure-load";
import type { Say } from "../pl-words";

/** Over or under a profit: which months of what is shown are without bills that are only in the accounting software, or that it isn't known. */
export async function LeftOutNote({
  ws,
  place,
  periods,
  year,
}: {
  ws: Workspace;
  /** null: every place. */
  place: string | null;
  /** All that the page shows: also what it compares with. */
  periods: Period[];
  /** Only the year before is shown, by this name. */
  year?: string;
}) {
  const [left, t] = await Promise.all([
    loadLeftOut(ws, ...periods),
    getTranslations("finance") as unknown as Promise<Say>,
  ]);
  const words = leftOutWords(t, left, place, year);
  if (!words) return null;
  return (
    <Alert
      tone="warning"
      live={false}
      title={t(`links.figures.${left ? "leftOutTitle" : "leftOutUnknownTitle"}`)}
    >
      <p>{words}</p>
      {left && can(ws, "finance.manage") ? (
        <Link
          href={`/app/${ws.organisation.slug}/finance/import`}
          className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
        >
          {t("links.figures.look")}
        </Link>
      ) : null}
    </Alert>
  );
}
