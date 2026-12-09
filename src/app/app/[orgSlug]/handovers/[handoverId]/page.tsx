import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CheckCircle2, CircleAlert, ListPlus, RotateCcw, Wrench } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { LIST_ICON_TONE, ListRows } from "@/components/ui/list-row";
import { SectionHeading } from "@/components/ui/section-heading";
import { cn } from "@/lib/utils";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import {
  acknowledgeHandover,
  convertItemToTask,
  setHandoverItemStatus,
} from "@/modules/handovers/actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("handovers");
  return { title: t("title") };
}

const SEVERITY_TONE = { normal: "neutral", important: "warning", urgent: "danger" } as const;
const META_TONE = {
  normal: "text-muted-foreground",
  important: "text-warning font-semibold",
  urgent: "text-danger font-semibold",
} as const;
/** Item actions: pills, 44px tall on phones. */
const PILL_LINK =
  "bg-surface-muted text-primary hover:bg-tint inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold sm:min-h-9";

export default async function HandoverPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/handovers/[handoverId]">) {
  const { orgSlug, handoverId } = await params;
  const { created } = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "handovers");
  if (!uuidSchema.safeParse(handoverId).success) notFound();
  const t = await getTranslations("handovers");
  const slug = ws.organisation.slug;

  const supabase = await createClient();
  const { data: h } = await supabase
    .from("handovers")
    .select("*")
    .eq("id", handoverId)
    .eq("organisation_id", ws.organisation.id)
    .maybeSingle();
  if (!h) notFound();
  const maintenanceOn = ws.enabledModules.has("maintenance") && can(ws, "maintenance.report");
  const [
    { data: items, error: itemsError },
    { data: location },
    { data: department },
    people,
    { data: jobs },
  ] = await Promise.all([
    supabase.from("handover_items").select("*").eq("handover_id", h.id).order("created_at"),
    supabase.from("locations").select("name").eq("id", h.location_id).maybeSingle(),
    h.department_id
      ? supabase.from("departments").select("name").eq("id", h.department_id).maybeSingle()
      : Promise.resolve({ data: null }),
    listPeople(ws),
    // Repair jobs already raised from this handover's notes.
    maintenanceOn
      ? supabase
          .from("mt_jobs")
          .select("id, source_id")
          .eq("organisation_id", ws.organisation.id)
          .eq("source_type", "handover")
          .eq("location_id", h.location_id)
          .gte("reported_at", h.submitted_at)
          .limit(1000)
      : Promise.resolve({ data: null }),
  ]);
  const jobFor = new Map((jobs ?? []).map((j) => [j.source_id, j.id]));

  const canAck =
    can(ws, "handovers.acknowledge") && !h.acknowledged_at && h.author_id !== ws.user.id;
  const canWork = can(ws, "handovers.write") || can(ws, "handovers.acknowledge");
  const tasksOn = ws.enabledModules.has("tasks");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${slug}/handovers`, label: t("title") }}
        eyebrow={[location?.name, department?.name].filter(Boolean).join(" · ")}
        title={h.shift_label}
        description={t("byline", {
          name: displayName(people, h.author_id),
          time: formatDateTime(h.submitted_at),
        })}
      />
      {created ? <Alert tone="success">{t("submitted")}</Alert> : null}

      {h.acknowledged_at ? (
        <Alert tone="success" title={t("acknowledgedBadge")}>
          {t("acknowledgedBy", {
            name: displayName(people, h.acknowledged_by),
            time: formatDateTime(h.acknowledged_at),
          })}
        </Alert>
      ) : canAck ? (
        <ActionForm action={acknowledgeHandover}>
          <input type="hidden" name="orgSlug" value={slug} />
          <input type="hidden" name="handoverId" value={h.id} />
          <Alert tone="warning" title={t("ackTitle")}>
            {t("ackBody")}
          </Alert>
          <SubmitButton className="self-start">
            <CheckCircle2 aria-hidden />
            {t("acknowledge")}
          </SubmitButton>
        </ActionForm>
      ) : (
        <Alert tone="info">{t("awaitingAck")}</Alert>
      )}

      {h.notes ? (
        <Card>
          <CardContent className="flex flex-col gap-2 pt-6">
            <h2 className="text-lg leading-6 font-semibold tracking-tight">{t("form.notes")}</h2>
            {/* Reading view: 16px text, lines no longer than 70 characters. */}
            <p className="max-w-[70ch] text-base leading-7 whitespace-pre-wrap">{h.notes}</p>
          </CardContent>
        </Card>
      ) : null}

      <section aria-labelledby="items-title" className="flex flex-col gap-3">
        <SectionHeading id="items-title" icon={CircleAlert} title={t("form.itemsTitle")} />
        {/* A failed read never says "No issues". */}
        {itemsError ? (
          <Alert tone="danger">{t("itemsError")}</Alert>
        ) : !items?.length ? (
          <p className="text-muted-foreground text-sm">{t("noItems")}</p>
        ) : (
          <ListRows>
            {items.map((item) => {
              const severity = item.severity as keyof typeof SEVERITY_TONE;
              const resolved = item.status === "resolved";
              // A resolved issue no longer needs anyone: its icon goes quiet.
              const tone = resolved ? "accent" : SEVERITY_TONE[severity];
              return (
                <li key={item.id} className="flex gap-3 px-4 py-3">
                  <span
                    className={cn(
                      "inline-flex size-9 shrink-0 items-center justify-center rounded-full [&_svg]:size-4",
                      LIST_ICON_TONE[tone],
                    )}
                  >
                    {resolved ? <CheckCircle2 aria-hidden /> : <CircleAlert aria-hidden />}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <p className="text-base leading-7 break-words">{item.body}</p>
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
                      <span className={META_TONE[severity]}>{t(`severities.${severity}`)}</span>
                      <span className="text-muted-foreground">· {t(`kinds.${item.kind}`)}</span>
                      <Badge tone={resolved ? "success" : "neutral"}>
                        {t(`itemStatus.${item.status}`)}
                      </Badge>
                    </p>
                    {item.resolved_at ? (
                      <p className="text-muted-foreground text-xs">
                        {t("resolvedBy", {
                          name: displayName(people, item.resolved_by),
                          time: formatDateTime(item.resolved_at),
                        })}
                      </p>
                    ) : null}
                    {canWork ? (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <ActionForm action={setHandoverItemStatus}>
                          <input type="hidden" name="orgSlug" value={slug} />
                          <input type="hidden" name="itemId" value={item.id} />
                          <input
                            type="hidden"
                            name="status"
                            value={item.status === "open" ? "resolved" : "open"}
                          />
                          <SubmitButton variant="secondary" size="sm" className="h-11 sm:h-9">
                            {item.status === "open" ? (
                              <CheckCircle2 aria-hidden />
                            ) : (
                              <RotateCcw aria-hidden />
                            )}
                            {item.status === "open" ? t("resolve") : t("reopen")}
                          </SubmitButton>
                        </ActionForm>
                        {tasksOn && item.status === "open" ? (
                          item.converted_task_id ? (
                            <Link
                              href={`/app/${slug}/tasks/${item.converted_task_id}`}
                              className={PILL_LINK}
                            >
                              {t("viewTask")}
                            </Link>
                          ) : (
                            <ActionForm action={convertItemToTask}>
                              <input type="hidden" name="orgSlug" value={slug} />
                              <input type="hidden" name="itemId" value={item.id} />
                              <SubmitButton variant="ghost" size="sm" className="h-11 sm:h-9">
                                <ListPlus aria-hidden />
                                {t("makeTask")}
                              </SubmitButton>
                            </ActionForm>
                          )
                        ) : null}
                        {maintenanceOn && item.kind === "maintenance" ? (
                          jobFor.has(item.id) ? (
                            <Link
                              href={`/app/${slug}/maintenance/${jobFor.get(item.id)}`}
                              className={PILL_LINK}
                            >
                              {t("viewRepairJob")}
                            </Link>
                          ) : item.status === "open" ? (
                            <Link
                              href={`/app/${slug}/maintenance/new?source=handover&sourceId=${item.id}`}
                              className={PILL_LINK}
                            >
                              <Wrench className="size-4" aria-hidden />
                              {t("reportAsFault")}
                            </Link>
                          ) : null
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ListRows>
        )}
      </section>
    </div>
  );
}
