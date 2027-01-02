import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";

export type LimitMessage =
  | "stock"
  | "maintenance"
  | "refusals"
  | "licences"
  | "checklists"
  | "checklistDepartment"
  | "prep"
  | "eightySix"
  | "clocking"
  | "takings"
  | "report";

/** Says why something is not here: it is another department's work, or the check failed. */
export async function DepartmentLimit({ area, failed }: { area: LimitMessage; failed: boolean }) {
  const t = await getTranslations("departmentLimits");
  return <Alert tone={failed ? "danger" : "info"}>{t(failed ? "checkFailed" : area)}</Alert>;
}

/** A page opened by someone whose department does not do this work here. */
export async function DepartmentLimitPage({
  title,
  back,
  area,
  failed,
  children,
}: {
  title: string;
  back?: { href: string; label: string };
  area: LimitMessage;
  failed: boolean;
  /** What they can still read here. */
  children?: React.ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader back={back} title={title} />
      <DepartmentLimit area={area} failed={failed} />
      {children}
    </div>
  );
}
