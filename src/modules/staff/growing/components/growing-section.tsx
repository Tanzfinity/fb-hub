import { getTranslations } from "next-intl/server";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Alert } from "@/components/ui/feedback";
import type { Workspace } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { loadGrowing } from "../data";
import { GrowingPanel } from "./growing-panel";

/** Somebody else's goals and one-to-ones, on their page: two-step sign-in first; the database decides the rest. */
export async function GrowingSection({
  ws,
  person,
  next,
}: {
  ws: Workspace;
  person: string;
  next: string;
}) {
  if (!twoStepOk(ws)) return <MfaRequired next={next} />;
  const growing = await loadGrowing(person);
  if (growing)
    return <GrowingPanel slug={ws.organisation.slug} person={person} growing={growing} />;
  const t = await getTranslations("hr.growing");
  return (
    <Alert tone="info" live={false}>
      {t("notYours")}
    </Alert>
  );
}
