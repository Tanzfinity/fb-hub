import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { listTeam } from "@/core/people";
import { can, type Workspace } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { formatDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import type { CheckMethod } from "../documents/constants";
import { checkDue, type OverviewDocument } from "../documents/overview";
import { StaffDocumentActions, StaffDocumentUpload } from "./staff-document-controls";

type StaffDocument = OverviewDocument & {
  title: string;
  mime: string;
  uploaded_by_name: string | null;
  check_method: CheckMethod | null;
  checked_by_name: string | null;
};

/**
 * Right-to-work copies, contracts and other HR documents on a person's profile. The person sees
 * their own; HR managers (hr.view) see and manage everyone's after two-step sign-in. The database
 * enforces and logs the same rules.
 */
export async function StaffDocuments({
  ws,
  membershipId,
}: {
  ws: Workspace;
  membershipId: string;
}) {
  if (!ws.enabledModules.has("hr_pay")) return null;
  const self = membershipId === ws.membershipId;
  const hr = can(ws, "hr.view");
  if (!self && !hr) return null;
  const t = await getTranslations("hr.documents");
  const slug = ws.organisation.slug;
  const verified = twoStepOk(ws);
  const manage = hr && verified;
  // The HR details card above already asks for two-step sign-in.
  if (!self && !verified) return null;

  const supabase = await createClient();
  const [{ data, error }, team] = await Promise.all([
    supabase.rpc("hr_documents_list", { p_membership: membershipId }),
    manage ? listTeam(ws) : [],
  ]);
  if (error) {
    // A failed read is said: "nothing here" would look like a missing right-to-work check.
    const tl = await getTranslations("departmentLimits");
    return <Alert tone="danger">{tl("loadFailed")}</Alert>;
  }
  const docs = (data ?? []) as StaffDocument[];
  const today = londonToday();

  return (
    <Card id="documents" className="scroll-mt-24">
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{self && !manage ? t("selfHint") : t("hrHint")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {docs.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("empty")}</p>
        ) : (
          <ul className="divide-border flex flex-col divide-y" data-testid="staff-documents">
            {docs.map((d) => (
              <li
                key={d.id}
                className="flex flex-col gap-2 py-2 first:pt-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold break-words">{d.title}</span>
                    {checkDue(d, docs, today) ? (
                      <Badge tone="warning">{t("checkDue")}</Badge>
                    ) : null}
                  </div>
                  <p className="text-muted-foreground text-sm">
                    {t(`kinds.${d.kind}`)} ·{" "}
                    {d.uploaded_by_name
                      ? t("uploadedBy", {
                          date: formatDate(d.uploaded_at),
                          name: d.uploaded_by_name,
                        })
                      : t("uploadedOn", { date: formatDate(d.uploaded_at) })}
                    {d.check_again_on
                      ? ` · ${t("checkAgain", { date: formatDate(d.check_again_on) })}`
                      : ""}
                  </p>
                  {d.kind === "right_to_work" ? (
                    <p className="text-muted-foreground text-sm">
                      {d.checked_on && d.check_method
                        ? t("check.line", {
                            date: formatDate(d.checked_on),
                            method: t(`check.methods.${d.check_method}`),
                            name: d.checked_by_name ?? "—",
                          })
                        : t("check.notRecorded")}
                    </p>
                  ) : null}
                </div>
                <StaffDocumentActions
                  orgSlug={slug}
                  documentId={d.id}
                  title={d.title}
                  canRemove={manage}
                />
              </li>
            ))}
          </ul>
        )}
        {manage ? (
          <StaffDocumentUpload
            orgSlug={slug}
            orgId={ws.organisation.id}
            membershipId={membershipId}
            checkers={team
              .map((m) => ({ id: m.membershipId, name: m.name }))
              .sort((a, b) => a.name.localeCompare(b.name, "en-GB"))}
            me={ws.membershipId}
            today={today}
          />
        ) : null}
        <p className="text-muted-foreground text-sm">{t("retention")}</p>
      </CardContent>
    </Card>
  );
}
