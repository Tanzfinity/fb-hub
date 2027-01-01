import { propertyLimits } from "@/core/property-limits";
import { workspaceAt } from "@/core/department-limits";
import { DepartmentLimit } from "@/components/department-limit";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { ListRows } from "../../_hubs/list-rows";
import { BoxBody, OpenRow } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/server";
import { displayName, listFormerPeople, listPeople, listTeam } from "@/core/people";
import { FnbTabs } from "../../_hubs/fnb-tabs";
import { ForbiddenError } from "@/core/permissions";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import {
  formatDateTime,
  isoToLondonLocal,
  londonLocalToIso,
  londonToday,
  nowMs,
} from "@/core/time";
import { PreviousNext } from "@/components/ui/previous-next";
import { loaded } from "@/lib/supabase/loaded";
import { addMonths, formatMonth } from "@/modules/finance/months";
import {
  addRefusalNote,
  recordRefusal,
  reviewRefusal,
  setRefusalTextMonths,
} from "@/modules/fnb/actions";
import { loadRefusals } from "@/modules/fnb/data";
import {
  ID_TYPES,
  REFUSAL_AREAS,
  REFUSAL_PRODUCTS,
  REFUSAL_REASONS,
  REFUSAL_TEXT_MONTHS,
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
  const [t, tc] = await Promise.all([getTranslations("fnb"), getTranslations("common")]);
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/bar/refusals`;
  const adding = sp.new === "refusal";

  const { current } = await getCurrentProperty(ws);
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("refusals.title")} description={t("refusals.description")} />
        <FnbTabs ws={ws} page="/bar/refusals" />
        <Alert tone="info">{t("noProperty")}</Alert>
      </div>
    );
  }
  // The full log is for the bar, the restaurant and whole-property people; everyone sees their own.
  const limits = await propertyLimits(ws);
  const { ws: here, limited } = workspaceAt(ws, limits, current.id);
  const view = can(here, "fnb.refusals_view");
  const now = nowMs();
  // The last 30 days, or one month: back to the first refusal ever recorded.
  const thisMonth = `${londonToday().slice(0, 7)}-01`;
  const asked =
    typeof sp.month === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(sp.month)
      ? `${sp.month}-01`
      : null;
  const month = asked && asked <= thisMonth ? asked : null;
  const start = (m: string) => londonLocalToIso(`${m}T00:00`)!;
  const since = month ? start(month) : new Date(now - 30 * 24 * 60 * 60_000).toISOString();
  const first = `${isoToLondonLocal(ws.organisation.created_at).slice(0, 7)}-01`;
  const before = addMonths(month ?? thisMonth, month ? -1 : 0);
  const monthHref = (m: string) => `${base}?month=${m.slice(0, 7)}`;
  const supabase = await createClient();
  const [log, active, team, former, setting] = await Promise.all([
    loadRefusals(ws, supabase, current.id, since, month ? start(addMonths(month, 1)) : undefined),
    listPeople(ws),
    listTeam(ws),
    month ? listFormerPeople(ws) : [],
    loaded(
      supabase
        .from("organisations")
        .select("refusal_text_months")
        .eq("id", ws.organisation.id)
        .single(),
    ),
  ]);
  const people = [...active, ...former];
  const textMonths = setting.data?.refusal_text_months ?? 12;
  // The one a link names comes first, so it is never behind "Show more".
  const rows = [...log.rows].sort(
    (a, b) => Number(b.id === sp.refusal) - Number(a.id === sp.refusal),
  );
  const nowLocal = isoToLondonLocal(new Date(now).toISOString()).slice(0, 16);
  const hidden = (name: string, value: string) => <input type="hidden" name={name} value={value} />;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("refusals.title")}
        description={t("refusals.description")}
        actions={
          <>
            {view ? (
              <Button asChild variant="secondary">
                <a href={`${base}/export?location=${current.id}`} download>
                  {t("refusals.download")}
                </a>
              </Button>
            ) : null}
            {adding ? null : (
              <Button asChild>
                <Link href={`${base}?new=refusal#new-refusal`}>{t("refusals.record")}</Link>
              </Button>
            )}
          </>
        }
      />
      <FnbTabs ws={ws} page="/bar/refusals" />
      {log.failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}
      {limited("refusals") ? <DepartmentLimit area="refusals" failed={limits.failed} /> : null}

      {adding ? (
        <TintBox
          heading="h2"
          id="new-refusal"
          title={t("refusals.record")}
          tone="peach"
          className="scroll-mt-24"
        >
          <BoxBody>
            <ActionForm action={recordRefusal} className="max-w-3xl">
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
              <div className="flex flex-wrap gap-2">
                <SubmitButton size="md">{t("refusals.submit")}</SubmitButton>
                <Button asChild variant="secondary">
                  <Link href={base}>{tc("cancel")}</Link>
                </Button>
              </div>
            </ActionForm>
          </BoxBody>
        </TintBox>
      ) : null}

      <PreviousNext
        className="self-start"
        previous={
          before >= first ? { href: monthHref(before), label: t("refusals.monthBefore") } : null
        }
        next={
          month
            ? {
                href: month < thisMonth ? monthHref(addMonths(month, 1)) : base,
                label: t("refusals.monthAfter"),
              }
            : null
        }
      />
      <ListRows
        tone="mauve"
        title={
          month
            ? t(view ? "refusals.listMonth" : "refusals.listOwnMonth", {
                month: formatMonth(month),
              })
            : t(view ? "refusals.list" : "refusals.listOwn")
        }
        count={log.rows.length}
        description={t("refusals.retention", { months: textMonths })}
      >
        {!log.failed && log.rows.length === 0 ? (
          <EmptyState title={t(month ? "refusals.noneMonth" : "refusals.none")} />
        ) : null}
        {rows.map((r) => {
          const notes = log.notes.filter((n) => n.refusal_id === r.id);
          const witness = memberName([...team, ...former], r.witness_id);
          const canNote = view || r.recorded_by === ws.user.id;
          return (
            <OpenRow
              key={r.id}
              id={`refusal-${r.id}`}
              open={sp.refusal === r.id}
              title={`${t(`refusals.reasons.${r.reason}`)} · ${t(`refusals.products.${r.product}`)}`}
              meta={[
                formatDateTime(r.occurred_at),
                t(`refusals.areas.${r.area}`),
                r.id_type_seen ? t(`refusals.idTypes.${r.id_type_seen}`) : t("refusals.noId"),
                r.description,
              ]
                .filter(Boolean)
                .join(" · ")}
              word={r.reviewed_at ? t("refusals.reviewed") : t("refusals.toReview")}
            >
              <div className="flex flex-col gap-4">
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
                      {t("refusals.review")}
                    </SubmitButton>
                  </ActionForm>
                ) : null}
                {canNote ? (
                  <ActionForm action={addRefusalNote} className="max-w-3xl">
                    {hidden("orgSlug", slug)}
                    {hidden("refusalId", r.id)}
                    <Field id={`note-${r.id}`} label={t("refusals.noteLabel")}>
                      <Textarea name="body" required maxLength={500} rows={2} />
                    </Field>
                    <SubmitButton size="sm" variant="secondary" className="self-start">
                      {t("refusals.saveNote")}
                    </SubmitButton>
                  </ActionForm>
                ) : null}
              </div>
            </OpenRow>
          );
        })}
      </ListRows>

      {can(ws, "org.manage") ? (
        <TintBox heading="h2" title={t("refusals.keep.title")} tone="peach">
          <BoxBody>
            {/* Keyed on the saved value so the select shows it after the form resets. */}
            <ActionForm key={textMonths} action={setRefusalTextMonths} className="max-w-3xl">
              {hidden("orgSlug", slug)}
              <Field id="ref-keep" label={t("refusals.keep.label")} hint={t("refusals.keep.hint")}>
                <Select name="months" defaultValue={String(textMonths)}>
                  {REFUSAL_TEXT_MONTHS.map((m) => (
                    <option key={m} value={m}>
                      {t("refusals.keep.months", { months: m })}
                    </option>
                  ))}
                </Select>
              </Field>
              <SubmitButton size="md" variant="secondary" className="self-start">
                {t("refusals.keep.save")}
              </SubmitButton>
            </ActionForm>
          </BoxBody>
        </TintBox>
      ) : null}
    </div>
  );
}
