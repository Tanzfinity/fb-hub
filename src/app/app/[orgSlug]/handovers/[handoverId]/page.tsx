import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CheckCircle2, ListPlus, RotateCcw, Wrench } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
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
  const [{ data: items }, { data: location }, { data: department }, people, { data: jobs }] =
    await Promise.all([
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
          <CardHeader>
            <CardTitle>{t("form.notes")}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="whitespace-pre-wrap">{h.notes}</p>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("form.itemsTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          {!items?.length ? (
            <p className="text-muted-foreground text-sm">{t("noItems")}</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {items.map((item) => (
                <li key={item.id} className="border-border rounded-md border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={SEVERITY_TONE[item.severity as keyof typeof SEVERITY_TONE]}>
                      {t(`kinds.${item.kind}`)}
                    </Badge>
                    {item.severity !== "normal" ? (
                      <Badge tone={SEVERITY_TONE[item.severity as keyof typeof SEVERITY_TONE]}>
                        {t(`severities.${item.severity}`)}
                      </Badge>
                    ) : null}
                    <Badge tone={item.status === "resolved" ? "success" : "neutral"}>
                      {t(`itemStatus.${item.status}`)}
                    </Badge>
                  </div>
                  <p className="mt-2">{item.body}</p>
                  {item.resolved_at ? (
                    <p className="text-muted-foreground mt-1 text-xs">
                      {t("resolvedBy", {
                        name: displayName(people, item.resolved_by),
                        time: formatDateTime(item.resolved_at),
                      })}
                    </p>
                  ) : null}
                  {canWork ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <ActionForm action={setHandoverItemStatus}>
                        <input type="hidden" name="orgSlug" value={slug} />
                        <input type="hidden" name="itemId" value={item.id} />
                        <input
                          type="hidden"
                          name="status"
                          value={item.status === "open" ? "resolved" : "open"}
                        />
                        <SubmitButton variant="secondary" size="sm">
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
                            className="text-primary self-center text-sm font-semibold hover:underline"
                          >
                            {t("viewTask")}
                          </Link>
                        ) : (
                          <ActionForm action={convertItemToTask}>
                            <input type="hidden" name="orgSlug" value={slug} />
                            <input type="hidden" name="itemId" value={item.id} />
                            <SubmitButton variant="ghost" size="sm">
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
                            className="text-primary self-center text-sm font-semibold hover:underline"
                          >
                            {t("viewRepairJob")}
                          </Link>
                        ) : item.status === "open" ? (
                          <Link
                            href={`/app/${slug}/maintenance/new?source=handover&sourceId=${item.id}`}
                            className="text-primary inline-flex items-center gap-1.5 self-center text-sm font-semibold hover:underline"
                          >
                            <Wrench className="size-4" aria-hidden />
                            {t("reportAsFault")}
                          </Link>
                        ) : null
                      ) : null}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
