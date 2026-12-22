import { propertyLimits } from "@/core/property-limits";
import { workspaceAt } from "@/core/department-limits";
import { DepartmentLimit } from "@/components/department-limit";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Download, ShieldCheck, ShieldX } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { SectionHeading } from "@/components/ui/section-heading";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople, listTeam } from "@/core/people";
import { ForbiddenError } from "@/core/permissions";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime, formatLongDate, isoToLondonLocal, nowMs } from "@/core/time";
import { addRefusalNote, recordRefusal, reviewRefusal } from "@/modules/fnb/actions";
import { loadRefusals } from "@/modules/fnb/data";
import {
  ID_TYPES,
  REFUSAL_AREAS,
  REFUSAL_PRODUCTS,
  REFUSAL_REASONS,
  memberName,
} from "@/modules/fnb/rules";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("fnb");
  return { title: t("refusals.title") };
}

/**
 * The refusals log (Challenge 25 due diligence). Staff record refusals from a phone and see their
 * own; managers see everyone's, review them, add notes and download the log. No names or photos.
 */
export default async function RefusalsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/bar/refusals">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "daily_operations");
  const holdsView = can(ws, "fnb.refusals_view");
  const record = can(ws, "fnb.refusals_record");
  if (!holdsView && !record) throw new ForbiddenError("fnb.refusals_record");
  const t = await getTranslations("fnb");
  const slug = ws.organisation.slug;

  const { current } = await getCurrentProperty(ws);
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("refusals.title")} description={t("refusals.description")} />
        <Alert tone="info">{t("noProperty")}</Alert>
      </div>
    );
  }
  // The full log is for the bar, the restaurant and whole-property people; everyone sees their own.
  const limits = await propertyLimits(ws);
  const { ws: here, limited } = workspaceAt(ws, limits, current.id);
  const view = can(here, "fnb.refusals_view");
  const now = nowMs();
  const since = new Date(now - 30 * 24 * 60 * 60_000).toISOString();
  const supabase = await createClient();
  const [log, people, team] = await Promise.all([
    loadRefusals(ws, supabase, current.id, since),
    listPeople(ws),
    listTeam(ws),
  ]);
  const nowLocal = isoToLondonLocal(new Date(now).toISOString()).slice(0, 16);
  const hidden = (name: string, value: string) => <input type="hidden" name={name} value={value} />;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={`${formatLongDate(new Date())} · ${current.name}`}
        title={t("refusals.title")}
        description={t("refusals.description")}
        actions={
          view ? (
            <Button asChild variant="secondary">
              <a href={`/app/${slug}/bar/refusals/export?location=${current.id}`} download>
                <Download aria-hidden />
                {t("refusals.download")}
              </a>
            </Button>
          ) : undefined
        }
      />
      {log.failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}
      {limited("refusals") ? <DepartmentLimit area="refusals" failed={limits.failed} /> : null}

      <div className="grid gap-6 lg:grid-cols-[1fr_2fr]">
        <Card className="self-start">
          <CardContent className="pt-6">
            <h2 className="mb-4 text-base font-bold">{t("refusals.record")}</h2>
            <ActionForm action={recordRefusal}>
              {hidden("orgSlug", slug)}
              {hidden("locationId", current.id)}
              <Field id="ref-when" label={t("refusals.when")}>
                <Input name="occurredAt" type="datetime-local" required defaultValue={nowLocal} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field id="ref-area" label={t("refusals.area")}>
                  <Select name="area" defaultValue="bar">
                    {REFUSAL_AREAS.map((a) => (
                      <option key={a} value={a}>
                        {t(`refusals.areas.${a}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="ref-product" label={t("refusals.product")}>
                  <Select name="product" defaultValue="alcohol">
                    {REFUSAL_PRODUCTS.map((p) => (
                      <option key={p} value={p}>
                        {t(`refusals.products.${p}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Field id="ref-reason" label={t("refusals.reason")}>
                <Select name="reason" defaultValue="no_id">
                  {REFUSAL_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {t(`refusals.reasons.${r}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id="ref-id" label={t("refusals.idType")} optionalLabel={t("optional")}>
                <Select name="idType" defaultValue="">
                  <option value="">{t("refusals.noId")}</option>
                  {ID_TYPES.map((i) => (
                    <option key={i} value={i}>
                      {t(`refusals.idTypes.${i}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                id="ref-desc"
                label={t("refusals.describe")}
                hint={t("refusals.describeHint")}
                optionalLabel={t("optional")}
              >
                <Input name="description" maxLength={200} autoComplete="off" />
              </Field>
              <Field id="ref-witness" label={t("refusals.witness")} optionalLabel={t("optional")}>
                <Select name="witnessId" defaultValue="">
                  <option value="">{t("refusals.noWitness")}</option>
                  {team.map((p) => (
                    <option key={p.membershipId} value={p.membershipId}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <SubmitButton size="md" className="self-start">
                {t("refusals.submit")}
              </SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>

        <section aria-labelledby="ref-list" className="flex flex-col gap-3">
          <SectionHeading
            id="ref-list"
            icon={ShieldX}
            title={view ? t("refusals.list") : t("refusals.listOwn")}
            description={t("refusals.retention")}
          />
          {!log.failed && log.rows.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t("refusals.none")}</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {log.rows.map((r) => {
                const notes = log.notes.filter((n) => n.refusal_id === r.id);
                const witness = memberName(team, r.witness_id);
                const canNote = view || r.recorded_by === ws.user.id;
                return (
                  <li
                    key={r.id}
                    id={`refusal-${r.id}`}
                    className={
                      "border-border bg-surface flex scroll-mt-24 flex-col gap-3 rounded-2xl border p-4" +
                      (sp.refusal === r.id ? " ring-accent ring-2" : "")
                    }
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-col gap-1">
                        <p className="font-semibold">
                          {t(`refusals.reasons.${r.reason}`)} ·{" "}
                          {t(`refusals.products.${r.product}`)}
                        </p>
                        <p className="text-muted-foreground text-sm">
                          {formatDateTime(r.occurred_at)} · {t(`refusals.areas.${r.area}`)} ·{" "}
                          {r.id_type_seen
                            ? t(`refusals.idTypes.${r.id_type_seen}`)
                            : t("refusals.noId")}
                        </p>
                      </div>
                      {r.reviewed_at ? (
                        <Badge tone="success">{t("refusals.reviewed")}</Badge>
                      ) : (
                        <Badge tone="warning">{t("refusals.toReview")}</Badge>
                      )}
                    </div>
                    {r.description ? <p className="text-sm">{r.description}</p> : null}
                    <p className="text-muted-foreground text-sm">
                      {t("refusals.recordedBy", {
                        name: displayName(people, r.recorded_by) || "—",
                      })}
                      {witness ? ` · ${t("refusals.witnessedBy", { name: witness })}` : null}
                      {r.reviewed_at
                        ? ` · ${t("refusals.reviewedBy", {
                            name: displayName(people, r.reviewed_by) || "—",
                            when: formatDateTime(r.reviewed_at),
                          })}`
                        : null}
                    </p>
                    {notes.length ? (
                      <div className="flex flex-col gap-1">
                        <h3 className="text-sm font-bold">{t("refusals.notes")}</h3>
                        <ul className="flex flex-col gap-1">
                          {notes.map((n) => (
                            <li key={n.id} className="text-sm">
                              <span className="text-muted-foreground">
                                {displayName(people, n.created_by) || "—"},{" "}
                                {formatDateTime(n.created_at)}:
                              </span>{" "}
                              {n.body}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {view && !r.reviewed_at ? (
                      <ActionForm action={reviewRefusal}>
                        {hidden("orgSlug", slug)}
                        {hidden("refusalId", r.id)}
                        <SubmitButton size="sm" variant="secondary" className="self-start">
                          <ShieldCheck aria-hidden />
                          {t("refusals.review")}
                        </SubmitButton>
                      </ActionForm>
                    ) : null}
                    {canNote ? (
                      <details>
                        <summary className="text-accent-text flex min-h-11 cursor-pointer items-center text-sm font-bold">
                          {t("refusals.addNote")}
                        </summary>
                        <ActionForm action={addRefusalNote} className="mt-2">
                          {hidden("orgSlug", slug)}
                          {hidden("refusalId", r.id)}
                          <Field id={`note-${r.id}`} label={t("refusals.noteLabel")}>
                            <Textarea name="body" required maxLength={500} rows={2} />
                          </Field>
                          <SubmitButton size="sm" className="self-start">
                            {t("refusals.saveNote")}
                          </SubmitButton>
                        </ActionForm>
                      </details>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
