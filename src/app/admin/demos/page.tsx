import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ChevronDown, Gift } from "lucide-react";
import { AdminPageHeader } from "@/app/admin/admin-page-header";
import { demoDaysLeft } from "@/components/app-shell/demo-days";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import {
  addDays,
  contractEndDate,
  contractEndInput,
  formatDateTime,
  londonToday,
} from "@/core/time";
import { loaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import {
  deleteDemo,
  demoBought,
  endDemo,
  keepDemo,
  retryDemo,
  setDemoEnd,
  setDemoModules,
} from "./actions";
import { ModuleTicks, NewLinkForm, type ModuleOption } from "./demo-forms";
import { givenDemos, type DemoState, type GivenDemo } from "./demos";
import { TwoStepNeeded } from "./two-step-needed";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("platformAdmin.demos");
  return { title: t("title"), robots: { index: false, follow: false } };
}

const TONE = {
  not_opened: "info",
  preparing: "info",
  running: "success",
  failed: "danger",
  ended: "warning",
  bought: "neutral",
  deleting: "neutral",
} as const satisfies Record<DemoState, string>;

/** Every demo that was given: who has it, how long it lasts, and what can be done with it. */
export default async function DemosPage() {
  const given = await givenDemos("/admin/demos");
  const t = await getTranslations("platformAdmin.demos");
  const supabase = await createClient();
  const { data: modules } = await loaded(
    supabase.from("modules").select("key, name").eq("status", "available").order("sort_order"),
  );
  const groups: [string, GivenDemo[]][] = [
    [
      "open",
      (given?.demos ?? []).filter((d) => !["ended", "bought", "deleting"].includes(d.state)),
    ],
    ["ended", (given?.demos ?? []).filter((d) => ["ended", "deleting"].includes(d.state))],
    ["bought", (given?.demos ?? []).filter((d) => d.state === "bought")],
  ];
  return (
    <>
      <AdminPageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <Link href="/admin/demos/new" className={buttonVariants()}>
            {t("create.open")}
          </Link>
        }
      />
      {given ? null : <TwoStepNeeded path="/admin/demos" />}
      {given ? (
        <p className="text-muted-foreground text-sm">
          {t("copies", { count: given.copies, max: given.copies_max })}
        </p>
      ) : null}
      {given && given.demos.length === 0 ? (
        <Card>
          <EmptyState icon={Gift} title={t("none")} body={t("noneBody")} />
        </Card>
      ) : null}
      {groups.map(([key, demos]) =>
        demos.length > 0 ? (
          <section key={key} aria-labelledby={`demos-${key}`} className="flex flex-col gap-3">
            <h2 id={`demos-${key}`} className="text-lg font-semibold">
              {t(`groups.${key}` as never)}
            </h2>
            {demos.map((d) => (
              <DemoCard key={d.id} demo={d} modules={modules ?? []} />
            ))}
          </section>
        ) : null,
      )}
    </>
  );
}

