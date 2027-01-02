import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { Alert } from "@/components/ui/feedback";
import { cn } from "@/lib/utils";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { displayName, listPeopleEver } from "@/core/people";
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

const ITEM_LINK =
  "text-accent-text inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline";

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
  const { data: h } = await loaded(
    supabase
      .from("handovers")
      .select("*")
      .eq("id", handoverId)
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle(),
  );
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
    loaded(supabase.from("locations").select("name").eq("id", h.location_id).maybeSingle()),
    loaded(
      h.department_id
        ? supabase.from("departments").select("name").eq("id", h.department_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ),
    listPeopleEver(ws),
    // Repair jobs already raised from this handover's notes.
    loaded(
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
    ),
  ]);
  // Whoever can read the handover can't always see the task made from it: no link to a page they can't open.
  const made = (items ?? []).flatMap((i) => (i.converted_task_id ? [i.converted_task_id] : []));
  const { data: tasks } = await loaded(
    made.length && ws.enabledModules.has("tasks")
      ? supabase.from("tasks").select("id").in("id", made)
      : Promise.resolve({ data: null }),
  );
  const openable = new Set((tasks ?? []).map((t) => t.id));
  const jobFor = new Map((jobs ?? []).map((j) => [j.source_id, j.id]));

  const canAck =
    can(ws, "handovers.acknowledge") && !h.acknowledged_at && h.author_id !== ws.user.id;
  const canWork = can(ws, "handovers.write") || can(ws, "handovers.acknowledge");
  const tasksOn = ws.enabledModules.has("tasks");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${slug}/handovers`, label: t("title") }}
        title={h.shift_label}
        eyebrow={[
          location?.name,
          department?.name,
          t("byline", {
            name: displayName(people, h.author_id),
            time: formatDateTime(h.submitted_at),
          }),
        ]
          .filter(Boolean)
          .join(" · ")}
      />
      {created ? <Alert tone="success">{t("submitted")}</Alert> : null}

      {h.notes ? (
        <TintBox heading="h2" title={t("form.notes")} tone="peach">
          {/* Reading view: 16px text, lines no longer than 70 characters. */}
          <BoxBody>
            <p className="max-w-[70ch] text-base leading-7 whitespace-pre-wrap">{h.notes}</p>
          </BoxBody>
        </TintBox>
      ) : null}

      <TintBox
        heading="h2"
        title={t("form.itemsTitle")}
        count={itemsError ? undefined : (items?.length ?? 0)}
        tone="mauve"
      >
        {/* A failed read never says "No issues". */}
        {itemsError ? (
          <BoxBody>
            <Alert tone="danger">{t("itemsError")}</Alert>
          </BoxBody>
        ) : !items?.length ? (
          <p className="border-border text-muted-foreground border-t px-5 py-3">{t("noItems")}</p>
        ) : (
          <ul className="divide-border border-border divide-y border-t">
            {items.map((item) => {
              const resolved = item.status === "resolved";
              return (
                <li key={item.id} className="flex flex-col gap-1 px-5 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 font-semibold break-words">{item.body}</p>
                    <span
                      className={cn(
                        "shrink-0 font-bold",
                        !resolved && item.severity === "urgent" && "text-(--danger-text)",
                      )}
                    >
                      {t(`itemStatus.${item.status}`)}
                    </span>
                  </div>
                  <p className="text-muted-foreground text-sm">
                    {t(`severities.${item.severity}`)} · {t(`kinds.${item.kind}`)}
                  </p>
                  {item.resolved_at ? (
                    <p className="text-muted-foreground text-sm">
                      {t("resolvedBy", {
                        name: displayName(people, item.resolved_by),
                        time: formatDateTime(item.resolved_at),
                      })}
                    </p>
                  ) : null}
                  {canWork ? (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <ActionForm action={setHandoverItemStatus}>
                        <input type="hidden" name="orgSlug" value={slug} />
                        <input type="hidden" name="itemId" value={item.id} />
                        <input
                          type="hidden"
                          name="status"
                          value={item.status === "open" ? "resolved" : "open"}
                        />
                        <SubmitButton variant="secondary" size="sm" className="h-11">
                          {item.status === "open" ? t("resolve") : t("reopen")}
                        </SubmitButton>
                      </ActionForm>
                      {tasksOn && item.status === "open" ? (
                        item.converted_task_id ? (
                          openable.has(item.converted_task_id) ? (
                            <Link
                              href={`/app/${slug}/tasks/${item.converted_task_id}`}
                              className={ITEM_LINK}
                            >
                              {t("viewTask")}
                            </Link>
                          ) : null
                        ) : (
                          <ActionForm action={convertItemToTask}>
                            <input type="hidden" name="orgSlug" value={slug} />
                            <input type="hidden" name="itemId" value={item.id} />
                            <SubmitButton variant="ghost" size="sm" className="h-11">
                              {t("makeTask")}
                            </SubmitButton>
                          </ActionForm>
                        )
                      ) : null}
                      {maintenanceOn && item.kind === "maintenance" ? (
                        jobFor.has(item.id) ? (
                          <Link
                            href={`/app/${slug}/maintenance/${jobFor.get(item.id)}`}
                            className={ITEM_LINK}
                          >
                            {t("viewRepairJob")}
                          </Link>
                        ) : item.status === "open" ? (
                          <Link
                            href={`/app/${slug}/maintenance/new?source=handover&sourceId=${item.id}`}
                            className={ITEM_LINK}
                          >
                            {t("reportAsFault")}
                          </Link>
                        ) : null
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </TintBox>

      <TintBox heading="h2" title={t("ackBox")} tone="cream">
        <BoxBody>
          {h.acknowledged_at ? (
            <p>
              {t("acknowledgedBy", {
                name: displayName(people, h.acknowledged_by),
                time: formatDateTime(h.acknowledged_at),
              })}
            </p>
          ) : canAck ? (
            <ActionForm action={acknowledgeHandover}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="handoverId" value={h.id} />
              <p>
                <strong>{t("ackTitle")}</strong>: {t("ackBody")}
              </p>
              <SubmitButton className="self-start">{t("acknowledge")}</SubmitButton>
            </ActionForm>
          ) : (
            <p className="text-muted-foreground">{t("awaitingAck")}</p>
          )}
        </BoxBody>
      </TintBox>
    </div>
  );
}
