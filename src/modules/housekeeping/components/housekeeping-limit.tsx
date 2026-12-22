import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";

/** Says why the managing controls are not here: another department's work, or the check failed. */
export async function HousekeepingLimit({ failed }: { failed: boolean }) {
  const t = await getTranslations("housekeeping.departmentLimits");
  return (
    <Alert tone={failed ? "danger" : "info"}>{failed ? t("checkFailed") : t("readOnly")}</Alert>
  );
}

/** A managing page opened by someone who does not run the rooms at this property. */
export async function HousekeepingLimitPage({
  title,
  back,
  failed,
}: {
  title: string;
  back: string;
  failed: boolean;
}) {
  const th = await getTranslations("housekeeping");
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader back={{ href: back, label: th("title") }} title={title} />
      <HousekeepingLimit failed={failed} />
    </div>
  );
}
