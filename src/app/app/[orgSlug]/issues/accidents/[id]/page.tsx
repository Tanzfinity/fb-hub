import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { PageHeader } from "@/components/app-shell/page-header";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { BoxBody, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { listTeam } from "@/core/people";
import { can, getWorkspace } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import { assertLoaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { CorrectForm, DecisionForm } from "@/modules/hr/accidents/components/accident-forms";
import {
  HSE_REPORT_URL,
  type Accident,
  type DaysOff,
  type InjuryKind,
  type ReportChoice,
} from "@/modules/hr/accidents/shared";

/** No name in the title: the browser keeps it. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.accidents");
  return { title: t("one") };
}

/** One record: HR (hr.view, two-step sign-in) reads and completes it; the person who was hurt reads their own. */
export default async function AccidentPage({
  params,
}: PageProps<"/app/[orgSlug]/issues/accidents/[id]">) {
  const { orgSlug, id } = await params;
  const ws = await getWorkspace(orgSlug);
  if (!z.uuid().safeParse(id).success) notFound();
  const t = await getTranslations("hr.accidents");
  const slug = ws.organisation.slug;
  const hr = can(ws, "hr.view") && ws.enabledModules.has("hr_pay");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("hr_accident", { p_id: id });
  if (error && error.code !== "P0002") assertLoaded({ error });
  if (!data) {
    if (!hr || twoStepOk(ws)) notFound();
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          back={{ href: `/app/${slug}/issues/accidents`, label: t("title") }}
          title={t("one")}
        />
        <MfaRequired next={`/app/${slug}/issues/accidents`} />
      </div>
    );
  }
  const a = data as unknown as Accident;
  const team = a.can_edit ? await listTeam(ws) : [];
  const today = londonToday();
  const fields = t.raw("fields.short") as Record<string, string>;

  /** An old value in words. */
  const word = (key: string, v: unknown): string => {
    if (v === null || v === "") return t("empty");
    if (typeof v === "boolean") return v ? t("yes") : t("no");
    if (Array.isArray(v))
      return v.length ? v.map((k) => t(`kinds.${k as InjuryKind}`)).join(", ") : t("empty");
    if (key === "days_off") return t(`days.${v as DaysOff}`);
    if (key === "report_choice") return t(`choices.${v as ReportChoice}`);
    if (key === "reported_how") return t(`how.${v as "online"}`);
    if (key === "happened_at") return String(v).slice(0, 5);
    return /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? formatDate(String(v)) : String(v);
  };

  return (
    <div className="flex w-full max-w-4xl flex-col gap-6">
      <PageHeader
        back={
          a.can_edit
            ? { href: `/app/${slug}/issues/accidents`, label: t("title") }
            : { href: `/app/${slug}/me`, label: t("me") }
        }
        title={a.person_name}
        eyebrow={[formatDate(a.happened_on), a.happened_at.slice(0, 5), a.location]
          .filter(Boolean)
          .join(", ")}
      />
      {a.can_edit ? (
        <TintBox heading="h2" tone="peach" title={t("decide.title")}>
          <BoxBody>
            {a.prompts.length ? (
              <ul className="flex flex-col gap-2">
                {a.prompts.map((p) => (
                  <li key={p} className="font-semibold">
                    {t(`prompts.${p}`, {
                      date:
                        p === "over_7" || p === "over_3"
                          ? formatDate(dayAfter(a.happened_on, 15))
                          : formatDate(dayAfter(a.happened_on, 10)),
                    })}
                  </li>
                ))}
              </ul>
            ) : (
              <p>{t("prompts.none")}</p>
            )}
            <p>
              {t.rich("decide.hse", {
                a: (c) => (
                  <a
                    href={HSE_REPORT_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="text-accent-text font-semibold underline underline-offset-4"
                  >
                    {c}
                  </a>
                ),
              })}
            </p>
            <DecisionForm orgSlug={slug} record={a} today={today} key={a.version} />
          </BoxBody>
        </TintBox>
      ) : null}

      <TintBox heading="h2" tone="cream" title={t("record")}>
        <FactRows
          phoneFit
          facts={[
            { label: fields.place, value: a.place },
            { label: fields.at_work, value: a.at_work ? t("yes") : t("no") },
            { label: fields.person_job, value: a.person_job },
            { label: fields.what_happened, value: a.what_happened },
            { label: fields.injury, value: a.injury },
            a.injury_kinds.length
              ? { label: fields.injury_kinds, value: word("injury_kinds", a.injury_kinds) }
              : null,
            { label: fields.to_hospital, value: a.to_hospital ? t("yes") : t("no") },
            a.first_aid ? { label: fields.first_aid, value: a.first_aid } : null,
            { label: fields.days_off, value: t(`days.${a.days_off}`) },
            a.back_on ? { label: fields.back_on, value: formatDate(a.back_on) } : null,
            a.report_choice === "reported"
              ? {
                  label: fields.report_choice,
                  value: [
                    t("choices.reported"),
                    formatDate(a.reported_on),
                    a.reported_how ? t(`how.${a.reported_how}`) : null,
                    a.reference,
                  ]
                    .filter(Boolean)
                    .join(", "),
                }
              : null,
            {
              label: t("entered"),
              value: [formatDate(a.entered_on), a.entered_by_name].filter(Boolean).join(", "),
            },
          ]}
        />
        {a.can_edit ? (
          <OpenRows>
            <OpenRow title={t("correct.title")} meta={t("correct.hint")}>
              <CorrectForm
                key={a.version}
                orgSlug={slug}
                record={a}
                today={today}
                colleagues={team.map((m) => ({
                  userId: m.userId,
                  name: m.name,
                  role: m.roleName,
                }))}
              />
            </OpenRow>
            {a.changes?.length ? (
              <OpenRow title={t("before")} word={a.changes.length}>
                <ul className="flex flex-col gap-3 text-sm">
                  {a.changes.map((c) => (
                    <li key={c.version}>
                      <p className="font-semibold">
                        {formatDateTime(c.at)}, {c.by}
                      </p>
                      {Object.entries(c.before).map(([k, v]) => (
                        <p key={k} className="break-words">
                          {fields[k] ?? k}: {word(k, v)}
                        </p>
                      ))}
                    </li>
                  ))}
                </ul>
              </OpenRow>
            ) : null}
          </OpenRows>
        ) : null}
      </TintBox>
      <p className="text-muted-foreground text-sm">{a.can_edit ? t("note") : t("ownNote")}</p>
    </div>
  );
}

function dayAfter(day: string, days: number) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
