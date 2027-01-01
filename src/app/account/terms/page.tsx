import "@/app/raised.css";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { FileCheck2 } from "lucide-react";
import { PagePerson } from "@/components/forms/page-person";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { PublicFooter } from "@/components/legal/public-footer";
import { requireUser } from "@/core/auth";
import { hasAcceptedAcceptableUse } from "@/core/legal";
import { legalPaths } from "@/legal/links";
import { safeNextPath } from "@/lib/utils";
import { signOut } from "@/app/(auth)/actions";
import { AcceptForm } from "./accept-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth.acceptTerms");
  return { title: t("title"), robots: { index: false, follow: false } };
}

/** One-time notice: accept the acceptable use policy before using a workspace. */
export default async function AcceptTermsPage({ searchParams }: PageProps<"/account/terms">) {
  const sp = await searchParams;
  const next = safeNextPath(sp.next);
  const user = await requireUser(`/account/terms?next=${encodeURIComponent(next)}`);
  if (await hasAcceptedAcceptableUse(user.id, user.isAnonymous)) redirect(next);
  const t = await getTranslations("auth.acceptTerms");

  const link = (href: string) => {
    const LinkChunk = (chunks: React.ReactNode) => (
      <Link
        href={href}
        target="_blank"
        className="text-primary font-medium underline underline-offset-2"
      >
        {chunks}
      </Link>
    );
    return LinkChunk;
  };

  return (
    <div
      data-look="sunrise"
      className="flex min-h-full flex-1 flex-col items-center px-4 py-10 sm:py-16"
    >
      <PagePerson id={user.id} />
      <Link href="/" className="mb-8" aria-label="Taventra Hub home">
        <Logo />
      </Link>
      <main id="main" className="w-full max-w-lg">
        <Card>
          <CardHeader>
            <FileCheck2 className="text-primary mb-1 size-8" aria-hidden />
            <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.025em] sm:text-[30px]">
              {t("title")}
            </h1>
            <CardDescription>{t("intro")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <ul className="flex list-disc flex-col gap-2 pl-5 text-sm">
              <li>{t("points.work")}</li>
              <li>{t("points.accounts")}</li>
              <li>{t("points.data")}</li>
              <li>{t("points.records")}</li>
            </ul>
            <p className="text-sm">
              {t.rich("privacy", {
                privacy: link(legalPaths.privacy),
              })}
            </p>
            <AcceptForm next={next} />
            <form action={signOut} className="text-center">
              <Button type="submit" variant="ghost" size="sm" className="h-11 sm:h-9">
                {t("signOut")}
              </Button>
            </form>
          </CardContent>
        </Card>
      </main>
      <PublicFooter className="mt-10 w-full max-w-lg" />
    </div>
  );
}
