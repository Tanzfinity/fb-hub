import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Archive } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { RichText } from "@/components/ui/rich-text";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime } from "@/core/time";
import { archiveBriefing } from "@/modules/briefings/actions";
import { BriefingAck } from "@/modules/briefings/components/briefing-ack";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("briefings");
  return { title: t("title") };
}

export default async function BriefingPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/briefings/[briefingId]">) {
  const { orgSlug, briefingId } = await params;
  const { published } = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "briefings");
  if (!uuidSchema.safeParse(briefingId).success) notFound();
  const t = await getTranslations("briefings");
  const slug = ws.organisation.slug;

  const supabase = await createClient();
  const { data: b } = await supabase
    .from("briefings")
    .select("*")
    .eq("id", briefingId)
    .eq("organisation_id", ws.organisation.id)
    .maybeSingle();
  if (!b) notFound();
  const publisher = can(ws, "briefings.publish");
  const [{ data: location }, { data: department }, { data: acks }, people] = await Promise.all([
    b.location_id
      ? supabase.from("locations").select("name").eq("id", b.location_id).maybeSingle()
      : Promise.resolve({ data: null }),
    b.department_id
      ? supabase.from("departments").select("name").eq("id", b.department_id).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase
      .from("briefing_acknowledgements")
      .select("user_id, acknowledged_at")
      .eq("briefing_id", b.id)
      .order("acknowledged_at"),
    listPeople(ws),
  ]);
  const myAck = (acks ?? []).find((a) => a.user_id === ws.user.id);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${slug}/briefings`, label: t("title") }}
        eyebrow={[
          formatDate(b.briefing_date),
          location?.name ?? t("everyProperty"),
          department?.name,
        ]
          .filter(Boolean)
          .join(" · ")}
        title={b.title}
        description={t("byline", {
          name: displayName(people, b.published_by) || t("aManager"),
          time: formatDateTime(b.published_at),
        })}
      />
      {published ? <Alert tone="success">{t("published")}</Alert> : null}
      {b.archived_at ? <Alert tone="info">{t("archivedNotice")}</Alert> : null}

      <Card>
        <CardContent className="pt-6">
          <RichText text={b.body} />
        </CardContent>
      </Card>

      {b.requires_ack && !b.archived_at && b.published_by !== ws.user.id ? (
        <BriefingAck
          orgSlug={slug}
          briefingId={b.id}
          acknowledgedAt={myAck?.acknowledged_at ?? null}
        />
      ) : null}

      {publisher ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("readBy", { count: (acks ?? []).length })}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {acks?.length ? (
              <ul className="flex flex-col gap-1 text-sm">
                {acks.map((a) => (
                  <li key={a.user_id} className="flex justify-between gap-3">
                    <span className="font-medium">{displayName(people, a.user_id)}</span>
                    <span className="text-muted-foreground">
                      {formatDateTime(a.acknowledged_at)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground text-sm">{t("noReadsYet")}</p>
            )}
            {!b.archived_at ? (
              <ActionForm action={archiveBriefing}>
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="briefingId" value={b.id} />
                <SubmitButton variant="secondary" size="sm" className="self-start">
                  <Archive aria-hidden />
                  {t("archive")}
                </SubmitButton>
              </ActionForm>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
