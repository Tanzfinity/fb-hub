import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { ListRow } from "@/components/ui/list-row";
import { ListRows } from "../_hubs/list-rows";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { FnbTabs } from "../_hubs/fnb-tabs";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/server";
import { DepartmentLimit } from "@/components/department-limit";
import { kitchenBoards } from "@/core/kitchen-boards";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatClock, nowMs } from "@/core/time";
import { backEightySix, markEightySix } from "@/modules/fnb/actions";
import { loadEightySix } from "@/modules/fnb/data";
import { AREAS_86, REASONS_86, activeEightySix } from "@/modules/fnb/rules";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("fnb");
  return { title: t("eightySix.title") };
}

/**
 * The 86 board: what is off tonight at the selected property, for kitchen and bar. Everyone with
 * Daily Operations at the property can see it; staff of the kitchen, bar and restaurant with
 * fnb.eighty_six mark items off and back.
 */
export default async function EightySixPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/eighty-six">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "daily_operations");
  const mayEdit = can(ws, "fnb.eighty_six");
  const [t, tc] = await Promise.all([getTranslations("fnb"), getTranslations("common")]);
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/eighty-six`;

  const { current } = await getCurrentProperty(ws);
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("eightySix.title")} description={t("eightySix.description")} />
        <FnbTabs ws={ws} page="/eighty-six" />
        <Alert tone="info">{t("noProperty")}</Alert>
      </div>
    );
  }
  const boards = await kitchenBoards(ws, current.id);
  const canEdit = mayEdit && boards.eightySix;
  const supabase = await createClient();
  const board = await loadEightySix(ws, supabase, current.id);
  const now = new Date(nowMs());
  const active = activeEightySix(board.rows, now);
  const activeIds = new Set(active.map((r) => r.id));
  const earlier = board.rows.filter((r) => !activeIds.has(r.id));

  const adding = canEdit && (await searchParams).new === "item";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("eightySix.title")}
        description={t("eightySix.description")}
        actions={
          canEdit && !adding ? (
            <Button asChild>
              <Link href={`${base}?new=item#new-item`}>{t("eightySix.mark")}</Link>
            </Button>
          ) : undefined
        }
      />
      <FnbTabs ws={ws} page="/eighty-six" />
      {board.failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}
      {!mayEdit ? <Alert tone="info">{t("eightySix.readOnly")}</Alert> : null}
      {mayEdit && !canEdit ? <DepartmentLimit area="eightySix" failed={boards.failed} /> : null}

      {adding ? (
        <TintBox
          heading="h2"
          id="new-item"
          title={t("eightySix.mark")}
          description={t("eightySix.markHint")}
          tone="peach"
          className="scroll-mt-24"
        >
          <BoxBody>
            <ActionForm action={markEightySix}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="locationId" value={current.id} />
              <Field id="e86-name" label={t("eightySix.item")}>
                <Input name="name" required minLength={2} maxLength={120} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field id="e86-area" label={t("eightySix.area")}>
                  <Select name="area" defaultValue="kitchen">
                    {AREAS_86.map((a) => (
                      <option key={a} value={a}>
                        {t(`eightySix.areas.${a}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="e86-reason" label={t("eightySix.reason")}>
                  <Select name="reason" defaultValue="ran_out">
                    {REASONS_86.map((r) => (
                      <option key={r} value={r}>
                        {t(`eightySix.reasons.${r}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Field id="e86-note" label={t("eightySix.note")} optionalLabel={t("optional")}>
                <Input name="note" maxLength={200} />
              </Field>
              <div className="flex flex-wrap gap-2">
                <SubmitButton size="md">{t("eightySix.submit")}</SubmitButton>
                <Button asChild variant="secondary">
                  <Link href={base}>{tc("cancel")}</Link>
                </Button>
              </div>
            </ActionForm>
          </BoxBody>
        </TintBox>
      ) : null}

      <ListRows tone="cream" title={t("eightySix.active")} count={active.length}>
        {active.length === 0 && !board.failed ? (
          <EmptyState title={t("eightySix.noneActive")} />
        ) : null}
        {active.map((r) => (
          <li key={r.id} className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 px-5 py-2">
            <div className="flex min-w-0 flex-1 basis-48 flex-col">
              <p className="font-semibold break-words">{r.name}</p>
              <p className="text-muted-foreground text-sm break-words">
                {[t(`eightySix.areas.${r.area}`), t(`eightySix.reasons.${r.reason}`), r.note]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <span className="font-bold">
              {t("eightySix.since", { time: formatClock(r.marked_at) })}
            </span>
            {canEdit ? (
              <ActionForm action={backEightySix}>
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="entryId" value={r.id} />
                <SubmitButton
                  size="sm"
                  variant="secondary"
                  aria-label={t("eightySix.backLabel", { name: r.name })}
                >
                  {t("eightySix.back")}
                </SubmitButton>
              </ActionForm>
            ) : null}
          </li>
        ))}
      </ListRows>

      <ListRows tone="mauve" title={t("eightySix.history")} count={earlier.length}>
        {earlier.length === 0 && !board.failed ? (
          <EmptyState title={t("eightySix.noHistory")} />
        ) : null}
        {earlier.map((r) => (
          <ListRow
            key={r.id}
            title={r.name}
            fullTitle
            meta={`${t(`eightySix.areas.${r.area}`)} · ${t(`eightySix.reasons.${r.reason}`)}`}
            trailing={
              <span className="shrink-0 text-sm font-bold">
                {r.back_at
                  ? t("eightySix.backAt", { time: formatClock(r.back_at) })
                  : t("eightySix.expired")}
              </span>
            }
          />
        ))}
      </ListRows>
    </div>
  );
}
