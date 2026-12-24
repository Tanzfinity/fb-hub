import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/brand/logo";
import { VerifyForm } from "@/components/mfa/verify-form";
import { requireUser } from "@/core/auth";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/utils";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("mfa.verify");
  return { title: t("title"), robots: { index: false, follow: false } };
}

/** Second step of sign-in for people with an authenticator app. */
export default async function VerifyPage({ searchParams }: PageProps<"/verify">) {
  const sp = await searchParams;
  const next = safeNextPath(sp.next);
  await requireUser(`/verify?next=${encodeURIComponent(next)}`);
  const t = await getTranslations("mfa.verify");
  const supabase = await createClient();
  const { data } = await supabase.auth.mfa.listFactors();
  const factor = (data?.totp ?? []).find((f) => f.status === "verified");
  if (!factor) redirect(`/account/security?next=${encodeURIComponent(next)}`);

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
        <VerifyForm factorId={factor.id} next={next} />
        <p className="text-muted-foreground text-sm">{t("lostPhone")}</p>
      </main>
    </div>
  );
}
