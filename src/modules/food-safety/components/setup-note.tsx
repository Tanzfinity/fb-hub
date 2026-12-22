import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import type { SetupAccess } from "../setup";

/** Says why the set-up controls are not here: they are the kitchen's, or the check failed. */
export async function SetupNote({
  access,
  about = "setup",
}: {
  access: SetupAccess;
  about?: "setup" | "suppliers";
}) {
  if (!access.note) return null;
  const t = await getTranslations("foodSafety.setup");
  return access.note === "failed" ? (
    <Alert tone="danger">{t("checkFailed")}</Alert>
  ) : (
    <Alert tone="info">{t(about === "suppliers" ? "suppliersOnly" : "kitchenOnly")}</Alert>
  );
}
