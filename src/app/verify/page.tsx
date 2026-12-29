import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/brand/logo";
import { VerifyForm } from "@/components/mfa/verify-form";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { SignOutForm } from "@/components/push/sign-out-form";
import { requireSession } from "@/core/auth";
import { createClient } from "@/lib/supabase/server";
import { afterCodePath } from "@/core/after-code";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("mfa.verify");
  return { title: t("title"), robots: { index: false, follow: false } };
}

/**
 * Second step of sign-in for people with an authenticator app. Every other signed-in page sends
 * them here until it is done, so this one must always open, and always offer sign-out.
 */
export default async function VerifyPage({ searchParams }: PageProps<"/verify">) {
  const sp = await searchParams;
  const next = afterCodePath(sp.next);
  const { aal } = await requireSession(`/verify?next=${encodeURIComponent(next)}`);
  // The code is already entered: "back", a bookmark, or a second tab.
  if (aal === "aal2") redirect(next);
  const t = await getTranslations("mfa.verify");
  const supabase = await createClient();
  const { data, error } = await supabase.auth.mfa.listFactors();
  // The code may come from any of the person's devices: the backup one works like the first.
  const devices = (data?.totp ?? []).filter((f) => f.status === "verified").map((f) => f.id);
  // Only when Supabase says there is no app: after a failed read, that page would send them back here.
  if (!devices.length && !error) redirect(`/account/security?next=${encodeURIComponent(next)}`);

  return (
    <div
      data-look="sunrise-colours"
      className="flex min-h-full flex-1 flex-col items-center px-4 py-12"
    >
      <Link href="/app" className="mb-8" aria-label="Taventra Hub">
        <Logo />
      </Link>
      <main id="main" className="flex w-full max-w-sm flex-col gap-4">
        <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.025em] sm:text-[30px]">
          {t("title")}
        </h1>
        <p className="text-muted-foreground">{t("intro")}</p>
        {devices.length ? (
          <VerifyForm factorIds={devices} next={next} />
        ) : (
          <Alert tone="danger">{t("loadFailed")}</Alert>
        )}
        <p className="text-muted-foreground text-sm">{t("lostPhone")}</p>
        <SignOutForm>
          <Button type="submit" variant="outline" className="w-full">
            {t("signOut")}
          </Button>
        </SignOutForm>
      </main>
    </div>
  );
}
