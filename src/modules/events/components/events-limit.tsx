import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";

/** Says why the managing controls are not here: another department's work, or the check failed. */
export async function EventsLimit({ failed }: { failed: boolean }) {
  const t = await getTranslations("events.departmentLimits");
  return (
    <Alert tone={failed ? "danger" : "info"}>{failed ? t("checkFailed") : t("readOnly")}</Alert>
  );
}

/** A managing page opened by someone who does not run events at this property. */
export async function EventsLimitPage({
  title,
  back,
  failed,
}: {
  title: string;
  back: string;
  failed: boolean;
}) {
  const te = await getTranslations("events");
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader back={{ href: back, label: te("title") }} title={title} />
      <EventsLimit failed={failed} />
    </div>
  );
}
