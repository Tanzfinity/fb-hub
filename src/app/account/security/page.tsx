import "@/app/raised.css";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/brand/logo";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { MfaManager } from "@/components/mfa/mfa-manager";
import { requireUser } from "@/core/auth";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/utils";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("mfa.manage");
  return { title: t("title"), robots: { index: false, follow: false } };
}

/** Two-step sign-in (authenticator app) for the signed-in person. */
export default async function SecurityPage({ searchParams }: PageProps<"/account/security">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? safeNextPath(sp.next, "") || null : null;
  const user = await requireUser(
    next ? `/account/security?next=${encodeURIComponent(next)}` : "/account/security",
  );
  const t = await getTranslations("mfa.manage");
  const supabase = await createClient();
  // Visitors share this sign-in, or it is a visitor's own demo: an app would help nobody.
  const demo = user.isAnonymous || (await supabase.rpc("my_sign_in_is_shared")).data === true;
  if (demo) return <NotInDemo next={next} />;
  const { data, error } = await supabase.auth.mfa.listFactors();
  const factors = (data?.totp ?? [])
    .filter((f) => f.status === "verified")
    .map((f) => ({ id: f.id, name: f.friendly_name ?? "", createdAt: f.created_at }));
  // This session's level, from its verified token.
  const verified = user.aal === "aal2";

  return (
    <div data-look="sunrise" className="flex min-h-full flex-1 flex-col items-center px-4 py-12">
      <Link href="/app" className="mb-8" aria-label="Taventra Hub">
        <Logo />
      </Link>
      <main id="main" className="flex w-full max-w-lg flex-col gap-4">
        <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.025em] sm:text-[30px]">
          {t("title")}
        </h1>
        <p className="text-muted-foreground">{t("intro")}</p>
        {factors.length === 1 ? (
          <Alert tone="warning" title={t("oneDeviceTitle")} live={false}>
            {t("oneDeviceBody")}
          </Alert>
        ) : null}
        {factors.length && !verified ? (
          <Alert tone="info">
            {t("verifyToChange")}{" "}
            <Link
              href={`/verify?next=${encodeURIComponent("/account/security")}`}
              className="font-semibold underline"
            >
              {t("verifyNow")}
            </Link>
          </Alert>
        ) : null}
        <Card>
          <CardHeader>
            <CardTitle>{t("appTitle")}</CardTitle>
            {error ? null : (
              <CardDescription>{factors.length ? t("isOn") : t("isOff")}</CardDescription>
            )}
          </CardHeader>
          <CardContent>
            {/* Never "Off" when the Auth server did not answer. */}
            {error ? (
              <Alert tone="danger">{(await getTranslations("mfa.verify"))("loadFailed")}</Alert>
            ) : (
              <MfaManager
                factors={factors}
                verifiedThisSession={verified}
                next={next}
                email={user.email}
              />
            )}
          </CardContent>
        </Card>
        <p className="text-muted-foreground text-sm">{t("lostPhone")}</p>
        <Link href={next ?? "/app"} className="text-primary text-sm font-semibold hover:underline">
          {t("back")}
        </Link>
      </main>
    </div>
  );
}

async function NotInDemo({ next }: { next: string | null }) {
  const t = await getTranslations("mfa.manage");
  return (
    <div data-look="sunrise" className="flex min-h-full flex-1 flex-col items-center px-4 py-12">
      <Link href="/app" className="mb-8" aria-label="Taventra Hub">
        <Logo />
      </Link>
      <main id="main" className="flex w-full max-w-lg flex-col gap-4">
        <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.025em] sm:text-[30px]">
          {t("title")}
        </h1>
        <Alert tone="info" live={false}>
          {t("notInDemo")}
        </Alert>
        <Link href={next ?? "/app"} className="text-primary text-sm font-semibold hover:underline">
          {t("back")}
        </Link>
      </main>
    </div>
  );
}
