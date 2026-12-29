import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";

export type LoadProblemPart = "photo" | "part" | "weekFigures" | "handovers" | "departments";

/** Says that one part of a page could not be loaded, where it would otherwise look empty. */
export async function LoadProblem({ part }: { part: LoadProblemPart }) {
  const t = await getTranslations("loadProblem");
  return <Alert tone="warning">{t(part)}</Alert>;
}
