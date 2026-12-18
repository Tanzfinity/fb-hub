import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import {
  BookOpen,
  CalendarClock,
  CalendarDays,
  CircleHelp,
  IdCard,
  LayoutGrid,
  Megaphone,
  ShieldCheck,
  SquareCheckBig,
  TriangleAlert,
} from "lucide-react";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { buildNavItems } from "@/components/app-shell/nav-items";
import { NavRow } from "@/components/app-shell/more-menu";
import { PreferencesCard } from "@/components/app-shell/preferences-card";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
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
import { formatLongDate } from "@/core/time";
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
  const [items, { properties }, { data: birthday }, { data: notices }] = await Promise.all([
    buildNavItems(ws),
    getCurrentProperty(ws),
    supabase
      .from("birthdays")
      .select("birth_day, birth_month")
      .eq("membership_id", ws.membershipId)
      .maybeSingle(),
    supabase
      .from("member_notification_settings")
      .select("shift_reminders, push_off, quiet_from, quiet_to")
      .eq("membership_id", ws.membershipId)
      .maybeSingle(),
  ]);
  const tns = await getTranslations("me.notifications");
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

  // Your own staff record (with Workforce on) and two-step sign-in (not for guest sessions).
  const accountRows = [
    ws.enabledModules.has("staff") ? (
      <ListRow
        key="record"
        href={`/app/${ws.organisation.slug}/staff/${ws.membershipId}`}
        icon={IdCard}
        title={t("record")}
        meta={t("recordHint")}
        fullTitle
      />
    ) : null,
    ws.user.isAnonymous ? null : (
      <ListRow
        key="security"
        href={`/account/security?next=${encodeURIComponent(`/app/${ws.organisation.slug}/me`)}`}
        icon={ShieldCheck}
        title={t("security")}
        meta={t("securityHint")}
        fullTitle
      />
    ),
  ].filter(Boolean);

  // Staff phone app (board ST4, 18/12/2026): the pages without a tab of their own, first.
  const base = `/app/${ws.organisation.slug}`;
  const on = (m: ModuleKey) => ws.enabledModules.has(m);
  const shortcuts =
    ws.workspaceLevel === "staff"
      ? [
          on("rota")
            ? { href: `${base}/requests`, icon: CalendarClock, title: t("links.requests") }
            : null,
          on("rota")
            ? { href: `${base}/rota/me`, icon: CalendarDays, title: t("links.hours") }
            : null,
          on("tasks")
            ? { href: `${base}/tasks`, icon: SquareCheckBig, title: t("links.tasks") }
            : null,
          on("briefings")
            ? { href: `${base}/briefings`, icon: Megaphone, title: t("links.briefings") }
            : null,
          on("incidents")
            ? { href: `${base}/issues`, icon: TriangleAlert, title: t("links.issues") }
            : null,
          on("sop_library")
            ? { href: `${base}/sops`, icon: BookOpen, title: t("links.procedures") }
            : null,
          { href: `/help`, icon: CircleHelp, title: t("links.help") },
          { href: `${base}/more`, icon: LayoutGrid, title: t("links.allPages") },
        ].filter((x) => x !== null)
      : [];

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <Card>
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
        <nav aria-labelledby="me-shortcuts" className="flex flex-col gap-2">
          <h2 id="me-shortcuts" className="eyebrow px-1">
            {t("links.title")}
          </h2>
          <ListRows>
            {shortcuts.map((x) => (
              <ListRow key={x.href} href={x.href} icon={x.icon} title={x.title} />
            ))}
          </ListRows>
        </nav>
      ) : null}

      <MyRecord ws={ws} />
      <MyFirst90Days ws={ws} />

      {accountRows.length ? <ListRows>{accountRows}</ListRows> : null}

      <Card>
        <CardHeader>
          <CardTitle>{tb("title")}</CardTitle>
          <CardDescription>{tb("hint")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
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
            <ActionForm action={shareBirthday} className="flex flex-row flex-wrap items-end gap-3">
              <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
              <div className="flex flex-col gap-1">
                <Label htmlFor="bd-day">{tb("day")}</Label>
                <Select id="bd-day" name="day" defaultValue="1" className="w-24">
                  {Array.from({ length: 31 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="bd-month">{tb("month")}</Label>
                <Select id="bd-month" name="month" defaultValue="1" className="w-40">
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
        </CardContent>
      </Card>

      {rota ? (
        <Card>
          <CardHeader>
            <CardTitle>{tr("title")}</CardTitle>
            <CardDescription>{tr("hint")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm
              action={setShiftReminders}
              className="flex flex-wrap items-center gap-3 text-sm"
            >
              <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
              <input type="hidden" name="reminders" value={remindersOn ? "off" : "on"} />
              <span>{remindersOn ? tr("on") : tr("off")}</span>
              <SubmitButton size="md" variant="secondary">
                {remindersOn ? tr("turnOff") : tr("turnOn")}
              </SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}

      {ws.user.isAnonymous ? null : <PushToggle />}

      <Card id="notifications">
        <CardHeader>
          <CardTitle>{tns("title")}</CardTitle>
          <CardDescription>{tns("hint")}</CardDescription>
        </CardHeader>
        <CardContent>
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
              <SubmitButton size="md">{tns("save")}</SubmitButton>
            </div>
          </ActionForm>
        </CardContent>
      </Card>

      <nav aria-labelledby="me-everything" className="flex flex-col gap-2">
        <h2 id="me-everything" className="eyebrow px-1">
          {t("everything")}
        </h2>
        <ListRows>
          {items.map((item) => (
            <NavRow key={item.href} item={item} newTab={tn("opensInNewTab")} />
          ))}
        </ListRows>
      </nav>

      <PreferencesCard />
      <LegalLinksCard />
    </div>
  );
}
