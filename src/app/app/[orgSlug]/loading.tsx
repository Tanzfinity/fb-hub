import { getTranslations } from "next-intl/server";
import { Skeleton } from "@/components/ui/feedback";

/**
 * Shown instantly when someone taps a link inside the workspace, while the
 * next page loads, so every tap gets immediate feedback. The menu and header
 * stay in place.
 */
export default async function WorkspaceLoading() {
  const t = await getTranslations("common");
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <p role="status" className="sr-only">
        {t("loading")}
      </p>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-9 w-64 max-w-full" />
        <Skeleton className="h-5 w-96 max-w-full" />
      </div>
      <Skeleton className="h-72 rounded-(--radius-box)" />
    </div>
  );
}
