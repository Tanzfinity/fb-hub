import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.hiring.mine");
  return { title: t("title") };
}

type Mine = {
  id: string;
  on_date: string;
  at_time: string;
  place: string;
  job: string;
  name: string | null;
  given: boolean;
}[];

/** The interviews this person is asked to. The name shows after two-step sign-in. */
export default async function MyInterviewsPage({
  params,
}: PageProps<"/app/[orgSlug]/me/interviews">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "hr_pay");
  const t = await getTranslations("hr.hiring.mine");
  const base = `/app/${ws.organisation.slug}/me`;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("hr_my_interviews", { p_org: ws.organisation.id });
  const list = (data ?? []) as unknown as Mine;
  return (
    <div className="flex w-full max-w-2xl flex-col gap-5">
      <PageHeader back={{ href: base, label: t("back") }} title={t("title")} />
      {error ? (
        <Alert tone="danger">{t("failed")}</Alert>
      ) : list.length ? (
        <ListRows title={t("list")} count={list.length}>
          {list.map((i) => (
            <ListRow
              key={i.id}
              href={`${base}/interviews/${i.id}`}
              linkProps={{ prefetch: false }}
              title={i.name ? `${i.name}, ${i.job}` : i.job}
              meta={[`${formatDate(i.on_date)}, ${i.at_time}`, i.place].filter(Boolean).join(" · ")}
              status={i.given ? { label: t("given"), tone: "success" } : undefined}
              fullTitle
              phoneFit
            />
          ))}
        </ListRows>
      ) : (
        <EmptyState title={t("none")} body={t("noneHint")} />
      )}
    </div>
  );
}
