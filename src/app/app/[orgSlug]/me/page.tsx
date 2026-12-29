import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { TintBox } from "@/components/ui/tint-box";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { buildNavItems } from "@/components/app-shell/nav-items";
import { phoneLooks } from "@/components/app-shell/phone-look";
import { PhoneRow, PhoneRows } from "@/components/app-shell/phone-rows";
import { loadMenus } from "@/components/app-shell/workspace-menus";
import { PreferencesCard } from "@/components/app-shell/preferences-card";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import {
  removeBirthday,
  saveNotificationSettings,
  setShiftReminders,
  shareBirthday,
} from "./actions";
import { NOTIFICATION_AREAS } from "@/core/notification-settings";
import { PushToggle } from "@/components/push/push-toggle";
import { LegalLinksCard } from "@/components/legal/legal-links-card";
import { getWorkspace } from "@/core/tenancy";
import type { ModuleKey } from "@/core/modules";
import { getCurrentProperty } from "@/core/properties";
import { formatDate, formatLongDate } from "@/core/time";
import type { Mine } from "@/modules/hr/listening/shared";
import { MyRecord } from "./my-record";
import { MyFirst90Days } from "./my-first-90-days";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("me");
  return { title: t("title") };
}

/** The person's own page on a phone: who they are, where they work, and everything else. */
export default async function MePage({ params }: PageProps<"/app/[orgSlug]/me">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("me");
  const tn = await getTranslations("app.nav");
  const tb = await getTranslations("me.birthday");
  const supabase = await createClient();
  const tr = await getTranslations("me.shiftReminders");
  const rota = ws.enabledModules.has("rota");
  const [
    items,
    menus,
    { properties },
    { data: birthday },
    { data: notices },
    { data: hrPages },
    { data: listening },
  ] = await Promise.all([
    buildNavItems(ws),
    loadMenus(ws),
    getCurrentProperty(ws),
    loaded(
      supabase
        .from("birthdays")
        .select("birth_day, birth_month")
        .eq("membership_id", ws.membershipId)
        .maybeSingle(),
    ),
    loaded(
      supabase
        .from("member_notification_settings")
        .select("shift_reminders, push_off, quiet_from, quiet_to")
        .eq("membership_id", ws.membershipId)
        .maybeSingle(),
    ),
    loaded(supabase.rpc("hr_my_pages", { p_org: ws.organisation.id })),
    loaded(supabase.rpc("hr_listening_mine", { p_org: ws.organisation.id })),
  ]);
  const tns = await getTranslations("me.notifications");
  const tm = await getTranslations("app.menus");
  const looks = phoneLooks({ ...menus, raw: tm.raw });
  const pushOff = new Set(notices?.push_off ?? []);
  const remindersOn = notices?.shift_reminders ?? true;
  const months = Array.from({ length: 12 }, (_, i) =>
    new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(
      new Date(Date.UTC(2000, i, 1)),
    ),
  );
  const name = ws.user.fullName ?? ws.user.email ?? "";
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join("") || "?";

  const hr = hrPages as {
    speak_up: boolean;
    accidents: { id: string; happened_on: string; place: string }[];
    interviews: number;
    starter: boolean;
  } | null;

  const mine = listening as unknown as Mine | null;
  const own = (key: "ask-hr" | "well-being", title: string, meta: string) => (
    <ListRow
      key={key}
      href={`/app/${ws.organisation.slug}/me/${key}`}
      linkProps={{ prefetch: false }}
      title={title}
      meta={meta}
      fullTitle
    />
  );

  // Your own staff record (with Workforce on) and two-step sign-in (not for guest sessions).
  const accountRows = [
    ...(mine?.surveys ?? []).map((s) => (
      <ListRow
        key={s.id}
        href={`/app/${ws.organisation.slug}/me/survey/${s.id}`}
        linkProps={{ prefetch: false }}
        title={s.title}
        meta={t("surveyHint", { date: formatDate(s.ends_on) })}
        fullTitle
      />
    )),
    hr?.starter ? (
      <ListRow
        key="starter"
        href={`/app/${ws.organisation.slug}/me/starter`}
        title={t("starter")}
        meta={t("starterHint")}
        fullTitle
      />
    ) : null,
    hr?.interviews ? (
      <ListRow
        key="interviews"
        href={`/app/${ws.organisation.slug}/me/interviews`}
        title={t("interviews")}
        meta={t("interviewsHint", { count: hr.interviews })}
        fullTitle
      />
    ) : null,
    ws.enabledModules.has("staff") ? (
      <ListRow
        key="record"
        href={`/app/${ws.organisation.slug}/staff/${ws.membershipId}`}
        title={t("record")}
        meta={t("recordHint")}
        fullTitle
      />
    ) : null,
    ws.enabledModules.has("hr_pay") ? (
      <ListRow
        key="letters"
        href={`/app/${ws.organisation.slug}/me/letters`}
        title={t("letters")}
        meta={t("lettersHint")}
        fullTitle
      />
    ) : null,
    ws.enabledModules.has("hr_pay") ? (
      <ListRow
        key="for-me"
        href={`/app/${ws.organisation.slug}/me/for-me`}
        title={t("forMe")}
        meta={t("forMeHint")}
        fullTitle
      />
    ) : null,
    ...(ws.enabledModules.has("hr_pay")
      ? (["tips", "benefits"] as const).map((page) => (
          <ListRow
            key={page}
            href={`/app/${ws.organisation.slug}/me/${page}`}
            title={t(page)}
            meta={t(`${page}Hint`)}
            fullTitle
          />
        ))
      : []),
    mine?.ask_hr ? own("ask-hr", t("askHr"), t("askHrHint")) : null,
    mine?.well_being ? own("well-being", t("wellBeing"), t("wellBeingHint")) : null,
    ws.user.isAnonymous ? null : (
      <ListRow
        key="security"
        href={`/account/security?next=${encodeURIComponent(`/app/${ws.organisation.slug}/me`)}`}
        title={t("security")}
        meta={t("securityHint")}
        fullTitle
      />
    ),
    hr?.speak_up ? (
      <ListRow
        key="speak-up"
        href={`/app/${ws.organisation.slug}/me/speak-up`}
        title={t("speakUp")}
        meta={t("speakUpHint")}
        fullTitle
      />
    ) : null,
    ...(hr?.accidents ?? []).map((a) => (
      <ListRow
        key={a.id}
        href={`/app/${ws.organisation.slug}/issues/accidents/${a.id}`}
        linkProps={{ prefetch: false }}
        title={t("accident")}
        meta={`${formatDate(a.happened_on)}, ${a.place}`}
        fullTitle
      />
    )),
  ].filter(Boolean);

  // Staff phone app (board ST4, 18/12/2026): the pages without a tab of their own, first.
  const base = `/app/${ws.organisation.slug}`;
  const on = (m: ModuleKey) => ws.enabledModules.has(m);
  const shortcuts =
    ws.workspaceLevel === "staff"
      ? [
          on("rota")
            ? { href: `${base}/requests`, title: t("links.requests"), icon: "requests" as const }
            : null,
          on("rota")
            ? { href: `${base}/rota/me`, title: t("links.hours"), icon: "timesheet" as const }
            : null,
          on("tasks")
            ? { href: `${base}/tasks`, title: t("links.tasks"), icon: "tasks" as const }
            : null,
          on("briefings")
            ? { href: `${base}/briefings`, title: t("links.briefings"), icon: "briefings" as const }
            : null,
          on("incidents")
            ? { href: `${base}/issues`, title: t("links.issues"), icon: "issues" as const }
            : null,
          on("sop_library")
            ? { href: `${base}/sops`, title: t("links.procedures"), icon: "sops" as const }
            : null,
          { href: `/help`, title: t("links.help"), icon: "help" as const },
          { href: `${base}/more`, title: t("links.allPages"), icon: "allpages" as const },
        ].filter((x) => x !== null)
      : [];

  return (
    <div className="flex w-full flex-col gap-6">
      <div className="max-md:hidden">
        <PageHeader title={name} eyebrow={`${ws.role.name} · ${ws.organisation.name}`} />
      </div>
      {/* The phone's own card, as in the staff phone app. */}
      <Card className="md:hidden">
        <CardContent className="flex flex-col gap-4 pt-(--card-pad)">
          <div className="flex items-center gap-4">
            <span
              className="bg-ink text-ink-foreground flex size-16 shrink-0 items-center justify-center rounded-full text-xl font-extrabold"
              aria-hidden
            >
              {initials}
            </span>
            <div className="min-w-0">
              <p className="text-accent-text text-xs font-bold tracking-[0.12em] uppercase">
                {formatLongDate(new Date())}
              </p>
              <h1
                title={name}
                className="truncate text-[26px] leading-tight font-semibold tracking-[-0.025em] sm:text-[30px]"
              >
                {name}
              </h1>
              <p className="text-muted-foreground truncate text-sm">{ws.user.email}</p>
              <p className="text-sm font-semibold">
                {ws.role.name} · {ws.organisation.name}
              </p>
            </div>
          </div>
          {properties.length ? (
            <div className="border-border flex flex-col gap-0.5 border-t pt-3">
              <h2 className="eyebrow">{t("properties")}</h2>
              <p className="text-sm">{properties.map((p) => p.name).join(", ")}</p>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {shortcuts.length ? (
        <nav aria-label={t("links.title")}>
          <div className="max-md:hidden">
            <ListRows title={t("links.title")}>
              {shortcuts.map((x) => (
                <ListRow key={x.href} href={x.href} title={x.title} />
              ))}
            </ListRows>
          </div>
          <PhoneRows heading={t("links.title")} className="md:hidden">
            {shortcuts.map((x) => (
              <li key={x.href}>
                <PhoneRow
                  page={{ href: x.href, label: x.title, icon: "more" }}
                  icon={x.icon}
                  line={looks[x.href]?.line}
                  newTab={tn("opensInNewTab")}
                />
              </li>
            ))}
          </PhoneRows>
        </nav>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <MyRecord ws={ws} />
        <MyFirst90Days ws={ws} />

        <TintBox heading="h2" title={t("account")} tone="cream">
          <ul className="border-border divide-border divide-y border-t">
            {accountRows.map((row) => (
              <li key={row!.key}>{row}</li>
            ))}
          </ul>
          <div className="border-border flex flex-col gap-3 border-t px-5 pt-3 pb-5">
            <div>
              <h3 className="font-bold">{tb("title")}</h3>
              <p className="text-muted-foreground text-sm">{tb("hint")}</p>
            </div>
            {birthday ? (
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span>
                  {tb("sharing", {
                    date: `${birthday.birth_day} ${months[birthday.birth_month - 1]}`,
                  })}
                </span>
                <ActionForm action={removeBirthday}>
                  <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
                  <SubmitButton size="md" variant="secondary">
                    {tb("remove")}
                  </SubmitButton>
                </ActionForm>
              </div>
            ) : (
              <ActionForm
                action={shareBirthday}
                className="flex flex-row flex-wrap items-end gap-3"
              >
                <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
                <div className="flex max-w-full flex-col gap-1">
                  <Label htmlFor="bd-day">{tb("day")}</Label>
                  <Select id="bd-day" name="day" defaultValue="1" className="w-24">
                    {Array.from({ length: 31 }, (_, i) => (
                      <option key={i} value={i + 1}>
                        {i + 1}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="flex max-w-full flex-col gap-1">
                  <Label htmlFor="bd-month">{tb("month")}</Label>
                  <Select id="bd-month" name="month" defaultValue="1" className="w-40 max-w-full">
                    {months.map((m, i) => (
                      <option key={m} value={i + 1}>
                        {m}
                      </option>
                    ))}
                  </Select>
                </div>
                <SubmitButton size="md">{tb("share")}</SubmitButton>
              </ActionForm>
            )}
          </div>
        </TintBox>

        <TintBox
          id="notifications"
          heading="h2"
          title={tns("title")}
          tone="peach"
          className="scroll-mt-24"
        >
          {rota ? (
            <div className="border-border border-t px-5 py-4">
              <h3 className="font-bold">{tr("title")}</h3>
              <p className="text-muted-foreground text-sm">{tr("hint")}</p>
              <ActionForm
                action={setShiftReminders}
                className="mt-2 flex-row flex-wrap items-center gap-3"
              >
                <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
                <input type="hidden" name="reminders" value={remindersOn ? "off" : "on"} />
                <span>{remindersOn ? tr("on") : tr("off")}</span>
                <SubmitButton size="md" variant="secondary">
                  {remindersOn ? tr("turnOff") : tr("turnOn")}
                </SubmitButton>
              </ActionForm>
            </div>
          ) : null}
          {ws.user.isAnonymous ? null : <PushToggle inBox />}
          <div className="border-border border-t px-5 pt-4 pb-5">
            <p className="text-muted-foreground mb-3 text-sm">{tns("hint")}</p>
            <ActionForm action={saveNotificationSettings} className="flex flex-col gap-5 text-sm">
              <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
              <fieldset className="flex flex-col gap-1">
                <legend className="mb-2 font-semibold">{tns("areasTitle")}</legend>
                <div className="grid gap-x-6 sm:grid-cols-2">
                  {NOTIFICATION_AREAS.map((area) => (
                    <label key={area} className="flex min-h-11 items-center gap-3">
                      <input
                        type="checkbox"
                        name={`push_${area}`}
                        defaultChecked={!pushOff.has(area)}
                        className="accent-primary size-5 shrink-0"
                      />
                      {tns(`areas.${area}`)}
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 font-semibold">{tns("quietTitle")}</legend>
                <p className="text-muted-foreground">{tns("quietHint")}</p>
                <div className="flex flex-wrap items-end gap-3">
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="quiet-from">{tns("quietFrom")}</Label>
                    <Input
                      id="quiet-from"
                      type="time"
                      name="quiet_from"
                      defaultValue={notices?.quiet_from?.slice(0, 5) ?? ""}
                      className="w-36"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="quiet-to">{tns("quietTo")}</Label>
                    <Input
                      id="quiet-to"
                      type="time"
                      name="quiet_to"
                      defaultValue={notices?.quiet_to?.slice(0, 5) ?? ""}
                      className="w-36"
                    />
                  </div>
                </div>
              </fieldset>
              <p className="text-muted-foreground">{tns("alwaysNote")}</p>
              <div>
                <SubmitButton
                  size="md"
                  className="max-md:h-auto max-md:min-h-11 max-md:whitespace-normal"
                >
                  {tns("save")}
                </SubmitButton>
              </div>
            </ActionForm>
          </div>
        </TintBox>

        {/* A phone has no menu row of its own; a computer has All pages in the header (T1). */}
        <nav aria-labelledby="me-everything" className="flex flex-col gap-2 md:hidden">
          <PhoneRows heading={<span id="me-everything">{t("everything")}</span>}>
            {items.map((item) => (
              <li key={item.href}>
                <PhoneRow
                  page={item}
                  icon={looks[item.href]?.icon ?? "allpages"}
                  line={looks[item.href]?.line}
                  newTab={tn("opensInNewTab")}
                />
              </li>
            ))}
          </PhoneRows>
        </nav>

        <PreferencesCard />
        <LegalLinksCard />
      </div>
    </div>
  );
}