async function DemoCard({ demo: d, modules }: { demo: GivenDemo; modules: ModuleOption[] }) {
  const t = await getTranslations("platformAdmin.demos");
  const today = londonToday();
  const daysLeft = demoDaysLeft(d.ends_at);
  const lastDay = contractEndInput(d.ends_at);
  const daysAgo = (Date.parse(today) - Date.parse(lastDay)) / 86_400_000;
  const over = d.state === "ended";
  const closed = d.state === "bought" || d.state === "deleting";
  // An example that is over is gone: only its line can still be deleted.
  const gone = over && d.kind === "sample";
  const facts: [string, string][] = [
    ["contact", `${d.contact} · ${d.email}`],
    [
      over ? "endedOn" : "lastDay",
      over
        ? t("daysAgo", { date: contractEndDate(d.ends_at), days: daysAgo })
        : t("daysLeft", { date: contractEndDate(d.ends_at), days: daysLeft }),
    ],
    ...(d.kept_until
      ? [["keptUntil", contractEndDate(d.kept_until)] satisfies [string, string]]
      : []),
    ["lastOpened", d.last_opened_at ? formatDateTime(d.last_opened_at) : t("notYet")],
    [
      "modules",
      d.modules.length >= modules.length
        ? t("allModules")
        : modules
            .filter((m) => d.modules.includes(m.key))
            .map((m) => m.name)
            .join(", "),
    ],
  ];
  const id = <input type="hidden" name="demo" value={d.id} />;
  return (
    <Card data-demo={d.state}>
      <CardContent className="flex flex-col gap-4 pt-5">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="mr-1 min-w-0 text-[17px] font-semibold break-words">{d.business}</h3>
          <Badge tone="neutral">{t(`kindsShort.${d.kind}`)}</Badge>
          <Badge tone={TONE[d.state]}>{t(`states.${d.state}`)}</Badge>
        </div>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          {facts
            .filter(([k]) => !(d.state === "bought" && k === "lastDay"))
            .map(([k, v]) => (
              <div key={k} className="min-w-0">
                <dt className="text-muted-foreground text-xs font-medium">
                  {t(`facts.${k}` as never)}
                </dt>
                <dd className="break-words">{v}</dd>
              </div>
            ))}
          {d.bought_at ? (
            <div>
              <dt className="text-muted-foreground text-xs font-medium">{t("facts.bought")}</dt>
              <dd>{formatDateTime(d.bought_at)}</dd>
            </div>
          ) : null}
        </dl>
        {d.state === "bought" && d.organisation_id ? (
          <Link
            href={`/admin/businesses/${d.organisation_id}`}
            className={buttonVariants({
              variant: "secondary",
              size: "sm",
              className: "self-start",
            })}
          >
            {t("toPlan")}
          </Link>
        ) : null}
        {d.state === "deleting" ? <p className="text-sm">{t("deletingBody")}</p> : null}
        {over && d.kept_until && d.delete_warning ? (
          <Alert tone="warning" title={t("runOut.title")} live={false}>
            <div className="flex flex-col gap-3">
              <p>
                {d.delete_failed
                  ? t("runOut.failed")
                  : t(d.organisation_id ? "runOut.body" : "runOut.unused", {
                      business: d.business,
                      date: contractEndDate(d.kept_until),
                    })}
              </p>
              <ActionForm action={keepDemo}>
                {id}
                <SubmitButton size="sm" className="self-start">
                  {t("runOut.keep")}
                </SubmitButton>
              </ActionForm>
            </div>
          </Alert>
        ) : null}
        {d.state === "failed" ? (
          <ActionForm action={retryDemo}>
            {id}
            <p className="text-sm">{t("failedBody")}</p>
            <SubmitButton size="sm" className="self-start">
              {t("retry")}
            </SubmitButton>
          </ActionForm>
        ) : null}

        {closed ? null : (
          <div className="divide-border border-border divide-y rounded-sm border">
            {over ? null : (
              <Fold title={t("link.title")}>
                <NewLinkForm demo={d.id} />
                {d.has_account ? (
                  <p className="text-muted-foreground text-sm">{t("link.hasAccount")}</p>
                ) : null}
              </Fold>
            )}
            {gone ? null : (
              <Fold title={t(over ? "extend.titleEnded" : "extend.title")}>
                <ActionForm action={setDemoEnd} className="gap-3">
                  {id}
                  <div className="w-44">
                    <Field id={`end-${d.id}`} label={t("extend.lastDay")}>
                      <Input
                        type="date"
                        name="lastDay"
                        required
                        min={today}
                        max={addDays(today, 365)}
                        defaultValue={over ? addDays(today, 14) : lastDay}
                      />
                    </Field>
                  </div>
                  <SubmitButton size="sm" className="self-start">
                    {t(over ? "extend.openAgain" : "extend.save")}
                  </SubmitButton>
                </ActionForm>
              </Fold>
            )}
            {over ? null : (
              <Fold title={t("modules.title")}>
                <ActionForm action={setDemoModules} className="gap-3">
                  {id}
                  <p className="text-muted-foreground text-sm">{t("modules.hint")}</p>
                  <ModuleTicks modules={modules} ticked={d.modules} />
                  <SubmitButton size="sm" className="self-start">
                    {t("modules.save")}
                  </SubmitButton>
                </ActionForm>
              </Fold>
            )}
            {d.kind === "own" && d.organisation_id ? (
              <Fold title={t("buy.title")}>
                <ActionForm action={demoBought} className="gap-3">
                  {id}
                  <p className="text-sm">{t("buy.body")}</p>
                  <SubmitButton size="sm" className="self-start">
                    {t("buy.confirm")}
                  </SubmitButton>
                </ActionForm>
              </Fold>
            ) : null}
            {over ? null : (
              <Fold title={t("end.title")}>
                <ActionForm action={endDemo} className="gap-3">
                  {id}
                  <p className="text-sm">{t(`end.${d.kind}`)}</p>
                  <SubmitButton size="sm" variant="destructive" className="self-start">
                    {t("end.confirm")}
                  </SubmitButton>
                </ActionForm>
              </Fold>
            )}
            {over ? (
              <Fold title={t("delete.title")}>
                <ActionForm action={deleteDemo} className="gap-3">
                  {id}
                  <p className="text-sm">{t(`delete.${d.kind}`)}</p>
                  <div className="max-w-sm">
                    <Field
                      id={`delete-${d.id}`}
                      label={t("delete.label", { business: d.business })}
                    >
                      <Input name="confirm" required maxLength={200} autoComplete="off" />
                    </Field>
                  </div>
                  <SubmitButton size="sm" variant="destructive" className="self-start">
                    {t("delete.confirm")}
                  </SubmitButton>
                </ActionForm>
              </Fold>
            ) : null}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Fold({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group">
      <summary className="focus-visible:outline-ring flex min-h-11 cursor-pointer items-center justify-between gap-3 px-3 text-sm font-semibold focus-visible:outline-2">
        {title}
        <ChevronDown
          aria-hidden
          className="size-5 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="flex flex-col gap-3 px-3 pt-1 pb-4">{children}</div>
    </details>
  );
}
