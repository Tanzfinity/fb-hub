import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";

export async function TwoStepNeeded({ path }: { path: string }) {
  const t = await getTranslations("platformAdmin.demos");
  return (
    <Alert tone="warning" live={false} title={t("twoStepTitle")}>
      {t("twoStepBody")}{" "}
      <Link
        href={`/account/security?next=${encodeURIComponent(path)}`}
        className="font-semibold underline underline-offset-2"
      >
        {t("twoStepLink")}
      </Link>
    </Alert>
  );
}
