import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { can, type Workspace } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import type { StaffDocKind } from "../documents/constants";
import { StaffDocumentActions, StaffDocumentUpload } from "./staff-document-controls";

type StaffDocument = {
  id: string;
  kind: StaffDocKind;
  title: string;
  mime: string;
  check_again_on: string | null;
  uploaded_at: string;
  uploaded_by_name: string | null;
};

/** Days before a "check again" date when the document is shown as due (matches the reminder). */
const DUE_DAYS = 28;

function addDays(isoDate: string, days: number) {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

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
  const verified = ws.user.aal === "aal2";
  const manage = hr && verified;
  if (!self && !verified) {
    return <MfaRequired next={`/app/${slug}/staff/${membershipId}`} title={t("title")} />;
  }

  const supabase = await createClient();
  const { data } = await supabase.rpc("hr_documents_list", { p_membership: membershipId });
  const docs = (data ?? []) as StaffDocument[];
  const dueBy = addDays(londonToday(), DUE_DAYS);

  return (
    <Card>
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
                className="flex flex-col gap-2 py-3 first:pt-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium break-words">{d.title}</span>
                    <Badge>{t(`kinds.${d.kind}`)}</Badge>
                    {d.check_again_on && d.check_again_on <= dueBy ? (
                      <Badge tone="warning">{t("checkDue")}</Badge>
                    ) : null}
                  </div>
                  <p className="text-muted-foreground text-sm">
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
          />
        ) : null}
        <p className="text-muted-foreground text-xs">{t("retention")}</p>
      </CardContent>
    </Card>
  );
}
