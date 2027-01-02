import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { Alert } from "@/components/ui/feedback";
import { RichText } from "@/components/ui/rich-text";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { displayName, listPeopleEver } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime } from "@/core/time";
import { gates } from "../../_dashboard/gates";
import { coversWholeProperty } from "@/modules/rota/scope";
import { archiveBriefing } from "@/modules/briefings/actions";
import {
  BriefingAnswers,
  type BriefingReplies,
} from "@/modules/briefings/components/briefing-replies";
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
  const { data: b } = await loaded(
    supabase
      .from("briefings")
      .select("*")
      .eq("id", briefingId)
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle(),
  );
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
  const [
    { data: location },
    { data: department },
    { data: acks, error: acksError },
    people,
    answers,
  ] = await Promise.all([
    loaded(
      b.location_id
        ? supabase.from("locations").select("name").eq("id", b.location_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ),
    loaded(
      b.department_id
        ? supabase.from("departments").select("name").eq("id", b.department_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ),
    supabase
      .from("briefing_acknowledgements")
      .select("user_id, acknowledged_at")
      .eq("briefing_id", b.id)
      .order("acknowledged_at"),
    listPeopleEver(ws),
    loaded(
      b.allow_replies
        ? supabase.rpc("briefing_replies", { p_briefing: b.id })
        : Promise.resolve({ data: null }),
    ),
  ]);
  const myAck = (acks ?? []).find((a) => a.user_id === ws.user.id);
  // The same rule as the Copilot's menu item; the Copilot page checks it again.
  const copilot = gates.copilot(ws);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${slug}/briefings`, label: t("title") }}
        title={b.title}
        eyebrow={[
          formatDate(b.briefing_date),
          location?.name ?? t("everyProperty"),
          department?.name,
          t("byline", {
            name: displayName(people, b.published_by) || t("aManager"),
            time: formatDateTime(b.published_at),
          }),
        ]
          .filter(Boolean)
          .join(" · ")}
      />
      {published ? <Alert tone="success">{t("published")}</Alert> : null}
      {b.archived_at ? <Alert tone="info">{t("archivedNotice")}</Alert> : null}

      <section
        data-raised="plain"
        className="border-border bg-surface rounded-(--radius-box) border"
      >
        {/* Reading view: 16px text, lines no longer than 70 characters. */}
        <div className="max-w-[70ch] px-5 py-4 text-base leading-7">
          <RichText text={b.body} />
        </div>
        {b.requires_ack && !b.archived_at && b.published_by !== ws.user.id ? (
          <BoxBody>
            <BriefingAck
              orgSlug={slug}
              briefingId={b.id}
              acknowledgedAt={myAck?.acknowledged_at ?? null}
            />
          </BoxBody>
        ) : null}
      </section>

      {answers.data ? (
        <BriefingAnswers
          slug={slug}
          briefingId={b.id}
          replies={answers.data as unknown as BriefingReplies}
          publisher={displayName(people, b.published_by) || t("aManager")}
        />
      ) : null}

      {copilot ? (
        <Button variant="secondary" asChild className="self-start">
          <Link
            href={`/app/${slug}/assistant/copilot?q=${encodeURIComponent(
              t("askQuestion", { title: b.title }),
            )}`}
          >
            {t("askAssistant")}
          </Link>
        </Button>
      ) : null}

      {publisher ? (
        <>
          {/* A failed read never says "Read by 0 people". */}
          {acksError ? (
            <Alert tone="danger">{t("readByError")}</Alert>
          ) : acks?.length ? (
            <ListRows title={t("readBy", { count: acks.length })}>
              {acks.map((a) => (
                <ListRow
                  key={a.user_id}
                  title={displayName(people, a.user_id)}
                  meta={formatDateTime(a.acknowledged_at)}
                />
              ))}
            </ListRows>
          ) : (
            <TintBox
              heading="h2"
              title={t("readByTitle")}
              tone="peach"
              description={t("noReadsYet")}
            />
          )}
          {!b.archived_at && mayArchive ? (
            <ActionForm action={archiveBriefing}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="briefingId" value={b.id} />
              <SubmitButton variant="secondary" className="self-start">
                {t("archive")}
              </SubmitButton>
            </ActionForm>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
