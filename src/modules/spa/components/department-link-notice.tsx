import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import type { DepartmentLinkState } from "../department-link";

/** Asks whoever sets the spa up to choose its department: until then the database keeps most people out. */
export async function DepartmentLinkNotice({ state }: { state: DepartmentLinkState }) {
  if (state === "linked") return null;
  const t = await getTranslations("spa.departmentLink");
  return (
    <Alert tone="warning" title={t(state === "unset" ? "unsetTitle" : "archivedTitle")}>
      {t(state === "unset" ? "unsetBody" : "archivedBody")}
    </Alert>
  );
}

/** Who the choice lets in, and how to let in someone from another department. */
export async function DepartmentLinkHelp() {
  const t = await getTranslations("spa.departmentLink");
  return <p className="text-muted-foreground mt-4 text-sm">{t("help")}</p>;
}
