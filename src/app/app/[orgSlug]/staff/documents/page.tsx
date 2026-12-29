import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { WorkforceTabs } from "@/components/app-shell/section-tabs";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { ListRow, ListRows, type RowStatus } from "@/components/ui/list-row";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import {
  documentState,
  needsAttention,
  type DocumentState,
  type OverviewDocument,
} from "@/modules/hr/documents/overview";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.documents.page");
  return { title: t("title") };
}

type Person = {
  membership_id: string;
  name: string;
  employment_type: string | null;
  documents: OverviewDocument[];
};

/**
 * Who has a right-to-work check and a contract on file, what is missing and what is due. Same rule
 * as the documents on a profile: hr.view and two-step sign-in, recorded in the HR access log. No
 * titles and no files here: those are on the person's profile.
 */
export default async function HrDocumentsPage({
  params,
}: PageProps<"/app/[orgSlug]/staff/documents">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  requireModule(ws, "hr_pay");
  if (!can(ws, "hr.view")) notFound();
  const t = await getTranslations("hr.documents.page");
  const slug = ws.organisation.slug;
  const header = (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <WorkforceTabs ws={ws} />
    </>
  );
  if (ws.user.aal !== "aal2") {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <MfaRequired next={`/app/${slug}/staff/documents`} />
      </div>
    );
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("hr_documents_overview", {
    p_org: ws.organisation.id,
  });
  if (error) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Alert tone="danger">{t("failed")}</Alert>
      </div>
    );
  }
  const today = londonToday();
  const people = ((data ?? []) as Person[]).map((p) => {
    const state = documentState(p.documents, today);
    // The agency keeps its own workers' checks and contracts, so nothing is missing here.
    const agency = p.employment_type === "agency";
    return { ...p, agency, state: agency ? { ...state, missing: [] } : state };
  });
  const attention = people.filter((p) => needsAttention(p.state));
  const complete = people.filter((p) => !needsAttention(p.state));

  const statusOf = ({ missing, due }: DocumentState): RowStatus | undefined => {
    if (missing.length === 2) return { label: t("missingBoth"), tone: "danger" };
    if (missing[0] === "right_to_work") return { label: t("missingRtw"), tone: "danger" };
    // A date that is close or past matters more than a contract still to add.
    if (due)
      return due < today
        ? { label: t("overdue", { date: formatDate(due) }), tone: "danger" }
        : { label: t("due", { date: formatDate(due) }), tone: "warning" };
    return missing.length ? { label: t("missingContract"), tone: "warning" } : undefined;
  };
  const metaOf = ({ agency, state }: (typeof people)[number]) => {
    const { rightToWork, contract, others } = state;
    if (agency && !rightToWork && !contract && !others) return t("agency");
    return [
      !rightToWork
        ? agency
          ? null
          : t("rtwNone")
        : rightToWork.checked_on
          ? t("rtwChecked", { date: formatDate(rightToWork.checked_on) })
          : t("rtwNotRecorded"),
      contract
        ? t("contractAdded", { date: formatDate(contract.uploaded_at) })
        : agency
          ? null
          : t("contractNone"),
      others ? t("others", { n: others }) : null,
    ]
      .filter(Boolean)
      .join(" · ");
  };
  const rows = (list: typeof people) =>
    list.map((p) => (
      <ListRow
        key={p.membership_id}
        href={`/app/${slug}/staff/${p.membership_id}?tab=pay#documents`}
        title={p.name}
        meta={metaOf(p)}
        status={statusOf(p.state)}
        fullTitle
        phoneFit
      />
    ));

  return (
    <div className="flex flex-col gap-6">
      {header}
      <Alert tone="info" live={false}>
        {t("note")}
      </Alert>
      {people.length ? (
        <>
          <ListRows
            title={t("attention")}
            count={attention.length}
            description={attention.length ? t("attentionHint") : undefined}
          >
            {attention.length ? rows(attention) : <EmptyState title={t("noneAttention")} />}
          </ListRows>
          {complete.length ? (
            <ListRows title={t("complete")} count={complete.length} tone="mauve">
              {rows(complete)}
            </ListRows>
          ) : null}
        </>
      ) : (
        <EmptyState title={t("empty")} />
      )}
    </div>
  );
}
