import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Archive, CheckCircle2, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { AiLabel } from "@/components/assistant/ai-label";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { Alert } from "@/components/ui/feedback";
import { RichText } from "@/components/ui/rich-text";
import { SectionHeading } from "@/components/ui/section-heading";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, formatLongDate } from "@/core/time";
import { gates } from "../../_dashboard/gates";
import { coversWholeProperty } from "@/modules/rota/scope";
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
  const tAssistant = await getTranslations("assistant");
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
  // Archiving follows the department rule: a whole-property briefing needs someone who covers it.
  const mayArchive =
    publisher &&
    (b.location_id === null
      ? ws.permissions.has("locations.access_all") ||
        ws.permissions.has("departments.access_all") ||
        ws.wholePropertyLocationIds.size > 0
      : coversWholeProperty(ws, b.location_id) ||
        (b.department_id !== null && ws.departmentIds.has(b.department_id)));
  const [{ data: location }, { data: department }, { data: acks, error: acksError }, people] =
    await Promise.all([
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
  // The same rule as the Copilot's menu item; the Copilot page checks it again.
  const copilot = gates.copilot(ws);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        kicker={formatLongDate(new Date())}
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
        {/* Reading view: 16px text, lines no longer than 70 characters. */}
        <CardContent className="max-w-[70ch] pt-6 text-base leading-7">
          <RichText text={b.body} />
        </CardContent>
      </Card>

      {copilot ? (
        <Button variant="assistant" asChild className="self-start">
          <Link
            href={`/app/${slug}/assistant/copilot?q=${encodeURIComponent(
              t("askQuestion", { title: b.title }),
            )}`}
          >
            <Sparkles className="size-4!" aria-hidden />
            {t("askAssistant")}
            <AiLabel label={tAssistant("aiLabel")} />
          </Link>
        </Button>
      ) : null}

      {b.requires_ack && !b.archived_at && b.published_by !== ws.user.id ? (
        <BriefingAck
          orgSlug={slug}
          briefingId={b.id}
          acknowledgedAt={myAck?.acknowledged_at ?? null}
        />
      ) : null}

      {publisher ? (
        <section aria-labelledby="read-by" className="flex flex-col gap-3">
          {/* A failed read never says "Read by 0 people". */}
          <SectionHeading
            id="read-by"
            icon={CheckCircle2}
            title={acksError ? t("readByTitle") : t("readBy", { count: (acks ?? []).length })}
          />
          {acksError ? (
            <Alert tone="danger">{t("readByError")}</Alert>
          ) : acks?.length ? (
            <ListRows>
              {acks.map((a) => (
                <ListRow
                  key={a.user_id}
                  icon={CheckCircle2}
                  title={displayName(people, a.user_id)}
                  meta={formatDateTime(a.acknowledged_at)}
                />
              ))}
            </ListRows>
          ) : (
            <p className="text-muted-foreground text-sm">{t("noReadsYet")}</p>
          )}
          {!b.archived_at && mayArchive ? (
            <ActionForm action={archiveBriefing}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="briefingId" value={b.id} />
              <SubmitButton variant="secondary" size="sm" className="h-11 self-start sm:h-9">
                <Archive aria-hidden />
                {t("archive")}
              </SubmitButton>
            </ActionForm>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
