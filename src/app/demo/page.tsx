import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { CheckCircle2 } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getCurrentUser } from "@/core/auth";
import { PublicFooter } from "@/components/legal/public-footer";
import { DemoStarter } from "./demo-starter";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("demo");
  return { title: t("title") };
}

export default async function DemoPage({ searchParams }: PageProps<"/demo">) {
  const { start } = await searchParams;
  const user = await getCurrentUser();
  const t = await getTranslations("demo");
  const signedIn = user && !user.isAnonymous;
  return (
    <div
      data-look="sunrise-colours"
      className="brand-navy bg-background flex min-h-full flex-1 flex-col items-center px-4 py-10 sm:py-16"
    >
      <Link href="/" className="mb-8" aria-label="Taventra Hub home">
        <Logo />
      </Link>
      <main id="main" className="w-full max-w-xl">
        <Card>
          <CardHeader>
            <CardTitle as="h1" className="text-2xl font-extrabold">
              {t("title")}
            </CardTitle>
            <CardDescription>{t("description")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <ul className="flex flex-col gap-2 text-sm">
              {(["points.hotel", "points.try", "points.private"] as const).map((k) => (
                <li key={k} className="flex gap-2">
                  <CheckCircle2 className="text-success size-5 shrink-0" aria-hidden />
                  {t(k)}
                </li>
              ))}
            </ul>
            {signedIn ? (
              <p className="text-sm">
                {t("signedIn")}{" "}
                <Link href="/app" className="text-primary font-semibold hover:underline">
                  {t("openWorkspace")}
                </Link>
              </p>
            ) : (
              <DemoStarter autoStart={start === "1"} />
            )}
            <p className="text-muted-foreground text-center text-sm">
              {t("wantAccess")}{" "}
              <Link href="/request-access" className="text-primary font-semibold hover:underline">
                {t("requestAccess")}
              </Link>
            </p>
          </CardContent>
        </Card>
      </main>
      <PublicFooter className="mt-10 w-full max-w-xl" />
    </div>
  );
}
