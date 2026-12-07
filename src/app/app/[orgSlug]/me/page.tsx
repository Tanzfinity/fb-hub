import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { IdCard, LogOut, ShieldCheck } from "lucide-react";
import { RowChevron } from "@/components/ui/list-row";
import { buildNavItems } from "@/components/app-shell/nav-items";
import { SidebarLink } from "@/components/app-shell/nav-link";
import { ThemeSwitch } from "@/components/app-shell/theme-switch";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label, Select } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { removeBirthday, shareBirthday } from "./actions";
import { PushToggle } from "@/components/push/push-toggle";
import { SignOutForm } from "@/components/push/sign-out-form";
import { LegalLinksCard } from "@/components/legal/legal-links-card";
import { getWorkspace } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("me");
  return { title: t("title") };
}

/** The person's own page on a phone: who they are, where they work, and everything else. */
export default async function MePage({ params }: PageProps<"/app/[orgSlug]/me">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("me");
  const tc = await getTranslations("common");
  const tb = await getTranslations("me.birthday");
  const supabase = await createClient();
  const [items, { properties }, { data: birthday }] = await Promise.all([
    buildNavItems(ws),
    getCurrentProperty(ws),
    supabase
      .from("birthdays")
      .select("birth_day, birth_month")
      .eq("membership_id", ws.membershipId)
      .maybeSingle(),
  ]);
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

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <Card>
        <CardContent className="flex items-center gap-4 pt-6">
          <span
            className="bg-ink text-ink-foreground flex size-16 shrink-0 items-center justify-center rounded-full text-xl font-extrabold"
            aria-hidden
          >
            {initials}
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-extrabold tracking-tight">{name}</h1>
            <p className="text-muted-foreground truncate text-sm">{ws.user.email}</p>
            <p className="text-sm">
              {ws.role.name} · {ws.organisation.name}
            </p>
          </div>
        </CardContent>
      </Card>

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
                <SubmitButton size="sm" variant="secondary">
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
              <SubmitButton size="sm">{tb("share")}</SubmitButton>
            </ActionForm>
          )}
        </CardContent>
      </Card>

      {properties.length ? (
        <section aria-labelledby="me-properties" className="flex flex-col gap-2">
          <h2 id="me-properties" className="eyebrow">
            {t("properties")}
          </h2>
          <p className="text-sm">{properties.map((p) => p.name).join(", ")}</p>
        </section>
      ) : null}

      {ws.user.isAnonymous ? null : <PushToggle />}

      {ws.enabledModules.has("staff") ? (
        <Link
          href={`/app/${ws.organisation.slug}/staff/${ws.membershipId}`}
          className="border-border bg-surface hover:bg-surface-muted flex min-h-16 items-center gap-3 rounded-md border p-4 shadow-md"
        >
          <IdCard className="text-accent-text size-6" aria-hidden />
          <span className="flex-1">
            <span className="block font-bold">{t("record")}</span>
            <span className="text-muted-foreground text-sm">{t("recordHint")}</span>
          </span>
          <RowChevron />
        </Link>
      ) : null}

      {ws.user.isAnonymous ? null : (
        <Link
          href={`/account/security?next=${encodeURIComponent(`/app/${ws.organisation.slug}/me`)}`}
          className="border-border bg-surface hover:bg-surface-muted flex min-h-16 items-center gap-3 rounded-md border p-4 shadow-md"
        >
          <ShieldCheck className="text-accent-text size-6" aria-hidden />
          <span className="flex-1">
            <span className="block font-bold">{t("security")}</span>
            <span className="text-muted-foreground text-sm">{t("securityHint")}</span>
          </span>
          <RowChevron />
        </Link>
      )}

      <nav
        aria-label={t("everything")}
        className="bg-surface border-border flex flex-col gap-0.5 rounded-md border p-2 shadow-md"
      >
        <p className="text-muted-foreground px-3.5 pt-1 pb-1.5 text-[13px] font-semibold">
          {t("everything")}
        </p>
        {items.map((item) => (
          <SidebarLink key={item.href} item={item} variant="list" />
        ))}
        <ThemeSwitch className="my-2" />
        <SignOutForm>
          <button
            type="submit"
            className="text-foreground hover:bg-surface-muted flex min-h-11 w-full items-center gap-3 rounded-full px-3.5 text-[15px] font-medium"
          >
            <LogOut className="text-muted-foreground size-5" aria-hidden />
            {tc("signOut")}
          </button>
        </SignOutForm>
      </nav>
      <LegalLinksCard />
    </div>
  );
}
