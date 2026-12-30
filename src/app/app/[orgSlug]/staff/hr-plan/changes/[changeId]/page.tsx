import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { PageHeader } from "@/components/app-shell/page-header";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Alert, Badge } from "@/components/ui/feedback";
import { ActionRow, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { listTeam } from "@/core/people";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { formatDate, formatDateTime } from "@/core/time";
import { assertLoaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import type { ChangePlan } from "@/modules/hr/changes";
import {
  AddAffectedForm,
  AddPlannerForm,
  ChangeHoldForm,
  ChangeNoteForm,
  ChangeStateButton,
  ChangeStepForm,
  NumbersForm,
  RemoveAffected,
  RemovePlanner,
} from "@/modules/hr/components/change-forms";
import { ConsultationBox } from "@/modules/hr/components/consultation-box";

/** The same words for every plan: the browser keeps page titles in its history. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.plan.titles");
  return { title: t("changes") };
}

/** One plan. Whoever isn't listed on it gets "not found", as for a plan that never was. */
export default async function ChangePage({
  params,
}: PageProps<"/app/[orgSlug]/staff/hr-plan/changes/[changeId]">) {
  const { orgSlug, changeId } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  requireModule(ws, "hr_pay");
  if (!can(ws, "hr.cases")) notFound();
  const [t, titles] = await Promise.all([
    getTranslations("hr.changes"),
    getTranslations("hr.plan.titles"),
  ]);
  const slug = ws.organisation.slug;
  const back = { href: `/app/${slug}/staff/hr-plan/changes`, label: titles("changes") };
  if (!twoStepOk(ws)) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={titles("changes")} />
        <MfaRequired next={back.href} />
      </div>
    );
  }
  if (!z.uuid().safeParse(changeId).success) notFound();
  const supabase = await createClient();
  const [{ data, error }, team] = await Promise.all([
    supabase.rpc("hr_changes_plan", { p_change: changeId }),
    listTeam(ws),
  ]);
  // P0002: not there, or not for this person. Anything else is a failed read and is said.
  if (error && error.code !== "P0002") assertLoaded({ error });
  if (!data) notFound();
  const c = data as unknown as ChangePlan;
  const at = { orgSlug: slug, changeId: c.id };
  const open = c.state === "open";
  const steps = t.raw("steps.names") as Record<string, string>;
  const what = t.raw("log.what") as Record<string, string>;
  const people = new Set(c.people.map((p) => p.user_id));
  const number = (n: number | null) => (n === null ? t("notSet") : String(n));
  const date = (d: string | null) => (d ? formatDate(d) : t("notSet"));
  const redundancy = c.kind === "redundancy";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={back}
        keepBack
        title={c.title ?? t(`kinds.${c.kind}`)}
        eyebrow={[
          c.title ? t(`kinds.${c.kind}`) : null,
          t("openedOn", { date: formatDate(c.opened_on) }),
          c.location ?? t("everywhere"),
        ]
          .filter(Boolean)
          .join(" · ")}
      />
      {open ? null : (
        <Alert tone="info" live={false}>
          {t("isClosed", { date: formatDate(c.closed_on!) })}
        </Alert>
      )}

      <TintBox heading="h2" tone="peach" title={t("numbers.title")}>
        <OpenRows>
          <ActionRow
            title={redundancy ? t("numbers.here") : t("numbers.people")}
            meta={number(c.people_here)}
          />
          {redundancy && c.people_whole !== null ? (
            <ActionRow title={t("numbers.whole")} meta={number(c.people_whole)} />
          ) : null}
          <ActionRow
            title={redundancy ? t("numbers.starts") : t("numbers.talks")}
            meta={date(c.starts_on)}
          />
          <ActionRow
            title={redundancy ? t("numbers.first") : t("numbers.from")}
            meta={date(c.first_on)}
          />
          {open ? (
            <OpenRow title={t("numbers.change")} open={c.people_here === null}>
              <NumbersForm key={c.version} at={at} plan={c} />
            </OpenRow>
          ) : null}
        </OpenRows>
      </TintBox>

      {redundancy ? (
        <ConsultationBox plan={c} />
      ) : (
        <Alert tone="info" live={false}>
          {t("notRedundancy")}
        </Alert>
      )}

      <TintBox heading="h2" tone="peach" title={t("steps.title")} count={t("steps.yours")}>
        <OpenRows>
          {c.steps.map((s) => {
            const name = s.title ?? steps[s.key ?? ""] ?? "";
            const title = (
              <>
                {name} {s.done ? <Badge tone="success">{t("steps.isDone")}</Badge> : null}
              </>
            );
            const on = s.on ? formatDate(s.on) : t("steps.noDate");
            return open ? (
              <OpenRow key={s.id} title={title} meta={on} openLabel={t("steps.change")}>
                <ChangeStepForm at={at} step={s} />
              </OpenRow>
            ) : (
              <ActionRow key={s.id} title={title} meta={on} />
            );
          })}
          {open ? (
            <OpenRow title={t("steps.another")}>
              <ChangeStepForm at={at} />
            </OpenRow>
          ) : null}
        </OpenRows>
      </TintBox>

      <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-2">
        <TintBox heading="h2" tone="cream" title={t("handlers.title")}>
          <OpenRows>
            {c.handlers.map((h) => (
              <ActionRow
                key={h.user_id}
                title={h.name}
                meta={h.able ? undefined : t("handlers.notAble")}
              >
                {open ? <RemovePlanner at={at} id={h.user_id} name={h.name} me={h.me} /> : null}
              </ActionRow>
            ))}
            {open && c.handlers.filter((h) => h.able).length < 2 ? (
              <p className="text-muted-foreground px-5 py-3 text-sm">{t("handlers.alone")}</p>
            ) : null}
            {open ? (
              <OpenRow title={t("handlers.another")}>
                <AddPlannerForm at={at} people={c.can_add} />
              </OpenRow>
            ) : null}
          </OpenRows>
        </TintBox>

        <TintBox heading="h2" tone="mauve" title={t("people.title")}>
          <OpenRows>
            {c.people.map((p) => (
              <ActionRow
                key={p.id}
                title={p.name}
                meta={p.user_id ? t("people.shut") : t("people.notHere")}
              >
                {open ? <RemoveAffected at={at} id={p.id} name={p.name} /> : null}
              </ActionRow>
            ))}
            <ActionRow title={t("people.everybody")} meta={t("people.noSign")} />
            {open ? (
              <OpenRow title={t("people.another")}>
                <AddAffectedForm
                  at={at}
                  colleagues={team
                    .filter((m) => !people.has(m.userId))
                    .map((m) => ({ userId: m.userId, name: m.name, role: m.roleName }))}
                />
              </OpenRow>
            ) : null}
          </OpenRows>
        </TintBox>
      </div>

      <TintBox heading="h2" tone="mauve" title={t("notes.title")} count={t("notes.recorded")}>
        <OpenRows>
          {c.notes.map((n) => (
            <div key={n.id} className="px-5 py-3">
              <p className="font-semibold">
                {formatDateTime(n.at)}, {n.by}
              </p>
              <p className="break-words whitespace-pre-line">{n.text}</p>
            </div>
          ))}
          {c.notes.length ? null : (
            <p className="text-muted-foreground px-5 py-3">{t("notes.none")}</p>
          )}
          {open ? (
            <OpenRow title={t("notes.add")}>
              <ChangeNoteForm {...at} />
            </OpenRow>
          ) : null}
        </OpenRows>
      </TintBox>

      <TintBox heading="h2" tone="cream" title={t("more")}>
        <OpenRows>
          <OpenRow title={t("log.title")} meta={t("log.hint")}>
            <ul className="flex flex-col gap-1.5 text-sm">
              {c.log.map((l, i) => (
                <li key={i} className="break-words">
                  {formatDateTime(l.at)}: {what[l.what] ?? l.what}
                  {l.detail
                    ? ` (${l.what.startsWith("step_") ? (steps[l.detail] ?? l.detail) : l.detail})`
                    : ""}
                  , {l.by}
                </li>
              ))}
            </ul>
          </OpenRow>
          <OpenRow title={t("sar.title")}>
            <p>{t("sar.body")}</p>
          </OpenRow>
          <OpenRow title={t("hold.title")} meta={c.held ? t("hold.on") : t("hold.off")}>
            <ChangeHoldForm at={at} held={c.held} />
          </OpenRow>
          <OpenRow title={open ? t("close.close") : t("close.open")} meta={t("close.hint")}>
            <ChangeStateButton at={at} state={c.state} />
          </OpenRow>
        </OpenRows>
      </TintBox>
      <p className="text-muted-foreground text-sm">{t("note")}</p>
    </div>
  );
}
